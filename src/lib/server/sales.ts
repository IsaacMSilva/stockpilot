import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { assertOwner, audit, type Ctx } from './context';
import type { Tx } from './db';
import { AppError, conflict, invalid, notFound } from './errors';
import { postMovement } from './stock';
import { saleItems, sales, stores, users } from './schema';
import { allocateDiscount, lineTotal } from '../shared/money';

export const PAYMENT_METHODS = ['dinheiro', 'pix', 'debito', 'credito'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const MAX_SALE_ITEMS = 200;

export const saleInputSchema = z.object({
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Chave de envio inválida.'),
  items: z
    .array(z.object({ productId: z.uuid(), qty: z.number().int().positive().max(1_000_000_000) }))
    .min(1, 'Adicione ao menos um item.')
    .max(MAX_SALE_ITEMS, `Máximo de ${MAX_SALE_ITEMS} itens por venda.`),
  /** Em centavos. */
  discountCents: z.number().int().min(0).max(99_999_999).default(0),
  paymentMethod: z.enum(PAYMENT_METHODS),
  /** Só para dinheiro, em centavos. */
  cashReceivedCents: z.number().int().min(0).max(999_999_999).nullable().optional(),
});
export type SaleInput = z.infer<typeof saleInputSchema>;

export interface SaleView {
  id: string;
  number: number;
  status: 'concluida' | 'cancelada';
  storeName: string;
  cashier: string;
  createdAt: Date;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentMethod: PaymentMethod;
  cashReceivedCents: number | null;
  changeCents: number | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  items: { productId: string; name: string; sku: string; unit: string; qty: number; unitPriceCents: number; lineTotalCents: number }[];
  /** true quando é a resposta de um envio repetido (mesma chave de idempotência). */
  replayed?: boolean;
}

export async function createSale(ctx: Ctx, input: SaleInput): Promise<SaleView> {
  // Junta linhas repetidas do mesmo produto e ordena por id: todo mundo trava as linhas na mesma ordem (sem deadlock).
  const merged = new Map<string, number>();
  for (const it of input.items) merged.set(it.productId, (merged.get(it.productId) ?? 0) + it.qty);
  const items = [...merged.entries()].map(([productId, qty]) => ({ productId, qty })).sort((a, b) => (a.productId < b.productId ? -1 : 1));

  const saleId = await ctx.db.transaction(async (tx) => {
    // Trava a linha da loja: as vendas de uma loja entram uma de cada vez. Com isso a checagem da chave
    // de idempotência abaixo não tem corrida, e o número sequencial da venda nunca tem buraco nem repete.
    const [store] = await tx
      .select({ maxBp: stores.maxOperatorDiscountBp })
      .from(stores)
      .where(eq(stores.id, ctx.storeId))
      .for('update');
    if (!store) throw notFound('Loja não encontrada.');

    const [dup] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(and(eq(sales.storeId, ctx.storeId), eq(sales.idempotencyKey, input.idempotencyKey)));
    if (dup) return { id: dup.id, replayed: true };

    const id = randomUUID();
    // Preço e custo vêm do banco, no mesmo UPDATE que baixa o estoque. Nada vem do navegador.
    const lines: { productId: string; name: string; sku: string; unit: string; qty: number; unitPriceCents: number; unitCostCents: number; lineTotalCents: number }[] = [];
    for (const it of items) {
      const r = await postMovement(tx, ctx, { productId: it.productId, type: 'venda', qty: -it.qty, reason: null, ref: { type: 'venda', id } });
      lines.push({ productId: it.productId, name: r.name, sku: r.sku, unit: r.unit, qty: it.qty, unitPriceCents: r.priceCents, unitCostCents: r.costCents, lineTotalCents: lineTotal(r.priceCents, it.qty) });
    }
    const subtotal = lines.reduce((a, l) => a + l.lineTotalCents, 0);
    const discount = input.discountCents;
    if (discount > subtotal) throw invalid('O desconto não pode ser maior que o valor da venda.');
    if (ctx.role !== 'dono' && BigInt(discount) * 10_000n > BigInt(subtotal) * BigInt(store.maxBp)) {
      throw new AppError(403, 'discount_limit', `Desconto acima do limite de ${(store.maxBp / 100).toLocaleString('pt-BR')}% permitido para operadores. Peça ao dono.`);
    }
    const total = subtotal - discount;

    let cashReceived: number | null = null;
    let change: number | null = null;
    if (input.paymentMethod === 'dinheiro') {
      cashReceived = input.cashReceivedCents ?? total;
      if (cashReceived < total) throw invalid('O valor recebido em dinheiro é menor que o total da venda.');
      change = cashReceived - total;
    }

    const [counter] = await tx
      .update(stores)
      .set({ nextSaleNumber: sql`${stores.nextSaleNumber} + 1` })
      .where(eq(stores.id, ctx.storeId))
      .returning({ number: sql<number>`${stores.nextSaleNumber} - 1` });

    await tx.insert(sales).values({
      id,
      storeId: ctx.storeId,
      number: counter!.number,
      idempotencyKey: input.idempotencyKey,
      userId: ctx.userId,
      subtotalCents: subtotal,
      discountCents: discount,
      totalCents: total,
      paymentMethod: input.paymentMethod,
      cashReceivedCents: cashReceived,
      changeCents: change,
    });
    const parts = allocateDiscount(lines.map((l) => l.lineTotalCents), discount);
    await tx.insert(saleItems).values(lines.map((l, i) => ({ saleId: id, storeId: ctx.storeId, ...l, discountCents: parts[i]! })));
    return { id, replayed: false };
  });

  const view = await getSale(ctx, saleId.id);
  return saleId.replayed ? { ...view, replayed: true } : view;
}

export async function getSale(ctx: Ctx, id: string): Promise<SaleView> {
  if (!z.uuid().safeParse(id).success) throw notFound('Venda não encontrada.');
  const [s] = await ctx.db
    .select({ sale: sales, cashier: users.name, storeName: stores.name })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.userId))
    .innerJoin(stores, eq(stores.id, sales.storeId))
    .where(and(eq(sales.id, id), eq(sales.storeId, ctx.storeId)));
  if (!s) throw notFound('Venda não encontrada.');
  const items = await ctx.db
    .select({ productId: saleItems.productId, name: saleItems.name, sku: saleItems.sku, unit: saleItems.unit, qty: saleItems.qty, unitPriceCents: saleItems.unitPriceCents, lineTotalCents: saleItems.lineTotalCents })
    .from(saleItems)
    .where(and(eq(saleItems.saleId, id), eq(saleItems.storeId, ctx.storeId)))
    .orderBy(asc(saleItems.name), asc(saleItems.sku));
  const x = s.sale;
  return {
    id: x.id,
    number: x.number,
    status: x.status as SaleView['status'],
    storeName: s.storeName,
    cashier: s.cashier,
    createdAt: x.createdAt,
    subtotalCents: x.subtotalCents,
    discountCents: x.discountCents,
    totalCents: x.totalCents,
    paymentMethod: x.paymentMethod as PaymentMethod,
    cashReceivedCents: x.cashReceivedCents,
    changeCents: x.changeCents,
    cancelledAt: x.cancelledAt,
    cancelReason: x.cancelReason,
    items,
  };
}

