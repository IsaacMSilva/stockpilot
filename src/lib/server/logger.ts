import pino from 'pino';

/**
 * Logs em JSON. Nunca registre e-mail, senha, cookie ou token: use só ids e códigos.
 * Os caminhos em "redact" são uma segunda barreira, caso alguém passe esses campos sem querer.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: ['password', 'email', 'cookie', 'token', 'authorization', 'req.headers.cookie', 'req.headers.authorization', '*.password', '*.email', '*.token'],
    censor: '[oculto]',
  },
});

/**
 * Resumo seguro de um erro para o log: só o tipo e o código do Postgres (se houver).
 * A mensagem do Drizzle inclui o SQL e os parâmetros (que podem ter dados da loja), então só vai para o log em nível debug.
 */
export function safeErr(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { name: 'desconhecido' };
  const cause = (err as { cause?: { code?: string } }).cause;
  const code = cause?.code ?? (err as { code?: string }).code;
  if (logger.isLevelEnabled('debug')) logger.debug({ message: err.message }, 'detalhe do erro (só em debug)');
  // Os diagnósticos do próprio SvelteKit (nome 'SvelteKit error') não carregam dados da loja e ajudam a achar o problema.
  if (err.name === 'SvelteKit error') return { name: err.name, message: err.message.slice(0, 300) };
  return { name: err.name, ...(code ? { code } : {}) };
}
