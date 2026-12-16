import { fail, redirect } from '@sveltejs/kit';
import { register, registerSchema } from '#lib/server/auth';
import { getDb } from '#lib/server/db';
import { clientIp, fields, runAction, setSessionCookie } from '#lib/server/event';

export const load = ({ locals }) => {
  if (locals.user) redirect(303, '/caixa');
};

export const actions = {
  default: async (event) => {
    const f = fields(await event.request.formData());
    const keep = { name: f.name ?? '', storeName: f.storeName ?? '', email: f.email ?? '' };
    // Campo-armadilha: pessoas não veem nem preenchem; robôs costumam preencher. Fingimos sucesso e não criamos nada.
    if ((f.website ?? '') !== '') redirect(303, '/entrar');
    return runAction(event, async () => {
      if ((f.password ?? '') !== (f.password2 ?? '')) return fail(400, { error: 'As duas senhas não são iguais.', ...keep });
      const parsed = registerSchema.safeParse({ name: f.name ?? '', storeName: f.storeName ?? '', email: f.email ?? '', password: f.password ?? '' });
      if (!parsed.success) return fail(400, { error: parsed.error.issues[0]?.message ?? 'Dados inválidos.', ...keep });
      const r = await register(await getDb(), parsed.data, clientIp(event));
      setSessionCookie(event, r.token, r.expires);
      redirect(303, '/caixa');
    }, keep);
  },
};
