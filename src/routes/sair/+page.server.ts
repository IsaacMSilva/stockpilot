import { redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db';
import { clearSessionCookie } from '#lib/server/event';
import { getConfig } from '#lib/server/config';
import { deleteSession, deleteUserSessions, sessionCookieName } from '#lib/server/sessions';

export const load = () => {
  redirect(303, '/caixa');
};

export const actions = {
  /** Sair deste aparelho. */
  sair: async (event) => {
    const token = event.cookies.get(sessionCookieName(getConfig().cookieSecure));
    if (token) await deleteSession(await getDb(), token);
    clearSessionCookie(event);
    redirect(303, '/entrar');
  },
  /** Sair de todos os aparelhos (encerra todas as sessões da pessoa). */
  todos: async (event) => {
    if (event.locals.user) await deleteUserSessions(await getDb(), event.locals.user.id);
    clearSessionCookie(event);
    redirect(303, '/entrar');
  },
};
