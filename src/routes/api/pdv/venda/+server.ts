import { getCtx } from '#lib/server/event';
import { checkOrigin, errorResponse, json, readJson } from '#lib/server/http';
import { createSale, saleInputSchema } from '#lib/server/sales';

/**
 * Registra a venda. A chave de idempotência vem do navegador: repetir o envio (rede lenta, clique duplo)
 * devolve a mesma venda em vez de criar outra. Preço e custo nunca vêm do navegador.
 */
export const POST = async (event) => {
  try {
    checkOrigin(event.request, event.url.origin);
    const ctx = await getCtx(event);
    const input = saleInputSchema.parse(await readJson(event.request, 64 * 1024));
    const sale = await createSale(ctx, input);
    return json({ sale }, sale.replayed ? 200 : 201);
  } catch (err) {
    return errorResponse(err, event.locals.requestId);
  }
};
