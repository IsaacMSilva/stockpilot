import { fail, redirect } from '@sveltejs/kit';
import { fields, getCtx, getOwnerCtx, runAction } from '#lib/server/event';
import { createDraftFromSuggestions, replenishmentSuggestions } from '#lib/server/purchases';

export const load = async (event) => {
  const ctx = await getCtx(event);
  return { groups: await replenishmentSuggestions(ctx), isOwner: ctx.role === 'dono' };
};

export const actions = {
  criar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      if (!f.supplierId) return fail(400, { error: 'Defina um fornecedor padrão nos produtos para criar o pedido.' });
      const id = await createDraftFromSuggestions(ctx, f.supplierId);
      redirect(303, `/compras/${id}`);
    });
  },
};
