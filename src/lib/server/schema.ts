import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/**
 * Dinheiro em centavos e quantidades em milésimos, sempre inteiros (bigint lido como number).
 * Toda tabela de dados tem store_id: nenhuma consulta pode ler ou escrever sem filtrar por ele.
 */
const money = (name: string) => bigint(name, { mode: 'number' });
const when = (name: string) => timestamp(name, { withTimezone: true });

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    /** Desconto máximo que um operador pode dar numa venda, em pontos-base (500 = 5%). */
    maxOperatorDiscountBp: integer('max_operator_discount_bp').notNull().default(0),
    nextSaleNumber: integer('next_sale_number').notNull().default(1),
    nextOrderNumber: integer('next_order_number').notNull().default(1),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [check('stores_discount_range', sql`${t.maxOperatorDiscountBp} BETWEEN 0 AND 10000`)],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    role: text('role').notNull(),
    passwordHash: text('password_hash').notNull(),
    disabledAt: when('disabled_at'),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [check('users_role', sql`${t.role} IN ('dono', 'operador')`), index('users_store_idx').on(t.storeId)],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 do token; o token em si só existe no cookie. */
    id: text('id').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: when('expires_at').notNull(),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    /** SHA-256 do token do link de convite. */
    tokenHash: text('token_hash').notNull().unique(),
    role: text('role').notNull().default('operador'),
    createdBy: uuid('created_by').notNull().references(() => users.id),
    expiresAt: when('expires_at').notNull(),
    usedAt: when('used_at'),
    usedBy: uuid('used_by').references(() => users.id),
    revokedAt: when('revoked_at'),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [index('invites_store_idx').on(t.storeId)],
);

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  hits: integer('hits').notNull(),
  resetAt: when('reset_at').notNull(),
});

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    name: text('name').notNull(),
    leadTimeDays: integer('lead_time_days').notNull().default(0),
    contact: text('contact'),
    archivedAt: when('archived_at'),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [index('suppliers_store_idx').on(t.storeId), check('suppliers_lead', sql`${t.leadTimeDays} BETWEEN 0 AND 365`)],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    sku: text('sku').notNull(),
    barcode: text('barcode'),
    name: text('name').notNull(),
    /** Nome sem acento e em minúsculas, mantido pelo banco: busca por "agua" acha "Água". */
    nameSearch: text('name_search').generatedAlwaysAs(
      sql`lower(translate(name, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'))`,
    ),
    category: text('category'),
    unit: text('unit').notNull().default('un'),
    priceCents: money('price_cents').notNull(),
    /** Custo médio ponderado, por unidade. */
    costCents: money('cost_cents').notNull().default(0),
    minQty: money('min_qty').notNull().default(0),
    /** Saldo em milésimos. Só muda junto com um lançamento em stock_movements, na mesma transação. */
    onHand: money('on_hand').notNull().default(0),
    supplierId: uuid('supplier_id').references(() => suppliers.id),
    archivedAt: when('archived_at'),
    createdAt: when('created_at').notNull().defaultNow(),
    updatedAt: when('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('products_store_sku').on(t.storeId, t.sku),
    uniqueIndex('products_store_barcode').on(t.storeId, t.barcode).where(sql`${t.barcode} IS NOT NULL`),
    index('products_store_name').on(t.storeId, t.name),
    check('products_unit', sql`${t.unit} IN ('un', 'kg', 'cx')`),
    check('products_on_hand_nonneg', sql`${t.onHand} >= 0`),
    check('products_money_nonneg', sql`${t.priceCents} >= 0 AND ${t.costCents} >= 0 AND ${t.minQty} >= 0`),
  ],
);

