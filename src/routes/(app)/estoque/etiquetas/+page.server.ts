import { getCtx } from '#lib/server/event';
import { listProducts, searchProducts } from '#lib/server/products';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const q = (event.url.searchParams.get('q') ?? '').slice(0, 80);
  const hits = q ? await searchProducts(ctx, q, 20, false) : (await listProducts(ctx, {})).rows.slice(0, 20).map((p) => ({ id: p.id, sku: p.sku, barcode: p.barcode, name: p.name, unit: p.unit, priceCents: p.priceCents, onHand: p.onHand }));
  return { q, hits };
};
