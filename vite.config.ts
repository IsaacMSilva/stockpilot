import { sveltekit } from '@sveltejs/kit/vite';
import adapterNode from '@sveltejs/adapter-node';
import adapterVercel from '@sveltejs/adapter-vercel';
import { defineConfig } from 'vitest/config';

// Origens extras aceitas em envios de formulário (além do próprio endereço do site). Veja APP_ORIGINS no .env.example.
const trustedOrigins = (process.env.APP_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [
    sveltekit({
      // Na Vercel (variável VERCEL definida no build) usa o adapter da Vercel; fora dela, o servidor Node (Docker).
      adapter: process.env.VERCEL ? adapterVercel({ regions: ['gru1'] }) : adapterNode(),
      csrf: { trustedOrigins },
      csp: {
        // Nonce por requisição: o SvelteKit acrescenta o nonce em todos os scripts que ele mesmo gera.
        mode: 'nonce',
        directives: {
          'default-src': ['self'],
          'script-src': ['self'],
          'style-src': ['self'],
          // Atributos style="..." gerados pelo Svelte (barras de nível, gráficos). Não permite <style> inline nem scripts.
          'style-src-attr': ['unsafe-inline'],
          'img-src': ['self', 'data:'],
          'font-src': ['self'],
          'connect-src': ['self'],
          'object-src': ['none'],
          'base-uri': ['self'],
          'form-action': ['self'],
          'frame-ancestors': ['none'],
        },
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    env: { NODE_ENV: 'test' },
    // PGlite em memória por arquivo de teste: arquivos rodam em processos separados.
    pool: 'forks',
  },
});
