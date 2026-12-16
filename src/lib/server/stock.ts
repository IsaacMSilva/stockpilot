import { and, desc, eq, gte, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { assertOwner, audit, type Ctx } from './context';
import type { Tx } from './db';
import { conflict, invalid, notFound } from './errors';
import { products, stockMovements, users } from './schema';
import { formatQty, isValidQtyForUnit, MAX_QTY_MILLI, parseQty, parseSignedQty } from '../shared/qty';
import { MAX_PRICE_CENTS, parseMoney } from '../shared/money';

export const MOVEMENT_TYPES = ['compra', 'venda', 'ajuste', 'perda', 'cancelamento'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export interface MovementInput {
  productId: string;
  type: MovementType;
  /** Em milésimos: positivo entra, negativo sai. */
  qty: number;
  /** Custo unitário do lançamento. Sem ele usa o custo médio atual do produto. */
  unitCostCents?: number | null;
  /** Só para compras: recalcula o custo médio ponderado. */
  applyAverageCost?: boolean;
  reason?: string | null;
  ref?: { type: string; id: string };
}

export interface MovementResult {
  movementId: number;
  onHand: number;
  costCents: number;
  priceCents: number;
  name: string;
  sku: string;
  unit: string;
}

/**
 * ÚNICO caminho que muda o saldo de um produto: atualiza products.on_hand e grava o lançamento
 * no livro-razão na mesma transação (por isso exige uma transação, e não o banco solto).
 *
 * A saída é atômica no SQL: UPDATE ... WHERE on_hand >= q. Se dois caixas vendem o último item ao
 * mesmo tempo, o banco deixa só um passar; o outro não encontra linha e recebe "estoque insuficiente".
 */
export async function postMovement(tx: Tx, ctx: Pick<Ctx, 'storeId' | 'userId'>, m: MovementInput): Promise<MovementResult> {
  if (!Number.isSafeInteger(m.qty) || m.qty === 0 || Math.abs(m.qty) > MAX_QTY_MILLI) throw invalid('Quantidade inválida.');
  const where = (extra?: SQL) => and(eq(products.id, m.productId), eq(products.storeId, ctx.storeId), extra);
  let row: { onHand: number; costCents: number; priceCents: number; name: string; sku: string; unit: string } | undefined;

  if (m.qty < 0) {
    const q = -m.qty;
    [row] = await tx
      .update(products)
      .set({ onHand: sql`${products.onHand} - ${q}`, updatedAt: sql`now()` })
      .where(where(and(gte(products.onHand, q), m.type === 'venda' ? isNull(products.archivedAt) : undefined)))
      .returning({ onHand: products.onHand, costCents: products.costCents, priceCents: products.priceCents, name: products.name, sku: products.sku, unit: products.unit });
    if (!row) {
      const [p] = await tx
        .select({ name: products.name, onHand: products.onHand, unit: products.unit, archivedAt: products.archivedAt })
        .from(products)
        .where(where());
      if (!p) throw notFound('Produto não encontrado.');
      if (m.type === 'venda' && p.archivedAt) throw invalid(`"${p.name}" está arquivado e não pode ser vendido.`, { productId: m.productId });
      throw conflict(`Estoque insuficiente de "${p.name}": disponível ${formatQty(p.onHand, p.unit)} ${p.unit}.`, { productId: m.productId, available: p.onHand });
    }
  } else {
    const q = m.qty;
    const c = m.unitCostCents;
    const averaged =
      m.applyAverageCost && c != null
        ? sql`ROUND((${products.onHand}::numeric * ${products.costCents} + ${q}::numeric * ${c}) / (${products.onHand} + ${q}))::bigint`
        : products.costCents;
    [row] = await tx
      .update(products)
      .set({ onHand: sql`${products.onHand} + ${q}`, costCents: averaged, updatedAt: sql`now()` })
      .where(where())
      .returning({ onHand: products.onHand, costCents: products.costCents, priceCents: products.priceCents, name: products.name, sku: products.sku, unit: products.unit });
    if (!row) throw notFound('Produto não encontrado.');
  }

  if (!isValidQtyForUnit(Math.abs(m.qty), row.unit)) throw invalid(`"${row.name}" é vendido em ${row.unit}: use apenas números inteiros.`);

  const [mv] = await tx
    .insert(stockMovements)
    .values({
      storeId: ctx.storeId,
      productId: m.productId,
      type: m.type,
      qty: m.qty,
      unitCostCents: m.unitCostCents ?? row.costCents,
      balanceAfter: row.onHand,
      userId: ctx.userId,
      reason: m.reason?.trim() ? m.reason.trim().slice(0, 200) : null,
      refType: m.ref?.type ?? null,
      refId: m.ref?.id ?? null,
    })
    .returning({ id: stockMovements.id });
  return { movementId: mv!.id, ...row };
}

const loadProductUnit = async (ctx: Ctx, productId: string) => {
  const [p] = await ctx.db
    .select({ id: products.id, unit: products.unit, name: products.name })
    .from(products)
    .where(and(eq(products.id, productId), eq(products.storeId, ctx.storeId)));
  if (!p) throw notFound('Produto não encontrado.');
  return p;
};

/**
 * Entrada de mercadoria sem pedido de compra.
 * O dono pode informar o custo (recalcula o custo médio ponderado); o operador não vê nem altera custo:
 * o lançamento usa o custo atual e o custo médio fica como está.
 */
export async function registerEntry(ctx: Ctx, input: { productId: string; qtyText: string; unitCostText?: string; reason?: string }) {
  const p = await loadProductUnit(ctx, input.productId);
  const qty = parseQty(input.qtyText, p.unit);
  if (!qty) throw invalid(p.unit === 'kg' ? 'Informe uma quantidade válida (até 3 casas decimais).' : 'Informe uma quantidade inteira maior que zero.');
  let unitCost: number | undefined;
  if (input.unitCostText?.trim()) {
    assertOwner(ctx);
    const c = parseMoney(input.unitCostText);
    if (c === null || c > MAX_PRICE_CENTS) throw invalid('Custo inválido.');
    unitCost = c;
  }
  return ctx.db.transaction((tx) =>
    postMovement(tx, ctx, { productId: p.id, type: 'compra', qty, unitCostCents: unitCost, applyAverageCost: unitCost !== undefined, reason: input.reason || 'Entrada de mercadoria', ref: { type: 'entrada', id: p.id } }),
  );
}

/**
 * Contagem de inventário: a pessoa informa o que CONTOU; o sistema grava a diferença como "ajuste".
 * A linha do produto é travada (FOR UPDATE) para a diferença ser calculada sobre o saldo real.
 */
export async function countStock(ctx: Ctx, input: { productId: string; countedText: string; reason?: string }) {
  const p = await loadProductUnit(ctx, input.productId);
  const counted = parseQty(input.countedText, p.unit);
  if (counted === null) throw invalid(p.unit === 'kg' ? 'Informe a quantidade contada (até 3 casas decimais).' : 'Informe a quantidade contada (número inteiro, pode ser zero).');
  return ctx.db.transaction(async (tx) => {
    const [cur] = await tx
      .select({ onHand: products.onHand })
      .from(products)
      .where(and(eq(products.id, p.id), eq(products.storeId, ctx.storeId)))
      .for('update');
    if (!cur) throw notFound('Produto não encontrado.');
    const diff = counted - cur.onHand;
    if (diff === 0) return { changed: false as const, diff: 0, onHand: cur.onHand };
    const r = await postMovement(tx, ctx, { productId: p.id, type: 'ajuste', qty: diff, reason: input.reason || 'Contagem de inventário', ref: { type: 'contagem', id: p.id } });
    return { changed: true as const, diff, onHand: r.onHand };
  });
}

/** Perda (quebra, vencimento, furto). Só o dono, e o motivo é obrigatório. */
export async function registerLoss(ctx: Ctx, input: { productId: string; qtyText: string; reason: string }) {
  assertOwner(ctx);
  const p = await loadProductUnit(ctx, input.productId);
  const qty = parseQty(input.qtyText, p.unit);
  if (!qty) throw invalid('Informe a quantidade perdida.');
  if (!input.reason.trim()) throw invalid('Explique o motivo da perda.');
  const r = await ctx.db.transaction((tx) => postMovement(tx, ctx, { productId: p.id, type: 'perda', qty: -qty, reason: input.reason }));
  await audit(ctx.db, ctx, 'estoque.perda', { productId: p.id, qty });
  return r;
}

export { parseSignedQty };

export interface MovementFilter {
  productId?: string;
  type?: string;
  userId?: string;
  from?: string; // AAAA-MM-DD (fuso de São Paulo)
  to?: string;
  page?: number;
}
export const MOVEMENTS_PAGE = 50;

export async function listMovements(ctx: Ctx, f: MovementFilter) {
  const conds: (SQL | undefined)[] = [eq(stockMovements.storeId, ctx.storeId)];
  if (f.productId) conds.push(eq(stockMovements.productId, f.productId));
  if (f.type && (MOVEMENT_TYPES as readonly string[]).includes(f.type)) conds.push(eq(stockMovements.type, f.type));
  if (f.userId) conds.push(eq(stockMovements.userId, f.userId));
  if (f.from) conds.push(gte(stockMovements.createdAt, sql`(${f.from}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`));
  if (f.to) conds.push(lt(stockMovements.createdAt, sql`((${f.to}::date) + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`));
  const where = and(...conds);
  const page = Math.max(1, f.page ?? 1);
  const owner = ctx.role === 'dono';
  const rows = await ctx.db
    .select({
      id: stockMovements.id,
      createdAt: stockMovements.createdAt,
      type: stockMovements.type,
      qty: stockMovements.qty,
      balanceAfter: stockMovements.balanceAfter,
      unitCostCents: stockMovements.unitCostCents,
      reason: stockMovements.reason,
      refType: stockMovements.refType,
      refId: stockMovements.refId,
      productId: products.id,
      productName: products.name,
      sku: products.sku,
      unit: products.unit,
      userName: users.name,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .innerJoin(users, eq(users.id, stockMovements.userId))
    .where(where)
    .orderBy(desc(stockMovements.id))
    .limit(MOVEMENTS_PAGE + 1)
    .offset((page - 1) * MOVEMENTS_PAGE);
  const hasMore = rows.length > MOVEMENTS_PAGE;
  return {
    page,
    hasMore,
    // O operador não vê custo.
    rows: rows.slice(0, MOVEMENTS_PAGE).map((r) => ({ ...r, unitCostCents: owner ? r.unitCostCents : null })),
  };
}
