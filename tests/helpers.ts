import { randomUUID } from 'node:crypto';
import type { Ctx, Role } from '#lib/server/context';
import { getDb } from '#lib/server/db';
import { createProduct, type ProductInput } from '#lib/server/products';
import { stores, users } from '#lib/server/schema';
import type { SessionUser } from '#lib/server/sessions';

let n = 0;
export const uniq = (p = 'x') => `${p}${++n}${randomUUID().slice(0, 6)}`;
export const freshIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

/** Cria uma loja com um dono diretamente no banco (sem gastar tempo com scrypt). */
export async function newStore(name = uniq('Loja ')): Promise<Ctx> {
  const db = await getDb();
  const [s] = await db.insert(stores).values({ name }).returning({ id: stores.id });
  const [u] = await db
    .insert(users)
    .values({ storeId: s!.id, email: `${uniq('dono')}@example.com`, name: 'Dona ' + name, role: 'dono', passwordHash: 'x' })
    .returning({ id: users.id });
  return { db, storeId: s!.id, userId: u!.id, userName: 'Dona ' + name, role: 'dono' };
}

export async function newPerson(owner: Ctx, role: Role = 'operador'): Promise<Ctx> {
  const [u] = await owner.db
    .insert(users)
    .values({ storeId: owner.storeId, email: `${uniq('op')}@example.com`, name: 'Pessoa ' + uniq(), role, passwordHash: 'x' })
    .returning({ id: users.id, name: users.name });
  return { ...owner, userId: u!.id, userName: u!.name, role };
}

export const sessionUser = (ctx: Ctx, storeName = 'Loja'): SessionUser => ({ id: ctx.userId, name: ctx.userName, email: 'x@example.com', role: ctx.role, storeId: ctx.storeId, storeName });

let skuN = 0;
export async function addProduct(owner: Ctx, over: Partial<ProductInput> & { initial?: number } = {}) {
  const { initial = 0, ...rest } = over;
  const input: ProductInput = {
    sku: `SKU${++skuN}-${randomUUID().slice(0, 4)}`,
    name: `Produto ${skuN}`,
    barcode: null,
    category: null,
    unit: 'un',
    priceCents: 1000,
    costCents: 600,
    minQty: 0,
    supplierId: null,
    ...rest,
  };
  const id = await createProduct(owner, input, initial);
  return { id, ...input };
}

/** Evento mínimo do SvelteKit para chamar actions e endpoints direto. */
export function makeEvent(opts: {
  url?: string;
  method?: string;
  user?: SessionUser | null;
  body?: unknown;
  form?: Record<string, string>;
  headers?: Record<string, string>;
  params?: Record<string, string>;
  ip?: string;
  cookies?: Record<string, string>;
}) {
  const url = new URL(opts.url ?? 'http://localhost:5180/');
  const headers = new Headers(opts.headers);
  let body: BodyInit | undefined;
  if (opts.form) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(opts.form)) fd.set(k, v);
    body = fd;
  } else if (opts.body !== undefined) {
    body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }
  const method = opts.method ?? (body ? 'POST' : 'GET');
  const request = new Request(url, { method, headers, body });
  const jar = new Map(Object.entries(opts.cookies ?? {}));
  const setCookies: { name: string; value: string; opts: Record<string, unknown> }[] = [];
  const cookies = {
    get: (k: string) => jar.get(k),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, o: Record<string, unknown>) => {
      setCookies.push({ name, value, opts: o });
      jar.set(name, value);
    },
    delete: (name: string, o: Record<string, unknown>) => {
      setCookies.push({ name, value: '', opts: { ...o, deleted: true } });
      jar.delete(name);
    },
    serialize: () => '',
  };
  const event = {
    request,
    url,
    params: opts.params ?? {},
    locals: { user: opts.user ?? null, requestId: randomUUID() },
    cookies,
    getClientAddress: () => opts.ip ?? freshIp(),
    isDataRequest: false,
    isSubRequest: false,
    setHeaders: () => undefined,
    platform: undefined,
    route: { id: '/' },
    fetch,
  } as unknown;
  // Tipado como any: cada action/endpoint espera um RequestEvent com rota própria, e aqui montamos só o que o código usa.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { event: event as any, setCookies };
}

/** Roda uma action/endpoint e devolve o corpo (ActionFailure/redirect viram objetos simples). */
export async function attempt<T>(fn: () => T | Promise<T>): Promise<{ ok: true; value: T } | { ok: false; status: number; body?: unknown; location?: string }> {
  try {
    return { ok: true, value: await fn() as Awaited<T> };
  } catch (e) {
    const x = e as { status?: number; location?: string; body?: unknown };
    if (typeof x?.status === 'number') return { ok: false, status: x.status, location: x.location, body: x.body };
    throw e;
  }
}
