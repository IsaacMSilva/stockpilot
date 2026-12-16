import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { assertOwner, audit, type Ctx } from './context';
import type { Tx } from './db';
import { conflict, invalid, notFound } from './errors';
import { postMovement } from './stock';
import { products, purchaseOrderItems, purchaseOrders, stores, suppliers } from './schema';
import { MAX_PRICE_CENTS, parseMoney } from '../shared/money';
import { isValidQtyForUnit, parseQty } from '../shared/qty';
import { REPLENISH_WINDOW_DAYS, suggestQty } from '../shared/replenish';

// ---------- fornecedores ----------
export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do fornecedor.').max(100, 'Nome longo demais.'),
  leadTimeDays: z.coerce.number().int('Informe dias inteiros.').min(0, 'Prazo inválido.').max(365, 'Prazo máximo: 365 dias.'),
  contact: z
    .string()
    .trim()
    .max(200, 'Contato longo demais.')
    .transform((v) => v || null),
});

export async function listSuppliers(ctx: Ctx, includeArchived = false) {
  return ctx.db
    .select({ id: suppliers.id, name: suppliers.name, leadTimeDays: suppliers.leadTimeDays, contact: suppliers.contact, archived: sql<boolean>`${suppliers.archivedAt} IS NOT NULL` })
    .from(suppliers)
    .where(and(eq(suppliers.storeId, ctx.storeId), includeArchived ? undefined : isNull(suppliers.archivedAt)))
    .orderBy(asc(suppliers.name));
}

export async function createSupplier(ctx: Ctx, input: z.infer<typeof supplierSchema>) {
  assertOwner(ctx);
  const [s] = await ctx.db.insert(suppliers).values({ storeId: ctx.storeId, ...input }).returning({ id: suppliers.id });
  return s!.id;
}

export async function updateSupplier(ctx: Ctx, id: string, input: z.infer<typeof supplierSchema>) {
  assertOwner(ctx);
  const r = await ctx.db.update(suppliers).set(input).where(and(eq(suppliers.id, id), eq(suppliers.storeId, ctx.storeId))).returning({ id: suppliers.id });
  if (!r.length) throw notFound('Fornecedor não encontrado.');
}

export async function setSupplierArchived(ctx: Ctx, id: string, archived: boolean) {
  assertOwner(ctx);
  const r = await ctx.db
    .update(suppliers)
    .set({ archivedAt: archived ? new Date() : null })
    .where(and(eq(suppliers.id, id), eq(suppliers.storeId, ctx.storeId)))
    .returning({ id: suppliers.id });
  if (!r.length) throw notFound('Fornecedor não encontrado.');
}

// ---------- pedidos de compra ----------
export interface OrderItemView {
  id: string;
  productId: string;
  name: string;
  sku: string;
  unit: string;
  qtyOrdered: number;
  qtyReceived: number;
  /** null para operador */
  unitCostCents: number | null;
}
export interface OrderView {
  id: string;
  number: number;
  status: string;
  supplierId: string;
  supplierName: string;
  note: string | null;
  createdAt: Date;
  sentAt: Date | null;
  closedAt: Date | null;
  items: OrderItemView[];
  /** null para operador */
  totalCents: number | null;
}

export interface OrderLineInput {
  productId: string;
  qtyText: string;
  costText: string;
}

async function nextOrderNumber(tx: Tx, storeId: string) {
  const [c] = await tx.update(stores).set({ nextOrderNumber: sql`${stores.nextOrderNumber} + 1` }).where(eq(stores.id, storeId)).returning({ n: sql<number>`${stores.nextOrderNumber} - 1` });
  return c!.n;
}

