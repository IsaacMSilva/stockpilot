import { z } from 'zod';
import { type Config, getConfig } from './config';
import { AppError } from './errors';
import { logger, safeErr } from './logger';

z.config(z.locales.pt());

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

/**
 * Proteção contra CSRF nos endpoints JSON (os formulários do SvelteKit já têm a sua própria checagem de Origin).
 * Soma-se ao cookie SameSite=Lax: navegadores sempre mandam Origin em POST/PUT/PATCH/DELETE vindos de outro site.
 * Só passa se a origem for o próprio site (a que o SvelteKit enxerga) ou estiver em APP_ORIGINS.
 */
export function checkOrigin(request: Request, ownOrigin: string, config: Config = getConfig()) {
  if (SAFE.has(request.method)) return;
  const origin = request.headers.get('origin');
  if (!origin) {
    // Clientes que não são navegador (curl, testes) não mandam Origin. Um navegador que manda Sec-Fetch-Site
    // diferente de same-origin sem Origin não deve ser aceito.
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') throw new AppError(403, 'forbidden_origin', 'Origem não permitida.');
    return;
  }
  if (origin === ownOrigin || config.APP_ORIGINS.includes(origin)) return;
  throw new AppError(403, 'forbidden_origin', 'Origem não permitida.');
}

/** Lê um corpo JSON respeitando um teto de bytes (não confia no Content-Length). */
export async function readJson(request: Request, maxBytes = 64 * 1024): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.toLowerCase().startsWith('application/json')) throw new AppError(415, 'unsupported_media', 'Envie o conteúdo como JSON.');
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new AppError(413, 'too_large', 'Conteúdo grande demais.');
  if (!request.body) throw new AppError(400, 'invalid', 'Corpo vazio.');
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new AppError(413, 'too_large', 'Conteúdo grande demais.');
    }
    parts.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw new AppError(400, 'invalid', 'JSON inválido.');
  }
}

/** Transforma qualquer erro numa resposta JSON sem detalhes internos. */
export function errorResponse(err: unknown, requestId?: string): Response {
  if (err instanceof AppError) return json({ error: { code: err.code, message: err.message, ...err.data } }, err.status, err.headers);
  if (err instanceof z.ZodError) return json({ error: { code: 'invalid', message: err.issues[0]?.message ?? 'Dados inválidos.' } }, 400);
  logger.error({ requestId, err: safeErr(err) }, 'erro inesperado');
  return json({ error: { code: 'internal', message: 'Algo deu errado. Tente de novo em instantes.' } }, 500);
}

/** Destino seguro para "voltar para onde eu estava": só caminhos do próprio site. */
export function safeNext(value: string | null | undefined, fallback = '/caixa'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\x00-\x1f]/.test(value)) return fallback;
  if (value.startsWith('/entrar') || value.startsWith('/cadastro') || value.startsWith('/api/')) return fallback;
  return value;
}
