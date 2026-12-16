import { and, asc, eq } from 'drizzle-orm';
import { getOwnerCtx } from '#lib/server/event';
import { products } from '#lib/server/schema';
import { CSV_HEADERS } from '#lib/server/products';
import { Raw, toCsv } from '#lib/shared/csv';
import { formatMoneyPlain } from '#lib/shared/money';
import { qtyInputValue } from '#lib/shared/qty';

/** Exporta o cadastro (só dono). Textos que começam com = + - @ ganham apóstrofo: proteção contra injeção de fórmula. */
export const GET = async (event) => {
  const ctx = await getOwnerCtx(event);
  const rows = await ctx.db
    .select()
    .from(products)
    .where(and(eq(products.storeId, ctx.storeId)))
    .orderBy(asc(products.name))
    .limit(20_000);
  const csv = toCsv([
    [...CSV_HEADERS, 'estoque_atual', 'arquivado'],
    ...rows.map((p) => [p.sku, p.name, p.barcode, p.category, p.unit, new Raw(formatMoneyPlain(p.priceCents)), new Raw(formatMoneyPlain(p.costCents)), new Raw(qtyInputValue(p.minQty, p.unit)), '', new Raw(qtyInputValue(p.onHand, p.unit)), p.archivedAt ? 'sim' : 'nao']),
  ]);
  return new Response(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="produtos.csv"', 'Cache-Control': 'no-store' },
  });
};