/** Livro-razão: só inserção (um gatilho no banco recusa UPDATE e DELETE). */
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    productId: uuid('product_id').notNull().references(() => products.id),
    type: text('type').notNull(),
    /** Positivo entra, negativo sai (milésimos). */
    qty: money('qty').notNull(),
    unitCostCents: money('unit_cost_cents'),
    /** Saldo do produto logo depois deste lançamento. */
    balanceAfter: money('balance_after').notNull(),
    userId: uuid('user_id').notNull().references(() => users.id),
    reason: text('reason'),
    refType: text('ref_type'),
    refId: uuid('ref_id'),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('movements_store_date').on(t.storeId, t.createdAt),
    index('movements_product_date').on(t.productId, t.createdAt),
    check('movements_type', sql`${t.type} IN ('compra', 'venda', 'ajuste', 'perda', 'cancelamento')`),
    check('movements_qty_nonzero', sql`${t.qty} <> 0`),
  ],
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    supplierId: uuid('supplier_id').notNull().references(() => suppliers.id),
    number: integer('number').notNull(),
    status: text('status').notNull().default('rascunho'),
    note: text('note'),
    createdBy: uuid('created_by').notNull().references(() => users.id),
    createdAt: when('created_at').notNull().defaultNow(),
    sentAt: when('sent_at'),
    closedAt: when('closed_at'),
  },
  (t) => [
    uniqueIndex('orders_store_number').on(t.storeId, t.number),
    index('orders_store_status').on(t.storeId, t.status),
    check('orders_status', sql`${t.status} IN ('rascunho', 'enviado', 'recebido', 'cancelado')`),
  ],
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id').notNull().references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    productId: uuid('product_id').notNull().references(() => products.id),
    qtyOrdered: money('qty_ordered').notNull(),
    qtyReceived: money('qty_received').notNull().default(0),
    unitCostCents: money('unit_cost_cents').notNull(),
  },
  (t) => [
    uniqueIndex('order_items_unique').on(t.orderId, t.productId),
    check('order_items_qty', sql`${t.qtyOrdered} > 0 AND ${t.qtyReceived} >= 0 AND ${t.qtyReceived} <= ${t.qtyOrdered}`),
  ],
);

export const sales = pgTable(
  'sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    number: integer('number').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    userId: uuid('user_id').notNull().references(() => users.id),
    status: text('status').notNull().default('concluida'),
    subtotalCents: money('subtotal_cents').notNull(),
    discountCents: money('discount_cents').notNull().default(0),
    totalCents: money('total_cents').notNull(),
    paymentMethod: text('payment_method').notNull(),
    cashReceivedCents: money('cash_received_cents'),
    changeCents: money('change_cents'),
    createdAt: when('created_at').notNull().defaultNow(),
    cancelledAt: when('cancelled_at'),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    cancelReason: text('cancel_reason'),
  },
  (t) => [
    uniqueIndex('sales_store_number').on(t.storeId, t.number),
    uniqueIndex('sales_store_idem').on(t.storeId, t.idempotencyKey),
    index('sales_store_date').on(t.storeId, t.createdAt),
    check('sales_status', sql`${t.status} IN ('concluida', 'cancelada')`),
    check('sales_payment', sql`${t.paymentMethod} IN ('dinheiro', 'pix', 'debito', 'credito')`),
    check('sales_money', sql`${t.subtotalCents} >= 0 AND ${t.discountCents} >= 0 AND ${t.totalCents} >= 0 AND ${t.discountCents} <= ${t.subtotalCents}`),
  ],
);

export const saleItems = pgTable(
  'sale_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: uuid('sale_id').notNull().references(() => sales.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    productId: uuid('product_id').notNull().references(() => products.id),
    /** Cópias do momento da venda: o comprovante não muda se o produto for editado depois. */
    name: text('name').notNull(),
    sku: text('sku').notNull(),
    unit: text('unit').notNull(),
    qty: money('qty').notNull(),
    unitPriceCents: money('unit_price_cents').notNull(),
    unitCostCents: money('unit_cost_cents').notNull(),
    lineTotalCents: money('line_total_cents').notNull(),
    /** Parte do desconto da venda que cabe a esta linha. */
    discountCents: money('discount_cents').notNull().default(0),
  },
  (t) => [index('sale_items_sale_idx').on(t.saleId), index('sale_items_product_idx').on(t.storeId, t.productId)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: uuid('store_id').notNull().references(() => stores.id),
    userId: uuid('user_id').references(() => users.id),
    action: text('action').notNull(),
    detail: text('detail'),
    createdAt: when('created_at').notNull().defaultNow(),
  },
  (t) => [index('audit_store_date').on(t.storeId, t.createdAt)],
);
