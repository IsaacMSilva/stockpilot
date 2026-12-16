import { getCtx } from '#lib/server/event';
import { listPeople } from '#lib/server/people';
import { listMovements, MOVEMENT_TYPES } from '#lib/server/stock';
import { getProduct } from '#lib/server/products';
import { isDateStr } from '#lib/shared/dates';
import { z } from 'zod';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const p = event.url.searchParams;
  const uuid = (k: string) => (z.uuid().safeParse(p.get(k)).success ? p.get(k)! : undefined);
  const productId = uuid('produto');
  const userId = uuid('pessoa');
  const type = MOVEMENT_TYPES.find((t) => t === p.get('tipo'));
  const from = isDateStr(p.get('de')) ? p.get('de')! : undefined;
  const to = isDateStr(p.get('ate')) ? p.get('ate')! : undefined;
  const page = Math.max(1, Number(p.get('pagina')) || 1);
  const [mv, people, product] = await Promise.all([
    listMovements(ctx, { productId, userId, type, from, to, page }),
    ctx.role === 'dono' ? listPeople(ctx) : Promise.resolve([]),
    productId ? getProduct(ctx, productId).catch(() => null) : Promise.resolve(null),
  ]);
  return { ...mv, people: people.map((x) => ({ id: x.id, name: x.name })), product: product ? { id: product.id, name: product.name, sku: product.sku } : null, filters: { productId: productId ?? '', userId: userId ?? '', type: type ?? '', from: from ?? '', to: to ?? '' }, isOwner: ctx.role === 'dono' };
};
