import { z } from 'zod';

const int = (def: number, min: number, max: number) => z.coerce.number().int().min(min).max(max).default(def);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'precisa começar com postgres://')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  DATABASE_PATH: z.string().min(1).default('./data/pg'),
  VERCEL: z.string().optional(),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  SESSION_DAYS: int(7, 1, 90),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Origens extras aceitas em requisições JSON que alteram dados (além do próprio endereço do site).
  APP_ORIGINS: z
    .string()
    .default('')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  // Limites de abuso (por janela de tempo)
  LOGIN_FAILS_PER_IP: int(20, 1, 1000), // por 15 min
  LOGIN_FAILS_PER_ACCOUNT: int(8, 1, 1000), // por 15 min
  SIGNUPS_PER_IP: int(5, 1, 1000), // por hora
  WRITES_PER_MINUTE: int(240, 10, 10_000), // escritas por pessoa
});

export type Config = z.infer<typeof schema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Só o nome da variável e o problema: nunca o valor (pode ser uma senha).
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${issues}`);
  }
  const c = parsed.data;
  if (c.VERCEL && !c.DATABASE_URL) {
    throw new Error('Configuração inválida: DATABASE_URL é obrigatória na Vercel (o disco de lá não guarda dados). Crie um banco Postgres (ex.: Neon) e defina a variável.');
  }
  return { ...c, cookieSecure: c.COOKIE_SECURE ?? (c.NODE_ENV === 'production' || !!c.VERCEL) };
}

let cached: Config | undefined;
export function getConfig(): Config {
  return (cached ??= loadConfig());
}
/** Só para testes: recarrega a configuração depois de mudar process.env. */
export function resetConfig() {
  cached = undefined;
}