export const SALES_PAGE = 30;

export async function listSales(ctx: Ctx, f: { from?: string; to?: string; status?: string; page?: number } = {}) {
  const conds: (SQL | undefined)[] = [eq(sales.storeId, ctx.storeId)];
  if (f.status === 'concluida' || f.status === 'cancelada') conds.push(eq(sales.status, f.status));
  if (f.from) conds.push(gte(sales.createdAt, sql`(${f.from}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`));
  if (f.to) conds.push(lt(sales.createdAt, sql`((${f.to}::date) + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`));
  const page = Math.max(1, f.page ?? 1);
  const rows = await ctx.db
    .select({ id: sales.id, number: sales.number, createdAt: sales.createdAt, status: sales.status, totalCents: sales.totalCents, paymentMethod: sales.paymentMethod, cashier: users.name })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.userId))
    .where(and(...conds))
    .orderBy(desc(sales.number))
    .limit(SALES_PAGE + 1)
    .offset((page - 1) * SALES_PAGE);
  return { page, hasMore: rows.length > SALES_PAGE, rows: rows.slice(0, SALES_PAGE) };
}

/**
 * Cancelamento (só dono): a venda passa a "cancelada" numa única instrução condicional
 * (cancelar duas vezes não devolve o estoque duas vezes) e cada item volta ao estoque com um lançamento "cancelamento".
 */
export async function cancelSale(ctx: Ctx, id: string, reason: string) {
  assertOwner(ctx);
  if (!z.uuid().safeParse(id).success) throw notFound('Venda não encontrada.');
  const why = reason.trim();
  if (why.length < 3) throw invalid('Explique o motivo do cancelamento.');
  await ctx.db.transaction(async (tx: Tx) => {
    const [s] = await tx
      .update(sales)
      .set({ status: 'cancelada', cancelledAt: new Date(), cancelledBy: ctx.userId, cancelReason: why.slice(0, 200) })
      .where(and(eq(sales.id, id), eq(sales.storeId, ctx.storeId), eq(sales.status, 'concluida')))
      .returning({ number: sales.number });
    if (!s) {
      const [exists] = await tx.select({ status: sales.status }).from(sales).where(and(eq(sales.id, id), eq(sales.storeId, ctx.storeId)));
      if (!exists) throw notFound('Venda não encontrada.');
      throw conflict('Esta venda já foi cancelada.');
    }
    const items = await tx
      .select({ productId: saleItems.productId, qty: saleItems.qty, unitCostCents: saleItems.unitCostCents })
      .from(saleItems)
      .where(and(eq(saleItems.saleId, id), eq(saleItems.storeId, ctx.storeId)))
      .orderBy(asc(saleItems.productId));
    for (const it of items) {
      await postMovement(tx, ctx, { productId: it.productId, type: 'cancelamento', qty: it.qty, unitCostCents: it.unitCostCents, reason: `Cancelamento da venda #${s.number}`, ref: { type: 'venda', id } });
    }
    await audit(tx, ctx, 'venda.cancelada', { saleId: id, number: s.number });
  });
}
