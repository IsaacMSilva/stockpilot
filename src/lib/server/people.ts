import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { assertOwner, audit, type Ctx } from './context';
import { INVITE_DAYS, newInviteToken } from './auth';
import { invalid, notFound } from './errors';
import { deleteUserSessions, sha256 } from './sessions';
import { auditLog, invites, stores, users } from './schema';

export const settingsSchema = z.object({
  storeName: z.string().trim().min(2, 'Informe o nome da loja.').max(80, 'Nome da loja longo demais.'),
  // percentual com até 2 casas, em texto ("5", "7,5")
  maxDiscount: z
    .string()
    .trim()
    .regex(/^\d{1,3}([.,]\d{1,2})?$/, 'Informe um percentual, como 5 ou 7,5.')
    .transform((v) => Math.round(Number(v.replace(',', '.')) * 100))
    .refine((bp) => bp >= 0 && bp <= 10_000, 'O percentual vai de 0 a 100.'),
});

export async function getSettings(ctx: Ctx) {
  const [s] = await ctx.db.select({ name: stores.name, maxDiscountBp: stores.maxOperatorDiscountBp }).from(stores).where(eq(stores.id, ctx.storeId));
  return s!;
}

export async function updateSettings(ctx: Ctx, input: z.infer<typeof settingsSchema>) {
  assertOwner(ctx);
  await ctx.db.update(stores).set({ name: input.storeName, maxOperatorDiscountBp: input.maxDiscount }).where(eq(stores.id, ctx.storeId));
  await audit(ctx.db, ctx, 'configuracoes.alteradas', { maxDiscountBp: input.maxDiscount });
}

/** Cria o convite. O token só é devolvido aqui; o banco guarda o SHA-256. */
export async function createInvite(ctx: Ctx) {
  assertOwner(ctx);
  const token = newInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  const [inv] = await ctx.db
    .insert(invites)
    .values({ storeId: ctx.storeId, tokenHash: sha256(token), role: 'operador', createdBy: ctx.userId, expiresAt })
    .returning({ id: invites.id });
  await audit(ctx.db, ctx, 'convite.criado', { inviteId: inv!.id });
  return { id: inv!.id, token, expiresAt };
}

export async function listActiveInvites(ctx: Ctx) {
  assertOwner(ctx);
  return ctx.db
    .select({ id: invites.id, expiresAt: invites.expiresAt, createdAt: invites.createdAt, role: invites.role })
    .from(invites)
    .where(and(eq(invites.storeId, ctx.storeId), isNull(invites.usedAt), isNull(invites.revokedAt)))
    .orderBy(desc(invites.createdAt))
    .then((rows) => rows.filter((r) => r.expiresAt.getTime() > Date.now()));
}

export async function revokeInvite(ctx: Ctx, id: string) {
  assertOwner(ctx);
  const res = await ctx.db
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(and(eq(invites.id, id), eq(invites.storeId, ctx.storeId), isNull(invites.usedAt), isNull(invites.revokedAt)))
    .returning({ id: invites.id });
  if (!res.length) throw notFound('Convite não encontrado.');
  await audit(ctx.db, ctx, 'convite.revogado', { inviteId: id });
}

export async function listPeople(ctx: Ctx) {
  assertOwner(ctx);
  return ctx.db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, disabledAt: users.disabledAt, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.storeId, ctx.storeId))
    .orderBy(users.createdAt);
}

/** Desativa um operador: a conta fica (os lançamentos dele continuam no histórico), mas não entra mais. */
export async function removeOperator(ctx: Ctx, userId: string) {
  assertOwner(ctx);
  if (userId === ctx.userId) throw invalid('Você não pode remover a si mesmo.');
  const res = await ctx.db
    .update(users)
    .set({ disabledAt: new Date() })
    .where(and(eq(users.id, userId), eq(users.storeId, ctx.storeId), eq(users.role, 'operador'), isNull(users.disabledAt), ne(users.id, ctx.userId)))
    .returning({ id: users.id });
  if (!res.length) throw notFound('Pessoa não encontrada.');
  await deleteUserSessions(ctx.db, userId);
  await audit(ctx.db, ctx, 'operador.removido', { userId });
}

export async function listAudit(ctx: Ctx, limit = 30) {
  assertOwner(ctx);
  return ctx.db
    .select({ id: auditLog.id, action: auditLog.action, detail: auditLog.detail, createdAt: auditLog.createdAt, userId: auditLog.userId })
    .from(auditLog)
    .where(eq(auditLog.storeId, ctx.storeId))
    .orderBy(desc(auditLog.id))
    .limit(limit);
}
