import { randomUUID } from 'node:crypto';
import { json, redirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { getConfig } from '#lib/server/config';
import { getDb } from '#lib/server/db';
import { AppError } from '#lib/server/errors';
import { logger, safeErr } from '#lib/server/logger';
import { enforce } from '#lib/server/ratelimit';
import { findSessionUser, purgeExpired, sessionCookieName } from '#lib/server/sessions';

const PUBLIC = ['/entrar', '/cadastro', '/api/health', '/favicon.svg', '/robots.txt'];
const isPublic = (path: string) => PUBLIC.includes(path) || path.startsWith('/convite/');
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Cabeçalhos de segurança de toda resposta. A CSP (com nonce) é montada pelo SvelteKit (vite.config.ts). */
export function applySecurityHeaders(res: Response, secure: boolean): Response {
  const h = res.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), serial=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  h.set('X-DNS-Prefetch-Control', 'off');
  h.delete('X-Powered-By');
  h.delete('Server');
  if (secure) h.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  // Páginas e respostas com dados da loja nunca ficam em cache de navegador ou proxy.
  if (!h.has('Cache-Control')) h.set('Cache-Control', 'no-store');
  return res;
}

export const handle: Handle = async ({ event, resolve }) => {
  const config = getConfig();
  event.locals.requestId = randomUUID();
  event.locals.user = null;
  const path = event.url.pathname;
  const secure = config.cookieSecure || event.url.protocol === 'https:';

  let response: Response;
  try {
    const db = await getDb();
    const token = event.cookies.get(sessionCookieName(config.cookieSecure));
    if (token) {
      const user = await findSessionUser(db, token);
      if (user) event.locals.user = user;
      else event.cookies.delete(sessionCookieName(config.cookieSecure), { path: '/' });
    }

    if (!event.locals.user && !isPublic(path)) {
      if (path.startsWith('/api/')) {
        return applySecurityHeaders(json({ error: { code: 'unauthorized', message: 'Entre na sua conta.' } }, { status: 401 }), secure);
      }
      const back = event.request.method === 'GET' ? `?voltar=${encodeURIComponent(path + event.url.search)}` : '';
      redirect(303, `/entrar${back}`);
    }

    // Teto de escritas por pessoa (protege contra script descontrolado e abuso de uma conta roubada).
    if (event.locals.user && !SAFE.has(event.request.method)) {
      await enforce(db, 'writes', event.locals.user.id, { windowMs: 60_000, limit: config.WRITES_PER_MINUTE, message: 'Muitas operações em pouco tempo. Aguarde um instante.' });
    }

    // Limpeza oportunista de sessões e contadores vencidos (1 em ~200 requisições de escrita).
    if (!SAFE.has(event.request.method) && Math.random() < 0.005) void purgeExpired(db).catch(() => undefined);

    response = await resolve(event);
  } catch (err) {
    if (err instanceof AppError) {
      response = json({ error: { code: err.code, message: err.message } }, { status: err.status, headers: err.headers });
    } else throw err;
  }
  return applySecurityHeaders(response, secure);
};

export const handleError: HandleServerError = ({ kind, error, event }) => {
  const id = event.locals?.requestId ?? randomUUID();
  if (kind === 'unknown') {
    // Só o nome do erro e o id: nada de mensagem do banco, e-mail, cookie ou corpo da requisição.
    logger.error({ requestId: id, path: event.url.pathname, err: safeErr(error) }, 'erro no servidor');
    return { message: 'Algo deu errado. Tente de novo em instantes.', id };
  }
  // Erros esperados (404, 403...) mantêm a mensagem segura que o próprio SvelteKit ou o app definiu.
  return { id };
};
