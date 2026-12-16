import { redirect } from '@sveltejs/kit';
import { fields, getCtx, getOwnerCtx, runAction } from '#lib/server/event';
import { addDraftItem, cancelOrder, getOrder, receiveOrder, removeDraftItem, sendOrder, updateDraftItem } from '#lib/server/purchases';

export const load = async (event) => {
  const ctx = await getCtx(event);
  return { order: await getOrder(ctx, event.params.id), isOwner: ctx.role === 'dono' };
};

export const actions = {
  adicionar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await addDraftItem(await getOwnerCtx(event), event.params.id, { code: f.code ?? '', qtyText: f.qty ?? '', costText: f.cost ?? '' });
      return { ok: 'Item adicionado.' };
    });
  },
  atualizar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await updateDraftItem(await getOwnerCtx(event), event.params.id, f.itemId ?? '', { qtyText: f.qty ?? '', costText: f.cost ?? '' });
      return { ok: 'Item atualizado.' };
    });
  },
  remover: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await removeDraftItem(await getOwnerCtx(event), event.params.id, f.itemId ?? '');
      return { ok: 'Item removido.' };
    });
  },
  enviar: async (event) =>
    runAction(event, async () => {
      await sendOrder(await getOwnerCtx(event), event.params.id);
      return { ok: 'Pedido marcado como enviado. Agora ele pode ser recebido.' };
    }),
  cancelar: async (event) =>
    runAction(event, async () => {
      await cancelOrder(await getOwnerCtx(event), event.params.id);
      redirect(303, '/compras');
    }),
  receber: async (event) => {
    const fd = await event.request.formData();
    // campos "recebe_<itemId>" com a quantidade recebida agora
    const received = [...fd.entries()].filter(([k, v]) => k.startsWith('recebe_') && typeof v === 'string').map(([k, v]) => ({ itemId: k.slice(7), qtyText: String(v) }));
    return runAction(event, async () => {
      const r = await receiveOrder(await getCtx(event), event.params.id, received);
      return { ok: r.complete ? 'Pedido recebido por completo. O estoque e o custo médio foram atualizados.' : 'Recebimento parcial registrado. O pedido continua aberto para o restante.' };
    });
  },
};
