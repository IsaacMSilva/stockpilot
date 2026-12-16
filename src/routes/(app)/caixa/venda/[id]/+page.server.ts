import { getCtx, fields, runAction } from '#lib/server/event';
import { cancelSale, getSale } from '#lib/server/sales';

export const load = async (event) => {
  const ctx = await getCtx(event);
  return { sale: await getSale(ctx, event.params.id), isOwner: ctx.role === 'dono' };
};

export const actions = {
  cancelar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getCtx(event);
      await cancelSale(ctx, event.params.id, f.reason ?? '');
      return { cancelled: true };
    });
  },
};
