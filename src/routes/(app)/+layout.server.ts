import { getCtx } from '#lib/server/event';
import { lowStockCount } from '#lib/server/products';

export const load = async (event) => {
  const ctx = await getCtx(event);
  return { user: event.locals.user!, low: await lowStockCount(ctx) };
};
