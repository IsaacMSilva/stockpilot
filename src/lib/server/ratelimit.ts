import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Q } from './db';
import { AppError } from './errors';

/**
 * Contadores no Postgres. Na Vercel cada requisição pode cair numa instância diferente;
 * com contadores em memória, bastaria distribuir as tentativas para passar do limite.
 * A chave guardada é um SHA-256: o banco não fica com IP nem e-mail.
 */
const keyOf = (name: string, k: string) => createHash('sha256').update(`${name}:${k}`).digest('hex');

export interface Hit {
  hits: number;
  resetAt: Date;
}

/** Conta mais um uso na janela e devolve o total. */
export async function hit(db: Q, name: string, key: string, windowMs: number): Promise<Hit> {
  const res = await db.execute(sql`
    INSERT INTO rate_limits (key, hits, reset_at) VALUES (${keyOf(name, key)}, 1, now() + make_interval(secs => ${windowMs / 1000}::float8))
    ON CONFLICT (key) DO UPDATE SET
      hits     = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.hits + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
    RETURNING hits, reset_at`);
  const row = res.rows[0] as { hits: number; reset_at: Date | string };
  return { hits: Number(row.hits), resetAt: new Date(row.reset_at) };
}

/** Lê o contador sem somar. */
export async function peek(db: Q, name: string, key: string): Promise<number> {
  const res = await db.execute(sql`SELECT hits FROM rate_limits WHERE key = ${keyOf(name, key)} AND reset_at > now()`);
  return Number((res.rows[0] as { hits?: number } | undefined)?.hits ?? 0);
}

export async function reset(db: Q, name: string, key: string) {
  await db.execute(sql`DELETE FROM rate_limits WHERE key = ${keyOf(name, key)}`);
}

function tooMany(message: string, resetAt?: Date) {
  const retry = resetAt ? Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000)) : 60;
  return new AppError(429, 'rate_limited', message, { 'Retry-After': String(retry) });
}

/** Soma um uso e recusa com 429 se passou do limite. */
export async function enforce(db: Q, name: string, key: string, o: { windowMs: number; limit: number; message: string }) {
  const h = await hit(db, name, key, o.windowMs);
  if (h.hits > o.limit) throw tooMany(o.message, h.resetAt);
}

/** Recusa com 429 se o contador já chegou ao limite, sem somar (usado para "só falhas contam"). */
export async function enforceBelow(db: Q, name: string, key: string, limit: number, message: string) {
  if ((await peek(db, name, key)) >= limit) throw tooMany(message);
}
