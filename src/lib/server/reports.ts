import { sql } from 'drizzle-orm';
import { assertOwner, type Ctx } from './context';
import { invalid } from './errors';
import { abcClassify } from '../shared/abc';
import { addDays, isDateStr, todayBR } from '../shared/dates';

export interface Period {
  from: string;
  to: string;
}

/** Período AAAA-MM-DD (fuso de São Paulo). Padrão: últimos 30 dias, incluindo hoje. */
export function resolvePeriod(from?: string | null, to?: string | null): Period {
  const today = todayBR();
  const t = isDateStr(to) ? to : today;
  const f = isDateStr(from) ? from : addDays(t, -29);
  if (f > t) throw invalid('A data inicial não pode ser depois da final.');
  const days = (Date.parse(t + 'T00:00:00Z') - Date.parse(f + 'T00:00:00Z')) / 86_400_000;
  if (days > 731) throw invalid('O período máximo é de 2 anos.');
  return { from: f, to: t };
}

const range = (p: Period, col: string) =>
  sql.raw(`${col} >= (('${p.from}')::date)::timestamp AT TIME ZONE 'America/Sao_Paulo' AND ${col} < (('${p.to}')::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`);
// p.from e p.to já passaram por isDateStr (só dígitos e hífen); mesmo assim, validamos de novo antes de montar o SQL.
function safeRange(p: Period, col: string) {
  if (!isDateStr(p.from) || !isDateStr(p.to)) throw invalid('Período inválido.');
  return range(p, col);
}

const rows = (r: { rows: unknown[] }) => r.rows as Record<string, unknown>[];
const num = (v: unknown) => Number(v ?? 0);

export interface DayRow {
  day: string;
  count: number;
  totalCents: number;
}

/** Vendas por dia (dia no fuso de São Paulo), com zeros nos dias sem venda. */
export async function salesByDay(ctx: Ctx, p: Period): Promise<DayRow[]> {
  const res = await ctx.db.execute(sql`
    SELECT to_char((created_at AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS day, count(*) AS n, coalesce(sum(total_cents), 0) AS total
      FROM sales
     WHERE store_id = ${ctx.storeId} AND status = 'concluida' AND ${safeRange(p, 'created_at')}
     GROUP BY 1 ORDER BY 1`);
  const map = new Map(rows(res).map((r) => [String(r.day), { count: num(r.n), totalCents: num(r.total) }]));
  const out: DayRow[] = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) out.push({ day: d, count: map.get(d)?.count ?? 0, totalCents: map.get(d)?.totalCents ?? 0 });
  return out;
}

export interface TopRow {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  qty: number;
  revenueCents: number;
}

/** Mais vendidos (quantidade e faturamento líquido de desconto). Vendas canceladas ficam de fora. */
export async function topProducts(ctx: Ctx, p: Period, limit = 20): Promise<TopRow[]> {
  const res = await ctx.db.execute(sql`
    SELECT si.product_id, min(si.sku) AS sku, min(si.name) AS name, min(si.unit) AS unit,
           sum(si.qty) AS qty, sum(si.line_total_cents - si.discount_cents) AS revenue
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.store_id = ${ctx.storeId} AND s.status = 'concluida' AND ${safeRange(p, 's.created_at')}
     GROUP BY si.product_id ORDER BY sum(si.qty) DESC, sum(si.line_total_cents) DESC LIMIT ${limit}`);
  return rows(res).map((r) => ({ productId: String(r.product_id), sku: String(r.sku), name: String(r.name), unit: String(r.unit), qty: num(r.qty), revenueCents: num(r.revenue) }));
}

export async function abcCurve(ctx: Ctx, p: Period) {
  assertOwner(ctx);
  const res = await ctx.db.execute(sql`
    SELECT si.product_id, min(si.sku) AS sku, min(si.name) AS name, sum(si.line_total_cents - si.discount_cents) AS revenue
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.store_id = ${ctx.storeId} AND s.status = 'concluida' AND ${safeRange(p, 's.created_at')}
     GROUP BY si.product_id`);
  return abcClassify(rows(res).map((r) => ({ productId: String(r.product_id), sku: String(r.sku), name: String(r.name), revenue: num(r.revenue) })));
}

export interface MarginRow {
  productId: string;
  sku: string;
  name: string;
  revenueCents: number;
  costCents: number;
  marginCents: number;
  marginPct: number | null;
}

export async function marginByProduct(ctx: Ctx, p: Period): Promise<MarginRow[]> {
  assertOwner(ctx);
  const res = await ctx.db.execute(sql`
    SELECT si.product_id, min(si.sku) AS sku, min(si.name) AS name,
           sum(si.line_total_cents - si.discount_cents) AS revenue,
           sum(round(si.unit_cost_cents::numeric * si.qty / 1000)) AS cost
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.store_id = ${ctx.storeId} AND s.status = 'concluida' AND ${safeRange(p, 's.created_at')}
     GROUP BY si.product_id ORDER BY sum(si.line_total_cents - si.discount_cents) DESC`);
  return rows(res).map((r) => {
    const revenue = num(r.revenue);
    const cost = num(r.cost);
    return { productId: String(r.product_id), sku: String(r.sku), name: String(r.name), revenueCents: revenue, costCents: cost, marginCents: revenue - cost, marginPct: revenue > 0 ? ((revenue - cost) / revenue) * 100 : null };
  });
}

