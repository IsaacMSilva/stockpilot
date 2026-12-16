import { getCtx } from '#lib/server/event';
import { errorResponse, json } from '#lib/server/http';
import { searchProducts } from '#lib/server/products';

/** Busca do caixa: SKU ou código de barras exatos vêm primeiro e são marcados com exact. Só produtos ativos. */
export const GET = async (event) => {
  try {
    const ctx = await getCtx(event);
    const q = (event.url.searchParams.get('q') ?? '').trim();
    const hits = await searchProducts(ctx, q, 8, false);
    const first = hits[0];
    const exact = !!first && (first.barcode === q || first.sku.toLowerCase() === q.toLowerCase());
    return json({ hits, exact });
  } catch (err) {
    return errorResponse(err, event.locals.requestId);
  }
};
