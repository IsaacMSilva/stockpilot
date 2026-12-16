import { fail, redirect } from '@sveltejs/kit';
import { fields, getOwnerCtx, runAction } from '#lib/server/event';
import { createProduct, validateProductFields } from '#lib/server/products';
import { listSuppliers } from '#lib/server/purchases';
import { parseQty } from '#lib/shared/qty';

export const load = async (event) => {
  const ctx = await getOwnerCtx(event);
  return { suppliers: await listSuppliers(ctx) };
};

export const actions = {
  default: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const v = validateProductFields(f);
      if (!v.ok) return fail(400, { error: 'Corrija os campos indicados.', errors: v.errors, values: f });
      let initial = 0;
      if ((f.initial ?? '').trim()) {
        const q = parseQty(f.initial!, v.data.unit);
        if (q === null) return fail(400, { error: 'Corrija os campos indicados.', errors: { initial: 'Estoque inicial inválido.' }, values: f });
        initial = q;
      }
      const id = await createProduct(ctx, v.data, initial);
      redirect(303, `/estoque/${id}?criado=1`);
    }, { values: f });
  },
};
