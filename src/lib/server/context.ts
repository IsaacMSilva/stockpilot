import type { DB, Q } from './db';
import { forbidden } from './errors';
import { auditLog } from './schema';

export type Role = 'dono' | 'operador';

/** Quem está pedindo, e em qual loja. Todo serviço recebe isto e filtra por storeId. */
export interface Ctx {
  db: DB;
  storeId: string;
  userId: string;
  userName: string;
  role: Role;
}

export const isOwner = (ctx: Pick<Ctx, 'role'>) => ctx.role === 'dono';

/** Defesa no servidor: ações do dono recusam o operador mesmo que alguém monte a requisição na mão. */
export function assertOwner(ctx: Pick<Ctx, 'role'>) {
  if (!isOwner(ctx)) throw forbidden('Só o dono da loja pode fazer isso.');
}

/** Registro de atividades sensíveis (preço, cancelamento, pessoas, configurações). Sem dados pessoais. */
export async function audit(q: Q, ctx: Pick<Ctx, 'storeId' | 'userId'>, action: string, detail?: Record<string, unknown>) {
  await q.insert(auditLog).values({ storeId: ctx.storeId, userId: ctx.userId, action, detail: detail ? JSON.stringify(detail).slice(0, 1000) : null });
}
