import { defineConfig } from 'drizzle-kit';

// Só gera o SQL das migrações a partir do schema; nunca conecta a um banco.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/server/schema.ts',
  out: './drizzle',
});