async function parseLines(ctx: Ctx, supplierId: string, lines: OrderLineInput[]) {
  if (!lines.length) throw invalid('Adicione ao menos um item ao pedido.');
  if (lines.length > 200) throw invalid('Máximo de 200 itens por pedido.');
  const ids = [...new Set(lines.map((l) => l.productId))];
  if (ids.length !== lines.length) throw invalid('Há produtos repetidos no pedido.');
  const found = await ctx.db
    .select({ id: products.id, unit: products.unit, name: products.name })
    .from(products)
    .where(and(eq(products.storeId, ctx.storeId), inArray(products.id, ids)));
  if (found.length !== ids.length) throw notFound('Algum produto do pedido não foi encontrado.');
  const byId = new Map(found.map((p) => [p.id, p]));
  return lines.map((l) => {
    const p = byId.get(l.productId)!;
    const qty = parseQty(l.qtyText, p.unit);
    if (!qty) throw invalid(`Quantidade inválida para "${p.name}".`);
    const cost = parseMoney(l.costText);
    if (cost === null || cost > MAX_PRICE_CENTS) throw invalid(`Custo inválido para "${p.name}".`);
    return { productId: p.id, qtyOrdered: qty, unitCostCents: cost };
  });
}

async function assertSupplier(ctx: Ctx, supplierId: string) {
  const [s] = await ctx.db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.id, supplierId), eq(suppliers.storeId, ctx.storeId)));
  if (!s) throw notFound('Fornecedor não encontrado.');
}

export async function createOrder(ctx: Ctx, input: { supplierId: string; note?: string; lines: OrderLineInput[] }) {
  assertOwner(ctx);
  await assertSupplier(ctx, input.supplierId);
  const parsed = await parseLines(ctx, input.supplierId, input.lines);
  return ctx.db.transaction(async (tx) => {
    const number = await nextOrderNumber(tx, ctx.storeId);
    const [o] = await tx
      .insert(purchaseOrders)
      .values({ storeId: ctx.storeId, supplierId: input.supplierId, number, createdBy: ctx.userId, note: input.note?.trim().slice(0, 300) || null })
      .returning({ id: purchaseOrders.id });
    await tx.insert(purchaseOrderItems).values(parsed.map((p) => ({ orderId: o!.id, storeId: ctx.storeId, ...p })));
    return o!.id;
  });
}

/** Só rascunhos podem ser editados: troca todos os itens. */
export async function updateDraft(ctx: Ctx, id: string, input: { note?: string; lines: OrderLineInput[] }) {
  assertOwner(ctx);
  const [o] = await ctx.db.select({ status: purchaseOrders.status, supplierId: purchaseOrders.supplierId }).from(purchaseOrders).where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)));
  if (!o) throw notFound('Pedido não encontrado.');
  if (o.status !== 'rascunho') throw conflict('Só é possível editar pedidos em rascunho.');
  const parsed = await parseLines(ctx, o.supplierId, input.lines);
  await ctx.db.transaction(async (tx) => {
    const locked = await tx
      .update(purchaseOrders)
      .set({ note: input.note?.trim().slice(0, 300) || null })
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId), eq(purchaseOrders.status, 'rascunho')))
      .returning({ id: purchaseOrders.id });
    if (!locked.length) throw conflict('O pedido mudou de situação. Recarregue a página.');
    await tx.delete(purchaseOrderItems).where(and(eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId)));
    await tx.insert(purchaseOrderItems).values(parsed.map((p) => ({ orderId: id, storeId: ctx.storeId, ...p })));
  });
}

export async function sendOrder(ctx: Ctx, id: string) {
  assertOwner(ctx);
  const [cnt] = await ctx.db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(purchaseOrderItems).where(and(eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId)));
  if (cnt!.n === 0) {
    const [exists] = await ctx.db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)));
    if (!exists) throw notFound('Pedido não encontrado.');
    throw invalid('Adicione ao menos um item antes de enviar o pedido.');
  }
  const r = await ctx.db
    .update(purchaseOrders)
    .set({ status: 'enviado', sentAt: new Date() })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId), eq(purchaseOrders.status, 'rascunho')))
    .returning({ id: purchaseOrders.id });
  if (!r.length) {
    const [o] = await ctx.db.select({ status: purchaseOrders.status }).from(purchaseOrders).where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)));
    if (!o) throw notFound('Pedido não encontrado.');
    throw conflict('Só pedidos em rascunho podem ser enviados.');
  }
  await audit(ctx.db, ctx, 'pedido.enviado', { orderId: id });
}

