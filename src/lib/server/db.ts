import { mkdirSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import * as schema from './schema';
import { getConfig } from './config';
import { loadMigrations } from './migrations';

/** Banco do Drizzle. Funciona igual com o Postgres real (Neon, Docker) e com o PGlite (dev e testes). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DB = PgDatabase<any, typeof schema>;
/** Transação ou banco: os serviços aceitam os dois. */
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
export type Q = DB | Tx;

// Número arbitrário que identifica o lock das migrações (duas instâncias nunca migram ao mesmo tempo).
const MIGRATION_LOCK = 7_364_204;

export async function migrate(db: DB) {
  const migrations = loadMigrations();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`);
    await tx.execute(sql`CREATE SCHEMA IF NOT EXISTS drizzle`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`);
    const last = await tx.execute(sql`SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`);
    const lastAt = Number((last.rows[0] as { created_at?: string } | undefined)?.created_at ?? 0);
    for (const m of migrations) {
      if (m.folderMillis <= lastAt) continue;
      for (const stmt of m.sql) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${m.hash}, ${m.folderMillis})`);
    }
  });
}

export interface OpenTarget {
  url?: string;
  path: string;
}

export async function openDatabase(target: OpenTarget): Promise<{ db: DB; close: () => Promise<void> }> {
  if (target.url) {
    const [{ default: pg }, { drizzle }] = await Promise.all([import('pg'), import('drizzle-orm/node-postgres')]);
    // Pool pequeno: em serverless cada instância atende poucas requisições por vez.
    const pool = new pg.Pool({ connectionString: target.url, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    const db = drizzle(pool, { schema }) as unknown as DB;
    await migrate(db);
    return { db, close: () => pool.end() };
  }
  const [{ PGlite }, { drizzle }] = await Promise.all([import('@electric-sql/pglite'), import('drizzle-orm/pglite')]);
  if (target.path !== ':memory:') mkdirSync(target.path, { recursive: true });
  const lite = target.path === ':memory:' ? new PGlite() : new PGlite(target.path);
  const db = drizzle(lite, { schema }) as unknown as DB;
  await migrate(db);
  return { db, close: () => lite.close() };
}

const g = globalThis as unknown as { __stockpilot_db?: Promise<DB> };

/** Uma conexão por processo (reaproveitada entre requisições e entre recarregamentos do modo dev). */
export function getDb(): Promise<DB> {
  g.__stockpilot_db ??= (async () => {
    const c = getConfig();
    const { db } = await openDatabase({ url: c.DATABASE_URL, path: c.NODE_ENV === 'test' ? ':memory:' : c.DATABASE_PATH });
    return db;
  })().catch((err) => {
    g.__stockpilot_db = undefined; // permite tentar de novo na próxima requisição
    throw err;
  });
  return g.__stockpilot_db;
}
