import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;

/**
 * scrypt com os parâmetros mínimos da OWASP (Password Storage Cheat Sheet): N=2^17, r=8, p=1,
 * cerca de 128 MiB de memória por cálculo, o que encarece ataques de força bruta com GPU.
 * O Argon2id seria equivalente, mas exigiria um binário nativo; o scrypt já vem no Node.
 */
const N = 2 ** 17,
  r = 8,
  p = 1,
  KEYLEN = 64;
const maxmem = (n: number, rr: number) => 128 * n * rr + 16 * 1024 * 1024;

/** Gera "scrypt$N$r$p$salt$hash" (base64). Os parâmetros ficam no hash para permitir migrar o custo. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEYLEN, { N, r, p, maxmem: maxmem(N, r) });
  return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, rr, pp, saltB64, keyB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !keyB64) return false;
  const cost = { N: Number(n), r: Number(rr), p: Number(pp) };
  // Recusa parâmetros absurdos vindos do banco (evita travar o servidor com um hash adulterado).
  if (!(cost.N >= 2 ** 10 && cost.N <= 2 ** 20 && cost.r >= 1 && cost.r <= 16 && cost.p >= 1 && cost.p <= 4)) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, { ...cost, maxmem: maxmem(cost.N, cost.r) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** true quando o hash foi gerado com custo menor que o atual. */
export function needsRehash(stored: string): boolean {
  const [alg, n, rr, pp] = stored.split('$');
  return alg !== 'scrypt' || Number(n) < N || Number(rr) < r || Number(pp) < p;
}

// Hash usado quando o e-mail não existe, para o login levar o mesmo tempo nos dois casos.
let dummyHash: Promise<string> | undefined;
export const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')));