/** Cancela rascunho ou pedido enviado sem nenhum recebimento. */
export async function cancelOrder(ctx: Ctx, id: string) {
  assertOwner(ctx);
  await ctx.db.transaction(async (tx) => {
    const [o] = await tx
      .select({ status: purchaseOrders.status })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)))
      .for('update');
    if (!o) throw notFound('Pedido não encontrado.');
    if (o.status !== 'rascunho' && o.status !== 'enviado') throw conflict('Este pedido não pode mais ser cancelado.');
    const [recv] = await tx
      .select({ n: sql<number>`coalesce(sum(${purchaseOrderItems.qtyReceived}), 0)`.mapWith(Number) })
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.orderId, id));
    if (recv!.n > 0) throw conflict('Este pedido já recebeu mercadoria e não pode ser cancelado.');
    await tx.update(purchaseOrders).set({ status: 'cancelado', closedAt: new Date() }).where(eq(purchaseOrders.id, id));
  });
}

export async function getOrder(ctx: Ctx, id: string): Promise<OrderView> {
  if (!z.uuid().safeParse(id).success) throw notFound('Pedido não encontrado.');
  const [o] = await ctx.db
    .select({ o: purchaseOrders, supplierName: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)));
  if (!o) throw notFound('Pedido não encontrado.');
  const items = await ctx.db
    .select({ id: purchaseOrderItems.id, productId: purchaseOrderItems.productId, name: products.name, sku: products.sku, unit: products.unit, qtyOrdered: purchaseOrderItems.qtyOrdered, qtyReceived: purchaseOrderItems.qtyReceived, unitCostCents: purchaseOrderItems.unitCostCents })
    .from(purchaseOrderItems)
    .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
    .where(and(eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId)))
    .orderBy(asc(products.name));
  const owner = ctx.role === 'dono';
  const total = items.reduce((a, i) => a + Number((BigInt(i.unitCostCents) * BigInt(i.qtyOrdered) + 500n) / 1000n), 0);
  const x = o.o;
  return {
    id: x.id,
    number: x.number,
    status: x.status,
    supplierId: x.supplierId,
    supplierName: o.supplierName,
    note: x.note,
    createdAt: x.createdAt,
    sentAt: x.sentAt,
    closedAt: x.closedAt,
    items: items.map((i) => ({ ...i, unitCostCents: owner ? i.unitCostCents : null })),
    totalCents: owner ? total : null,
  };
}

