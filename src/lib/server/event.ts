import { error, fail, isHttpError, isRedirect, redirect, type RequestEvent } from '@sveltejs/kit';
import { getConfig } from './config';
import { sessionCookieName } from './sessions';
import type { Ctx } from './context';
import { getDb } from './db';
import { AppError } from './errors';
import { logger, safeErr } from './logger';
import { z } from 'zod';

/** Quem é a pessoa logada, em forma de contexto de serviço. Sem sessão, manda para o login. */
export async function getCtx(event: Pick<RequestEvent, 'locals' | 'url'>): Promise<Ctx> {
  const u = event.locals.user;
  if (!u) redirect(303, '/entrar');
  return { db: await getDb(), storeId: u.storeId, userId: u.id, userName: u.name, role: u.role };
}

/** Páginas só do dono: o operador recebe 403 (e o item nem aparece no menu). */
export async function getOwnerCtx(event: Pick<RequestEvent, 'locals' | 'url'>): Promise<Ctx> {
  const ctx = await getCtx(event);
  if (ctx.role !== 'dono') error(403, 'Esta área é só para o dono da loja.');
  return ctx;
}

export function clientIp(event: Pick<RequestEvent, 'getClientAddress'>): string {
  try {
    return event.getClientAddress().slice(0, 64);
  } catch {
    return 'local';
  }
}

/** Executa uma action de formulário: erros previstos viram mensagens; os outros são registrados sem detalhes. */
export async function runAction<T>(event: Pick<RequestEvent, 'locals'>, fn: () => Promise<T>, extra: Record<string, unknown> = {}) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AppError) return fail(err.status, { error: err.message, ...err.data, ...extra });
    if (err instanceof z.ZodError) return fail(400, { error: err.issues[0]?.message ?? 'Dados inválidos.', ...extra });
    // redirect() e error() do SvelteKit precisam passar adiante
    if (isRedirect(err) || isHttpError(err)) throw err;
    logger.error({ requestId: event.locals.requestId, err: safeErr(err) }, 'erro inesperado em action');
    return fail(500, { error: 'Algo deu errado. Tente de novo em instantes.', ...extra });
  }
}

/** Lê os campos de texto de um formulário (arquivos e campos repetidos são ignorados). */
export function fields(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === 'string' && !(k in out)) out[k] = v;
  return out;
}

/** Grava o cookie de sessão: HttpOnly, SameSite=Lax e Secure (com prefixo __Host- em HTTPS). */
export function setSessionCookie(event: Pick<RequestEvent, 'cookies'>, token: string, expires: Date) {
  const c = getConfig();
  event.cookies.set(sessionCookieName(c.cookieSecure), token, { path: '/', httpOnly: true, sameSite: 'lax', secure: c.cookieSecure, expires });
}

export function clearSessionCookie(event: Pick<RequestEvent, 'cookies'>) {
  const c = getConfig();
  event.cookies.delete(sessionCookieName(c.cookieSecure), { path: '/', secure: c.cookieSecure });
}
