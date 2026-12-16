import { fail } from '@sveltejs/kit';
import { fields, getOwnerCtx, runAction } from '#lib/server/event';
import { createSupplier, listSuppliers, setSupplierArchived, supplierSchema, updateSupplier } from '#lib/server/purchases';

export const load = async (event) => {
  const ctx = await getOwnerCtx(event);
  return { suppliers: await listSuppliers(ctx, true) };
};

export const actions = {
  criar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const p = supplierSchema.safeParse({ name: f.name ?? '', leadTimeDays: f.leadTimeDays ?? '', contact: f.contact ?? '' });
      if (!p.success) return fail(400, { error: p.error.issues[0]?.message ?? 'Dados inválidos.' });
      await createSupplier(ctx, p.data);
      return { ok: 'Fornecedor cadastrado.' };
    });
  },
  salvar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const p = supplierSchema.safeParse({ name: f.name ?? '', leadTimeDays: f.leadTimeDays ?? '', contact: f.contact ?? '' });
      if (!p.success) return fail(400, { error: p.error.issues[0]?.message ?? 'Dados inválidos.' });
      await updateSupplier(ctx, f.id ?? '', p.data);
      return { ok: 'Fornecedor atualizado.' };
    });
  },
  arquivar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await setSupplierArchived(await getOwnerCtx(event), f.id ?? '', f.archive === '1');
      return { ok: f.archive === '1' ? 'Fornecedor arquivado.' : 'Fornecedor reativado.' };
    });
  },
};
