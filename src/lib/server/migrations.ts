import { createHash } from 'node:crypto';
import journal from '../../../drizzle/meta/_journal.json';

/**
 * As migrações SQL entram no pacote em tempo de build (import.meta.glob), em vez de serem lidas do disco:
 * na Vercel a pasta drizzle/ não existe em tempo de execução.
 */
const files = import.meta.glob('../../../drizzle/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export interface Migration {
  hash: string;
  folderMillis: number;
  sql: string[];
}

export function loadMigrations(): Migration[] {
  return journal.entries.map((entry) => {
    const key = Object.keys(files).find((k) => k.endsWith(`/${entry.tag}.sql`));
    if (!key) throw new Error(`Migração ${entry.tag} não encontrada no pacote.`);
    const query = files[key]!;
    return {
      // Mesmo cálculo do drizzle-orm (SHA-256 do SQL), para ser compatível com bancos já migrados por ele.
      hash: createHash('sha256').update(query).digest('hex'),
      folderMillis: entry.when,
      sql: query.split('--> statement-breakpoint'),
    };
  });
}
