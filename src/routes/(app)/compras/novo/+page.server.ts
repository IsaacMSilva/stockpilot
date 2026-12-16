import { fail, redirect } from '@sveltejs/kit';
import { fields, getOwnerCtx, runAction } from '#lib/server/event';
import { createEmptyDraft, listSuppliers } from '#lib/server/purchases';

export const load = async (event) => {
  const ctx = await getOwnerCtx(event);
  return { suppliers: await listSuppliers(ctx) };
};

export const actions = {
  default: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      if (!f.supplierId) return fail(400, { error: 'Escolha o fornecedor.' });
      const id = await createEmptyDraft(ctx, { supplierId: f.supplierId, note: f.note });
      redirect(303, `/compras/${id}`);
    });
  },
};
