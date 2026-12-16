import { getCtx } from '#lib/server/event';
import { listSales } from '#lib/server/sales';
import { isDateStr } from '#lib/shared/dates';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const p = event.url.searchParams;
  const from = isDateStr(p.get('de')) ? p.get('de')! : undefined;
  const to = isDateStr(p.get('ate')) ? p.get('ate')! : undefined;
  const status = p.get('situacao') ?? '';
  const page = Math.max(1, Number(p.get('pagina')) || 1);
  return { ...(await listSales(ctx, { from, to, status, page })), filters: { from: from ?? '', to: to ?? '', status } };
};