export async function listOrders(ctx: Ctx, status?: string) {
  const owner = ctx.role === 'dono';
  const rows = await ctx.db
    .select({
      id: purchaseOrders.id,
      number: purchaseOrders.number,
      status: purchaseOrders.status,
      createdAt: purchaseOrders.createdAt,
      supplierName: suppliers.name,
      itemCount: sql<number>`(SELECT count(*) FROM purchase_order_items i WHERE i.order_id = ${purchaseOrders.id})`.mapWith(Number),
      totalCents: sql<number>`(SELECT coalesce(sum(round(i.unit_cost_cents::numeric * i.qty_ordered / 1000)), 0) FROM purchase_order_items i WHERE i.order_id = ${purchaseOrders.id})`.mapWith(Number),
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(eq(purchaseOrders.storeId, ctx.storeId), status ? eq(purchaseOrders.status, status) : undefined))
    .orderBy(desc(purchaseOrders.number))
    .limit(100);
  return rows.map((r) => ({ ...r, totalCents: owner ? r.totalCents : null }));
}

/**
 * Recebimento (dono ou operador), total ou parcial, por item.
 * Cada item é atualizado com UPDATE ... SET qty_received = qty_received + q WHERE qty_received + q <= qty_ordered:
 * mandar o mesmo recebimento duas vezes (clique duplo, reenvio) estoura o pedido na segunda e é recusado,
 * então a entrada nunca é lançada em duplicidade. O custo vem do pedido (feito pelo dono), e o custo médio é recalculado.
 */
export async function receiveOrder(ctx: Ctx, id: string, received: { itemId: string; qtyText: string }[]) {
  const todo = received.filter((r) => r.qtyText.trim() !== '' && r.qtyText.trim() !== '0');
  if (!todo.length) throw invalid('Informe a quantidade recebida de pelo menos um item.');
  return ctx.db.transaction(async (tx) => {
    const [o] = await tx
      .select({ status: purchaseOrders.status, number: purchaseOrders.number })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)))
      .for('update');
    if (!o) throw notFound('Pedido não encontrado.');
    if (o.status !== 'enviado') throw conflict(o.status === 'recebido' ? 'Este pedido já foi recebido por completo.' : 'Só pedidos enviados podem ser recebidos.');
    const rows = await tx
      .select({ id: purchaseOrderItems.id, productId: purchaseOrderItems.productId, unit: products.unit, name: products.name, ordered: purchaseOrderItems.qtyOrdered, got: purchaseOrderItems.qtyReceived })
      .from(purchaseOrderItems)
      .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
      .where(and(eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId)))
      .orderBy(asc(purchaseOrderItems.productId));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const seen = new Set<string>();
    for (const r of todo.sort((a, b) => ((byId.get(a.itemId)?.productId ?? '') < (byId.get(b.itemId)?.productId ?? '') ? -1 : 1))) {
      const item = byId.get(r.itemId);
      if (!item || seen.has(r.itemId)) throw invalid('Item do pedido inválido.');
      seen.add(r.itemId);
      const q = parseQty(r.qtyText, item.unit);
      if (!q || !isValidQtyForUnit(q, item.unit)) throw invalid(`Quantidade inválida para "${item.name}".`);
      const [upd] = await tx
        .update(purchaseOrderItems)
        .set({ qtyReceived: sql`${purchaseOrderItems.qtyReceived} + ${q}` })
        .where(and(eq(purchaseOrderItems.id, r.itemId), eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId), sql`${purchaseOrderItems.qtyReceived} + ${q} <= ${purchaseOrderItems.qtyOrdered}`))
        .returning({ unitCostCents: purchaseOrderItems.unitCostCents });
      if (!upd) throw conflict(`A quantidade de "${item.name}" passa do que falta receber.`);
      await postMovement(tx, ctx, { productId: item.productId, type: 'compra', qty: q, unitCostCents: upd.unitCostCents, applyAverageCost: true, reason: `Recebimento do pedido #${o.number}`, ref: { type: 'pedido', id } });
    }
    const [pending] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(purchaseOrderItems)
      .where(and(eq(purchaseOrderItems.orderId, id), sql`${purchaseOrderItems.qtyReceived} < ${purchaseOrderItems.qtyOrdered}`));
    const complete = pending!.n === 0;
    if (complete) await tx.update(purchaseOrders).set({ status: 'recebido', closedAt: new Date() }).where(eq(purchaseOrders.id, id));
    return { complete };
  });
}

// ---------- sugestão de reposição ----------
export interface Suggestion {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  onHand: number;
  minQty: number;
  sold30: number;
  dailyMilli: number;
  open: number;
  leadTimeDays: number;
  suggestMilli: number;
  costCents: number | null;
}
export interface SuggestionGroup {
  supplierId: string | null;
  supplierName: string;
  leadTimeDays: number;
  items: Suggestion[];
}

