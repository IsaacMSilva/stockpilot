import { fail } from '@sveltejs/kit';
import { fields, getOwnerCtx, runAction } from '#lib/server/event';
import { createInvite, getSettings, listActiveInvites, listAudit, listPeople, removeOperator, revokeInvite, settingsSchema, updateSettings } from '#lib/server/people';

export const load = async (event) => {
  const ctx = await getOwnerCtx(event);
  const [settings, invites, people, audit] = await Promise.all([getSettings(ctx), listActiveInvites(ctx), listPeople(ctx), listAudit(ctx, 25)]);
  return { settings, invites, people: people.map((p) => ({ ...p, isMe: p.id === ctx.userId })), audit: audit.map((a) => ({ ...a })) };
};

export const actions = {
  salvar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const p = settingsSchema.safeParse({ storeName: f.storeName ?? '', maxDiscount: f.maxDiscount ?? '' });
      if (!p.success) return fail(400, { error: p.error.issues[0]?.message ?? 'Dados inválidos.' });
      await updateSettings(ctx, p.data);
      return { ok: 'Configurações salvas.' };
    });
  },
  convidar: async (event) =>
    runAction(event, async () => {
      const inv = await createInvite(await getOwnerCtx(event));
      // O link aparece só agora: o servidor guarda apenas o hash do token.
      return { ok: 'Convite criado. Copie o link e envie à pessoa: ele não será mostrado de novo.', inviteUrl: `${event.url.origin}/convite/${inv.token}`, inviteExpires: inv.expiresAt.toISOString() };
    }),
  revogar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await revokeInvite(await getOwnerCtx(event), f.id ?? '');
      return { ok: 'Convite revogado.' };
    });
  },
  remover: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await removeOperator(await getOwnerCtx(event), f.id ?? '');
      return { ok: 'Operador removido. As sessões dele foram encerradas.' };
    });
  },
};
