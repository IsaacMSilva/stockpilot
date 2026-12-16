import { fail, redirect } from '@sveltejs/kit';
import { acceptInvite, findValidInvite, inviteAcceptSchema } from '#lib/server/auth';
import { getDb } from '#lib/server/db';
import { clientIp, fields, runAction, setSessionCookie } from '#lib/server/event';

export const load = async ({ params, locals }) => {
  if (locals.user) redirect(303, '/caixa');
  const inv = await findValidInvite(await getDb(), params.token);
  return { valid: !!inv, storeName: inv?.storeName ?? null };
};

export const actions = {
  default: async (event) => {
    const f = fields(await event.request.formData());
    const keep = { name: f.name ?? '', email: f.email ?? '' };
    return runAction(event, async () => {
      if ((f.password ?? '') !== (f.password2 ?? '')) return fail(400, { error: 'As duas senhas não são iguais.', ...keep });
      const parsed = inviteAcceptSchema.safeParse({ name: f.name ?? '', email: f.email ?? '', password: f.password ?? '' });
      if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.', ...keep });
      const r = await acceptInvite(await getDb(), event.params.token, parsed.data, clientIp(event));
      setSessionCookie(event, r.token, r.expires);
      redirect(303, '/caixa');
    }, keep);
  },
};
