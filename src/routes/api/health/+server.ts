import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { json } from '#lib/server/http';

/** Verificação de saúde (Docker, monitoramento). Não revela versão nem detalhes do banco. */
export const GET = async () => {
  try {
    await (await getDb()).execute(sql`SELECT 1`);
    return json({ status: 'ok' });
  } catch {
    return json({ status: 'indisponivel' }, 503);
  }
};
