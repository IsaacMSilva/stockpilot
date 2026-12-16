import { fail, redirect } from '@sveltejs/kit';
import { login, loginSchema } from '#lib/server/auth';
import { getDb } from '#lib/server/db';
import { clientIp, fields, runAction, setSessionCookie } from '#lib/server/event';
import { safeNext } from '#lib/server/http';

export const load = ({ locals, url }) => {
  const voltar = safeNext(url.searchParams.get('voltar'));
  if (locals.user) redirect(303, voltar);
  return { voltar };
};

export const actions = {
  default: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const parsed = loginSchema.safeParse({ email: f.email ?? '', password: f.password ?? '' });
      if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.', email: f.email ?? '' });
      const r = await login(await getDb(), parsed.data, clientIp(event));
      setSessionCookie(event, r.token, r.expires);
      redirect(303, safeNext(f.voltar));
    }, { email: f.email ?? '' });
  },
};
