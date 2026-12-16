import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, lte } from 'drizzle-orm';
import type { Q } from './db';
import type { Role } from './context';
import { rateLimits, sessions, stores, users } from './schema';

/**
 * Em HTTPS o cookie usa o prefixo __Host-: o navegador só aceita com Secure, Path=/ e sem Domain,
 * o que impede subdomínios de sobrescrever a sessão. Em http://localhost o prefixo é impossível (exige Secure).
 */
export const sessionCookieName = (secure: boolean) => (secure ? '__Host-stockpilot_session' : 'stockpilot_session');

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  storeId: string;
  storeName: string;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Cria a sessão e devolve o token opaco (vai só para o cookie; no banco fica o SHA-256). */
export async function createSession(db: Q, userId: string, days: number) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + days * 86_400_000);
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt: expires });
  return { token, expires };
}

export async function findSessionUser(db: Q, token: string): Promise<SessionUser | undefined> {
  if (token.length < 20 || token.length > 100) return undefined;
  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      storeId: users.storeId,
      storeName: stores.name,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(stores, eq(stores.id, users.storeId))
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date()), isNull(users.disabledAt)))
    .limit(1);
  return row ? { ...row, role: row.role as Role } : undefined;
}

export async function deleteSession(db: Q, token: string) {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

export async function deleteUserSessions(db: Q, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Limpa sessões vencidas e contadores de limite expirados. */
export async function purgeExpired(db: Q) {
  const now = new Date();
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.delete(rateLimits).where(lte(rateLimits.resetAt, now));
}