/** Valor do estoque a custo (custo médio × saldo), produtos não arquivados. */
export async function stockValue(ctx: Ctx) {
  assertOwner(ctx);
  const res = await ctx.db.execute(sql`
    SELECT coalesce(sum(round(cost_cents::numeric * on_hand / 1000)), 0) AS total, count(*) FILTER (WHERE on_hand > 0) AS items
      FROM products WHERE store_id = ${ctx.storeId} AND archived_at IS NULL`);
  const r = rows(res)[0]!;
  const byCat = await ctx.db.execute(sql`
    SELECT coalesce(category, 'Sem categoria') AS category, sum(round(cost_cents::numeric * on_hand / 1000)) AS total
      FROM products WHERE store_id = ${ctx.storeId} AND archived_at IS NULL AND on_hand > 0
     GROUP BY 1 ORDER BY 2 DESC LIMIT 20`);
  return { totalCents: num(r.total), itemsInStock: num(r.items), byCategory: rows(byCat).map((c) => ({ category: String(c.category), totalCents: num(c.total) })) };
}

export interface StalledRow {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  onHand: number;
  lastSale: string | null;
  /** null para operador */
  tiedCents: number | null;
}

/** Parados: com estoque e sem venda nos últimos 60 dias (ou sem nenhuma venda e cadastrados há mais de 60 dias). */
export async function stalledProducts(ctx: Ctx): Promise<StalledRow[]> {
  const res = await ctx.db.execute(sql`
    SELECT p.id, p.sku, p.name, p.unit, p.on_hand, p.cost_cents,
           (SELECT max(s.created_at) FROM sale_items si JOIN sales s ON s.id = si.sale_id
             WHERE si.product_id = p.id AND s.store_id = p.store_id AND s.status = 'concluida') AS last_sale
      FROM products p
     WHERE p.store_id = ${ctx.storeId} AND p.archived_at IS NULL AND p.on_hand > 0
       AND coalesce((SELECT max(s.created_at) FROM sale_items si JOIN sales s ON s.id = si.sale_id
                      WHERE si.product_id = p.id AND s.store_id = p.store_id AND s.status = 'concluida'), p.created_at) < now() - interval '60 days'
     ORDER BY p.on_hand * p.cost_cents DESC, p.name LIMIT 200`);
  const owner = ctx.role === 'dono';
  return rows(res).map((r) => ({
    productId: String(r.id),
    sku: String(r.sku),
    name: String(r.name),
    unit: String(r.unit),
    onHand: num(r.on_hand),
    lastSale: r.last_sale ? new Date(r.last_sale as string).toISOString() : null,
    tiedCents: owner ? Math.round((num(r.cost_cents) * num(r.on_hand)) / 1000) : null,
  }));
}

export async function belowMinimum(ctx: Ctx) {
  const res = await ctx.db.execute(sql`
    SELECT id, sku, name, unit, on_hand, min_qty FROM products
     WHERE store_id = ${ctx.storeId} AND archived_at IS NULL AND min_qty > 0 AND on_hand < min_qty
     ORDER BY (on_hand::numeric / min_qty), name LIMIT 200`);
  return rows(res).map((r) => ({ productId: String(r.id), sku: String(r.sku), name: String(r.name), unit: String(r.unit), onHand: num(r.on_hand), minQty: num(r.min_qty) }));
}

/** Números da tela Caixa e do primeiro uso. */
export async function onboardingState(ctx: Ctx) {
  const res = await ctx.db.execute(sql`
    SELECT (SELECT count(*) FROM products WHERE store_id = ${ctx.storeId}) AS products,
           (SELECT count(*) FROM stock_movements WHERE store_id = ${ctx.storeId} AND qty > 0) AS entries,
           (SELECT count(*) FROM sales WHERE store_id = ${ctx.storeId}) AS sales`);
  const r = rows(res)[0]!;
  return { products: num(r.products), entries: num(r.entries), sales: num(r.sales) };
}

export async function todayTotals(ctx: Ctx) {
  const today = todayBR();
  const res = await ctx.db.execute(sql`
    SELECT count(*) AS n, coalesce(sum(total_cents), 0) AS total FROM sales
     WHERE store_id = ${ctx.storeId} AND status = 'concluida' AND ${safeRange({ from: today, to: today }, 'created_at')}`);
  const r = rows(res)[0]!;
  return { count: num(r.n), totalCents: num(r.total) };
}
