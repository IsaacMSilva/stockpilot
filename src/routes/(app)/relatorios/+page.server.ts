import { error } from '@sveltejs/kit';
import { getCtx } from '#lib/server/event';
import { AppError } from '#lib/server/errors';
import { abcCurve, belowMinimum, marginByProduct, resolvePeriod, salesByDay, stalledProducts, stockValue, topProducts } from '#lib/server/reports';

export const load = async (event) => {
  const ctx = await getCtx(event);
  let period;
  try {
    period = resolvePeriod(event.url.searchParams.get('de'), event.url.searchParams.get('ate'));
  } catch (e) {
    if (e instanceof AppError) error(400, e.message);
    throw e;
  }
  const owner = ctx.role === 'dono';
  const [days, top, below, stalled, abc, margin, value] = await Promise.all([
    salesByDay(ctx, period),
    topProducts(ctx, period, 15),
    belowMinimum(ctx),
    stalledProducts(ctx),
    owner ? abcCurve(ctx, period) : Promise.resolve(null),
    owner ? marginByProduct(ctx, period) : Promise.resolve(null),
    owner ? stockValue(ctx) : Promise.resolve(null),
  ]);
  const totals = { count: days.reduce((a, d) => a + d.count, 0), totalCents: days.reduce((a, d) => a + d.totalCents, 0) };
  return { period, days, top, below, stalled, abc, margin, value, totals, isOwner: owner };
};
