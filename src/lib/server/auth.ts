import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { DB } from './db';
import { AppError, conflict, invalid } from './errors';
import { getDummyHash, hashPassword, needsRehash, verifyPassword } from './password';
import { enforce, enforceBelow, hit, reset } from './ratelimit';
import { createSession, sha256 } from './sessions';
import { invites, stores, users } from './schema';
import { getConfig } from './config';

const COMMON = new Set(['1234567890', 'password12', 'senha12345', 'qwertyuiop', '0123456789', 'abcdefghij', '1q2w3e4r5t', 'senhasenha', 'password123', 'senha123456']);

export const passwordSchema = z
  .string()
  .min(10, 'A senha precisa ter pelo menos 10 caracteres.')
  .max(128, 'A senha pode ter no máximo 128 caracteres.')
  .refine((p) => !COMMON.has(p.toLowerCase()), 'Essa senha é comum demais. Escolha outra.');

export const emailSchema = z.string().trim().toLowerCase().max(254, 'E-mail longo demais.').pipe(z.email('Informe um e-mail válido.'));
const nameSchema = z.string().trim().min(2, 'Informe o nome (mínimo 2 letras).').max(80, 'Nome longo demais.');
const storeNameSchema = z.string().trim().min(2, 'Informe o nome da loja.').max(80, 'Nome da loja longo demais.');

export const registerSchema = z.object({ name: nameSchema, storeName: storeNameSchema, email: emailSchema, password: passwordSchema });
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Informe a senha.').max(128) });
export const inviteAcceptSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema });

export type AuthResult = { userId: string; token: string; expires: Date };

const FIFTEEN_MIN = 15 * 60_000;

/** Cria a pessoa e a loja. A pessoa vira "dono". */
export async function register(db: DB, input: z.infer<typeof registerSchema>, ip: string): Promise<AuthResult> {
  const c = getConfig();
  await enforce(db, 'signup-ip', ip, { windowMs: 3_600_000, limit: c.SIGNUPS_PER_IP, message: 'Muitos cadastros deste endereço. Tente de novo mais tarde.' });
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      const [store] = await tx.insert(stores).values({ name: input.storeName }).returning({ id: stores.id });
      const [user] = await tx
        .insert(users)
        .values({ storeId: store!.id, email: input.email, name: input.name, role: 'dono', passwordHash })
        .returning({ id: users.id });
      const s = await createSession(tx, user!.id, c.SESSION_DAYS);
      return { userId: user!.id, ...s };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Já existe uma conta com esse e-mail. Entre ou use outro e-mail.');
    throw err;
  }
}

/**
 * Login. Só tentativas que FALHAM contam no limite (por endereço e por conta), então quem acerta
 * a senha nunca é bloqueado pelo uso normal. O tempo de resposta é parecido com e sem conta.
 */
export async function login(db: DB, input: z.infer<typeof loginSchema>, ip: string): Promise<AuthResult> {
  const c = getConfig();
  await enforceBelow(db, 'login-fail-ip', ip, c.LOGIN_FAILS_PER_IP, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
  await enforceBelow(db, 'login-fail-acct', input.email, c.LOGIN_FAILS_PER_ACCOUNT, 'Muitas tentativas para esta conta. Aguarde alguns minutos.');
  const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
  const stored = user && !user.disabledAt ? user.passwordHash : await getDummyHash();
  const ok = await verifyPassword(input.password, stored);
  if (!user || user.disabledAt || !ok) {
    await hit(db, 'login-fail-ip', ip, FIFTEEN_MIN);
    await hit(db, 'login-fail-acct', input.email, FIFTEEN_MIN);
    throw new AppError(401, 'bad_credentials', 'E-mail ou senha incorretos.');
  }
  await reset(db, 'login-fail-acct', input.email);
  if (needsRehash(user.passwordHash)) {
    await db.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, user.id));
  }
  const s = await createSession(db, user.id, c.SESSION_DAYS);
  return { userId: user.id, ...s };
}

// ---------- convites ----------
export const INVITE_DAYS = 7;

/** Gera o token do convite: aparece uma única vez (o banco guarda só o SHA-256). */
export function newInviteToken() {
  return randomBytes(32).toString('base64url');
}

export interface InviteInfo {
  id: string;
  storeName: string;
}

/** Convite válido = existe, não foi usado nem revogado e não expirou. */
export async function findValidInvite(db: DB, token: string): Promise<InviteInfo | undefined> {
  if (token.length < 20 || token.length > 100) return undefined;
  const [row] = await db
    .select({ id: invites.id, storeName: stores.name })
    .from(invites)
    .innerJoin(stores, eq(stores.id, invites.storeId))
    .where(and(eq(invites.tokenHash, sha256(token)), isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())))
    .limit(1);
  return row;
}

export async function acceptInvite(db: DB, token: string, input: z.infer<typeof inviteAcceptSchema>, ip: string): Promise<AuthResult> {
  const c = getConfig();
  // Quem tenta adivinhar tokens de convite também fica limitado.
  await enforce(db, 'invite-ip', ip, { windowMs: FIFTEEN_MIN, limit: 30, message: 'Muitas tentativas. Aguarde alguns minutos.' });
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      // Marca como usado de forma atômica: dois cadastros com o mesmo link não passam os dois.
      const [inv] = await tx
        .update(invites)
        .set({ usedAt: new Date() })
        .where(and(eq(invites.tokenHash, sha256(token)), isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())))
        .returning({ id: invites.id, storeId: invites.storeId, role: invites.role });
      if (!inv) throw invalid('Este convite não é mais válido. Peça um novo link ao dono da loja.');
      const [user] = await tx
        .insert(users)
        .values({ storeId: inv.storeId, email: input.email, name: input.name, role: inv.role, passwordHash })
        .returning({ id: users.id });
      await tx.update(invites).set({ usedBy: user!.id }).where(eq(invites.id, inv.id));
      const s = await createSession(tx, user!.id, c.SESSION_DAYS);
      return { userId: user!.id, ...s };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Já existe uma conta com esse e-mail.');
    throw err;
  }
}

/** Erro 23505 do Postgres (valor duplicado), venha como erro direto ou embrulhado pelo Drizzle. */
export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 4 && e; i++) {
    if ((e as { code?: string }).code === '23505') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Nome da restrição violada (para dizer qual campo repetiu). */
export function violatedConstraint(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 4 && e; i++) {
    const c = (e as { constraint?: string }).constraint;
    if (c) return c;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}
