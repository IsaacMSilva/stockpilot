import { getCtx } from '#lib/server/event';
import { errorResponse, json } from '#lib/server/http';
import { searchProducts } from '#lib/server/products';

/** Busca de produto do campo global (SKU, código de barras ou nome). Nunca devolve custo. */
export const GET = async (event) => {
  try {
    const ctx = await getCtx(event);
    const q = event.url.searchParams.get('q') ?? '';
    return json({ hits: await searchProducts(ctx, q, 8, true) });
  } catch (err) {
    return errorResponse(err, event.locals.requestId);
  }
};