export async function replenishmentSuggestions(ctx: Ctx): Promise<SuggestionGroup[]> {
  const res = await ctx.db.execute(sql`
    SELECT p.id, p.sku, p.name, p.unit, p.on_hand, p.min_qty, p.cost_cents, p.supplier_id,
           s.name AS supplier_name, coalesce(s.lead_time_days, 0) AS lead_time_days,
           coalesce((SELECT sum(si.qty) FROM sale_items si JOIN sales sa ON sa.id = si.sale_id
                      WHERE si.product_id = p.id AND sa.store_id = p.store_id AND sa.status = 'concluida'
                        AND sa.created_at >= now() - make_interval(days => ${REPLENISH_WINDOW_DAYS})), 0) AS sold30,
           coalesce((SELECT sum(i.qty_ordered - i.qty_received) FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.order_id
                      WHERE i.product_id = p.id AND o.store_id = p.store_id AND o.status IN ('rascunho', 'enviado')), 0) AS open_qty
      FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.store_id = ${ctx.storeId} AND p.archived_at IS NULL
     ORDER BY p.name`);
  const owner = ctx.role === 'dono';
  const groups = new Map<string, SuggestionGroup>();
  for (const raw of res.rows as Record<string, unknown>[]) {
    const lead = Number(raw.lead_time_days);
    const r = suggestQty({ soldMilli30: Number(raw.sold30), leadTimeDays: lead, minMilli: Number(raw.min_qty), onHandMilli: Number(raw.on_hand), openMilli: Number(raw.open_qty), unit: String(raw.unit) });
    if (r.suggestMilli <= 0) continue;
    const key = (raw.supplier_id as string | null) ?? 'none';
    if (!groups.has(key)) groups.set(key, { supplierId: (raw.supplier_id as string | null) ?? null, supplierName: (raw.supplier_name as string | null) ?? 'Sem fornecedor definido', leadTimeDays: lead, items: [] });
    groups.get(key)!.items.push({
      productId: String(raw.id),
      sku: String(raw.sku),
      name: String(raw.name),
      unit: String(raw.unit),
      onHand: Number(raw.on_hand),
      minQty: Number(raw.min_qty),
      sold30: Number(raw.sold30),
      dailyMilli: r.dailyMilli,
      open: Number(raw.open_qty),
      leadTimeDays: lead,
      suggestMilli: r.suggestMilli,
      costCents: owner ? Number(raw.cost_cents) : null,
    });
  }
  return [...groups.values()].sort((a, b) => (a.supplierId === null ? 1 : b.supplierId === null ? -1 : a.supplierName.localeCompare(b.supplierName)));
}

/** Cria um rascunho com as sugestões de um fornecedor. */
export async function createDraftFromSuggestions(ctx: Ctx, supplierId: string) {
  assertOwner(ctx);
  await assertSupplier(ctx, supplierId);
  const group = (await replenishmentSuggestions(ctx)).find((g) => g.supplierId === supplierId);
  if (!group || !group.items.length) throw invalid('Não há sugestão de reposição para este fornecedor.');
  const id = await ctx.db.transaction(async (tx) => {
    const number = await nextOrderNumber(tx, ctx.storeId);
    const [o] = await tx
      .insert(purchaseOrders)
      .values({ storeId: ctx.storeId, supplierId, number, createdBy: ctx.userId, note: 'Criado a partir da sugestão de reposição.' })
      .returning({ id: purchaseOrders.id });
    await tx.insert(purchaseOrderItems).values(group.items.map((i) => ({ orderId: o!.id, storeId: ctx.storeId, productId: i.productId, qtyOrdered: i.suggestMilli, unitCostCents: i.costCents ?? 0 })));
    return o!.id;
  });
  return id;
}


// ---------- edição de rascunho item a item (formulários simples, sem JavaScript) ----------
async function draftOrder(ctx: Ctx, tx: Tx, id: string) {
  const [o] = await tx
    .select({ status: purchaseOrders.status })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, ctx.storeId)))
    .for('update');
  if (!o) throw notFound('Pedido não encontrado.');
  if (o.status !== 'rascunho') throw conflict('Só é possível editar pedidos em rascunho.');
}

