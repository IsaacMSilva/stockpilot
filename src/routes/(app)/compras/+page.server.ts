import { getCtx } from '#lib/server/event';
import { listOrders } from '#lib/server/purchases';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const status = event.url.searchParams.get('situacao') ?? '';
  const valid = ['rascunho', 'enviado', 'recebido', 'cancelado'].includes(status) ? status : '';
  return { orders: await listOrders(ctx, valid || undefined), status: valid, isOwner: ctx.role === 'dono' };
};