/** Adiciona (ou soma) um item pelo SKU, código de barras ou id do produto. */
export async function addDraftItem(ctx: Ctx, id: string, input: { code: string; qtyText: string; costText: string }) {
  assertOwner(ctx);
  const code = input.code.trim();
  if (!code) throw invalid('Informe o SKU ou o código de barras do produto.');
  const [p] = await ctx.db
    .select({ id: products.id, unit: products.unit, name: products.name, costCents: products.costCents })
    .from(products)
    .where(and(eq(products.storeId, ctx.storeId), sql`(lower(${products.sku}) = lower(${code}) OR ${products.barcode} = ${code})`))
    .limit(1);
  if (!p) throw notFound(`Nenhum produto com o SKU ou código "${code.slice(0, 40)}".`);
  const qty = parseQty(input.qtyText, p.unit);
  if (!qty) throw invalid(`Quantidade inválida para "${p.name}".`);
  const cost = input.costText.trim() === '' ? p.costCents : parseMoney(input.costText);
  if (cost === null || cost > MAX_PRICE_CENTS) throw invalid('Custo inválido.');
  await ctx.db.transaction(async (tx) => {
    await draftOrder(ctx, tx, id);
    await tx
      .insert(purchaseOrderItems)
      .values({ orderId: id, storeId: ctx.storeId, productId: p.id, qtyOrdered: qty, unitCostCents: cost })
      .onConflictDoUpdate({ target: [purchaseOrderItems.orderId, purchaseOrderItems.productId], set: { qtyOrdered: sql`${purchaseOrderItems.qtyOrdered} + ${qty}`, unitCostCents: cost } });
  });
}

export async function updateDraftItem(ctx: Ctx, id: string, itemId: string, input: { qtyText: string; costText: string }) {
  assertOwner(ctx);
  await ctx.db.transaction(async (tx) => {
    await draftOrder(ctx, tx, id);
    const [it] = await tx
      .select({ unit: products.unit, name: products.name })
      .from(purchaseOrderItems)
      .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
      .where(and(eq(purchaseOrderItems.id, itemId), eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId)));
    if (!it) throw notFound('Item não encontrado.');
    const qty = parseQty(input.qtyText, it.unit);
    const cost = parseMoney(input.costText);
    if (!qty) throw invalid(`Quantidade inválida para "${it.name}".`);
    if (cost === null || cost > MAX_PRICE_CENTS) throw invalid('Custo inválido.');
    await tx.update(purchaseOrderItems).set({ qtyOrdered: qty, unitCostCents: cost }).where(eq(purchaseOrderItems.id, itemId));
  });
}

export async function removeDraftItem(ctx: Ctx, id: string, itemId: string) {
  assertOwner(ctx);
  await ctx.db.transaction(async (tx) => {
    await draftOrder(ctx, tx, id);
    const r = await tx
      .delete(purchaseOrderItems)
      .where(and(eq(purchaseOrderItems.id, itemId), eq(purchaseOrderItems.orderId, id), eq(purchaseOrderItems.storeId, ctx.storeId)))
      .returning({ id: purchaseOrderItems.id });
    if (!r.length) throw notFound('Item não encontrado.');
  });
}

/** Cria o rascunho vazio (fornecedor + observação); os itens entram um a um. */
export async function createEmptyDraft(ctx: Ctx, input: { supplierId: string; note?: string }) {
  assertOwner(ctx);
  await assertSupplier(ctx, input.supplierId);
  return ctx.db.transaction(async (tx) => {
    const number = await nextOrderNumber(tx, ctx.storeId);
    const [o] = await tx
      .insert(purchaseOrders)
      .values({ storeId: ctx.storeId, supplierId: input.supplierId, number, createdBy: ctx.userId, note: input.note?.trim().slice(0, 300) || null })
      .returning({ id: purchaseOrders.id });
    return o!.id;
  });
}
