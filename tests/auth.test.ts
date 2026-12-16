import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { actions as entrar } from '../src/routes/entrar/+page.server';
import { actions as cadastro } from '../src/routes/cadastro/+page.server';
import { actions as convite, load as conviteLoad } from '../src/routes/convite/[token]/+page.server';
import { actions as sair } from '../src/routes/sair/+page.server';
import { handle } from '../src/hooks.server';
import { resetConfig } from '#lib/server/config';
import { getDb } from '#lib/server/db';
import { createInvite, revokeInvite } from '#lib/server/people';
import { hashPassword, needsRehash, verifyPassword } from '#lib/server/password';
import { invites, sessions, stores, users } from '#lib/server/schema';
import { findSessionUser } from '#lib/server/sessions';
import { attempt, freshIp, makeEvent, newPerson, newStore, sessionUser, uniq } from './helpers';

const PW = 'senha-bem-forte-123';
const email = () => `${uniq('pessoa')}@Example.com`;

async function signUp(over: Record<string, string> = {}, ip = freshIp()) {
  const form = { name: 'Ana Souza', storeName: 'Mercadinho ' + uniq(), email: email(), password: PW, password2: PW, ...over };
  const { event, setCookies } = makeEvent({ form, ip });
  const r = await attempt(() => cadastro.default(event));
  return { form, r, setCookies, ip };
}

describe('cadastro, senha e sessão', () => {
  it('cria pessoa (dono) e loja, e guarda só hashes: scrypt N=2^17 e SHA-256 do token', async () => {
    const { form, r, setCookies } = await signUp();
    expect(r).toMatchObject({ ok: false, status: 303, location: '/caixa' });
    const c = setCookies[0]!;
    expect(c.name).toBe('stockpilot_session');
    expect(c.opts).toMatchObject({ path: '/', httpOnly: true, sameSite: 'lax' });
    const db = await getDb();
    const [u] = await db.select().from(users).where(eq(users.email, form.email.toLowerCase()));
    expect(u!.role).toBe('dono');
    expect(u!.passwordHash).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(u!.passwordHash).not.toContain(PW);
    const [s] = await db.select().from(sessions).where(eq(sessions.userId, u!.id));
    expect(s!.id).toBe(createHash('sha256').update(c.value).digest('hex'));
    expect(s!.id).not.toBe(c.value);
    const [st] = await db.select().from(stores).where(eq(stores.id, u!.storeId));
    expect(st!.name).toBe(form.storeName);
  });

  it('em HTTPS o cookie é __Host-, Secure, HttpOnly, SameSite=Lax e Path=/ (sem Domain)', async () => {
    process.env.COOKIE_SECURE = 'true';
    resetConfig();
    try {
      const { setCookies } = await signUp();
      expect(setCookies[0]!.name).toBe('__Host-stockpilot_session');
      expect(setCookies[0]!.opts).toMatchObject({ path: '/', httpOnly: true, sameSite: 'lax', secure: true });
      expect(setCookies[0]!.opts.domain).toBeUndefined();
    } finally {
      delete process.env.COOKIE_SECURE;
      resetConfig();
    }
  });

  it('recusa senha curta, senha comum, senhas diferentes, e-mail inválido e e-mail repetido', async () => {
    expect((await signUp({ password: 'curta', password2: 'curta' })).r).toMatchObject({ ok: true });
    const weak = await signUp({ password: 'senha12345', password2: 'senha12345' });
    expect(JSON.stringify((weak.r as { value: unknown }).value)).toMatch(/comum demais/);
    expect(JSON.stringify((await signUp({ password2: 'outra-senha-123' })).r)).toMatch(/não são iguais/);
    expect(JSON.stringify((await signUp({ email: 'sem-arroba' })).r)).toMatch(/e-mail válido/);
    const first = await signUp();
    const dup = await signUp({ email: first.form.email.toUpperCase() });
    expect(JSON.stringify((dup.r as { value: unknown }).value)).toMatch(/Já existe uma conta/);
  });

  it('campo-armadilha: robô que o preenche não cria conta', async () => {
    const e = email().toLowerCase();
    const r = await signUp({ website: 'http://spam.example', email: e });
    expect(r.r).toMatchObject({ ok: false, status: 303, location: '/entrar' });
    expect(r.setCookies).toHaveLength(0);
    const db = await getDb();
    expect(await db.select().from(users).where(eq(users.email, e))).toHaveLength(0);
  });

  it('limita cadastros por endereço IP', async () => {
    const ip = freshIp();
    const results = [];
    for (let i = 0; i < 6; i++) results.push((await signUp({ password: PW }, ip)).r);
    expect(results.slice(0, 5).every((r) => !r.ok && (r as { status: number }).status === 303)).toBe(true);
    expect(JSON.stringify((results[5] as { value: unknown }).value)).toMatch(/Muitos cadastros/);
  });

  it('scrypt: verifica, rejeita parâmetros absurdos e pede novo hash quando o custo é menor', async () => {
    const h = await hashPassword('abc');
    expect(await verifyPassword('abc', h)).toBe(true);
    expect(await verifyPassword('abd', h)).toBe(false);
    expect(await verifyPassword('abc', h.replace('$131072$', '$4294967296$'))).toBe(false);
    expect(await verifyPassword('abc', 'texto-qualquer')).toBe(false);
    expect(needsRehash(h)).toBe(false);
    expect(needsRehash(h.replace('$131072$', '$16384$'))).toBe(true);
  });
});

describe('login', () => {
  async function account() {
    const s = await signUp();
    return s.form;
  }
  const doLogin = (em: string, pw: string, ip = freshIp(), voltar?: string) => {
    const { event, setCookies } = makeEvent({ form: { email: em, password: pw, ...(voltar ? { voltar } : {}) }, ip });
    return attempt(() => entrar.default(event)).then((r) => ({ r, setCookies }));
  };

  it('entra com a senha certa e volta para o destino seguro', async () => {
    const a = await account();
    const ok = await doLogin(a.email, PW, freshIp(), '/estoque?filtro=baixo');
    expect(ok.r).toMatchObject({ ok: false, status: 303, location: '/estoque?filtro=baixo' });
    expect(ok.setCookies[0]!.name).toBe('stockpilot_session');
    const evil = await doLogin(a.email, PW, freshIp(), 'https://evil.example/x');
    expect(evil.r).toMatchObject({ status: 303, location: '/caixa' });
    expect((await doLogin(a.email, PW, freshIp(), '//evil.example')).r).toMatchObject({ location: '/caixa' });
  });

  it('erro de e-mail e de senha têm a mesma resposta (não revela quem tem conta)', async () => {
    const a = await account();
    const wrongPw = await doLogin(a.email, 'senha-errada-123');
    const noUser = await doLogin('ninguem@example.com', 'senha-errada-123');
    const body = (x: typeof wrongPw) => JSON.stringify((x.r as { value: { status: number; data: { error: string } } }).value);
    expect(body(wrongPw).replace(a.email, '')).toBe(body(noUser).replace('ninguem@example.com', ''));
    expect(body(wrongPw)).toMatch(/E-mail ou senha incorretos/);
    expect(wrongPw.setCookies).toHaveLength(0);
  });

  it('bloqueia depois de 8 erros na mesma conta (mesmo vindo de IPs diferentes) e acertar a senha não é bloqueado antes', async () => {
    const a = await account();
    for (let i = 0; i < 7; i++) await doLogin(a.email, 'errada-errada-1');
    expect((await doLogin(a.email, PW)).r).toMatchObject({ status: 303 }); // 7 erros ainda deixam entrar, e acertar zera o contador
    for (let i = 0; i < 8; i++) await doLogin(a.email, 'errada-errada-1', freshIp());
    const blocked = await doLogin(a.email, PW, freshIp());
    expect(JSON.stringify((blocked.r as { value: unknown }).value)).toMatch(/Muitas tentativas para esta conta/);
    expect((blocked.setCookies as unknown[]).length).toBe(0);
  });

  it('bloqueia o endereço IP depois de 20 erros em contas diferentes (credential stuffing)', async () => {
    const ip = freshIp();
    for (let i = 0; i < 20; i++) await doLogin(`alvo${i}@example.com`, 'errada-errada-1', ip);
    const r = await doLogin('alvo99@example.com', 'errada-errada-1', ip);
    expect(JSON.stringify((r.r as { value: unknown }).value)).toMatch(/Muitas tentativas/);
  });

  it('pessoa removida não entra mais e perde a sessão', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const db = await getDb();
    const hash = await hashPassword(PW);
    const [row] = await db.select().from(users).where(eq(users.id, op.userId));
    await db.update(users).set({ passwordHash: hash }).where(eq(users.id, op.userId));
    expect((await doLogin(row!.email, PW)).r).toMatchObject({ status: 303 });
    await db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, op.userId));
    const r = await doLogin(row!.email, PW);
    expect(JSON.stringify((r.r as { value: unknown }).value)).toMatch(/E-mail ou senha incorretos/);
  });

  it('sair apaga a sessão deste aparelho; sair de todos apaga todas', async () => {
    const a = await account();
    const l1 = await doLogin(a.email, PW);
    const l2 = await doLogin(a.email, PW);
    const t1 = l1.setCookies[0]!.value;
    const t2 = l2.setCookies[0]!.value;
    const db = await getDb();
    expect(await findSessionUser(db, t1)).toBeDefined();
    const { event } = makeEvent({ form: {}, cookies: { stockpilot_session: t1 } });
    await attempt(() => sair.sair(event));
    expect(await findSessionUser(db, t1)).toBeUndefined();
    expect(await findSessionUser(db, t2)).toBeDefined();
    const u = await findSessionUser(db, t2);
    const ev2 = makeEvent({ form: {}, user: u!, cookies: { stockpilot_session: t2 } });
    await attempt(() => sair.todos(ev2.event));
    expect(await findSessionUser(db, t2)).toBeUndefined();
  });
});

describe('convite', () => {
  const accept = (token: string, form: Record<string, string>, ip = freshIp()) => {
    const { event, setCookies } = makeEvent({ form, ip, params: { token } });
    return attempt(() => convite.default(event)).then((r) => ({ r, setCookies }));
  };
  const person = () => ({ name: 'Bruno Lima', email: email(), password: PW, password2: PW });

  it('link de uso único: vira operador da mesma loja, e o token só existe como hash', async () => {
    const dono = await newStore();
    const inv = await createInvite(dono);
    const db = await getDb();
    const stored = await db.select().from(invites).where(eq(invites.id, inv.id));
    expect(stored[0]!.tokenHash).toBe(createHash('sha256').update(inv.token).digest('hex'));
    expect(JSON.stringify(stored[0])).not.toContain(inv.token);
    expect(await conviteLoad({ params: { token: inv.token }, locals: { user: null } } as never)).toMatchObject({ valid: true });
    const p = person();
    const ok = await accept(inv.token, p);
    expect(ok.r).toMatchObject({ status: 303, location: '/caixa' });
    expect(ok.setCookies).toHaveLength(1);
    const [u] = await db.select().from(users).where(eq(users.email, p.email.toLowerCase()));
    expect(u).toMatchObject({ role: 'operador', storeId: dono.storeId });
    const again = await accept(inv.token, person());
    expect(JSON.stringify((again.r as { value: unknown }).value)).toMatch(/não é mais válido/);
    expect(await conviteLoad({ params: { token: inv.token }, locals: { user: null } } as never)).toMatchObject({ valid: false });
  });

  it('convite revogado, expirado ou inventado não funciona', async () => {
    const dono = await newStore();
    const db = await getDb();
    const a = await createInvite(dono);
    await revokeInvite(dono, a.id);
    expect(JSON.stringify((await accept(a.token, person())).r)).toMatch(/não é mais válido/);
    const b = await createInvite(dono);
    await db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invites.id, b.id));
    expect(JSON.stringify((await accept(b.token, person())).r)).toMatch(/não é mais válido/);
    expect(JSON.stringify((await accept('x'.repeat(43), person())).r)).toMatch(/não é mais válido/);
  });

  it('o convite expira em 7 dias e dois cadastros ao mesmo tempo com o mesmo link: só um passa', async () => {
    const dono = await newStore();
    const inv = await createInvite(dono);
    expect(Math.round((inv.expiresAt.getTime() - Date.now()) / 86_400_000)).toBe(7);
    const [x, y] = await Promise.all([accept(inv.token, person()), accept(inv.token, person())]);
    const okCount = [x, y].filter((z) => !z.r.ok && (z.r as { status: number }).status === 303).length;
    expect(okCount).toBe(1);
  });
});

describe('guarda central (hook)', () => {
  const run = (path: string, opts: { method?: string; user?: ReturnType<typeof sessionUser> | null; cookieToken?: string } = {}) => {
    const { event } = makeEvent({ url: 'http://localhost:5180' + path, method: opts.method ?? 'GET', user: null, cookies: opts.cookieToken ? { stockpilot_session: opts.cookieToken } : {} });
    return attempt(() => handle({ event, resolve: async () => new Response('conteudo', { status: 200 }) }));
  };

  it('sem sessão: páginas redirecionam para /entrar e a API responde 401, sem vazar nada', async () => {
    const page = await run('/estoque?filtro=baixo');
    expect(page).toMatchObject({ ok: false, status: 303 });
    expect((page as { location: string }).location).toBe('/entrar?voltar=%2Festoque%3Ffiltro%3Dbaixo');
    const api = await run('/api/pdv/buscar?q=x');
    expect(api.ok && api.value.status).toBe(401);
    for (const p of ['/caixa', '/configuracoes', '/relatorios/exportar?tipo=vendas', '/estoque/exportar.csv', '/api/busca?q=a', '/compras', '/caixa/venda/00000000-0000-0000-0000-000000000000']) {
      const r = await run(p);
      expect(r.ok ? r.value.status : (r as { status: number }).status, p).toBeGreaterThanOrEqual(300);
      expect(r.ok ? r.value.status : (r as { status: number }).status, p).toBeLessThan(500);
    }
  });

  it('rotas públicas passam e a sessão válida entra, com cabeçalhos de segurança', async () => {
    const dono = await newStore();
    const { createSession } = await import('#lib/server/sessions');
    const s = await createSession(dono.db, dono.userId, 1);
    const pub = await run('/entrar');
    expect(pub.ok && pub.value.status).toBe(200);
    const priv = await run('/caixa', { cookieToken: s.token });
    expect(priv.ok).toBe(true);
    if (!priv.ok) return;
    const h = priv.value.headers;
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('x-frame-options')).toBe('DENY');
    expect(h.get('referrer-policy')).toBeTruthy();
    expect(h.get('permissions-policy')).toMatch(/camera=\(\)/);
    expect(h.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(h.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(h.get('cache-control')).toBe('no-store');
    expect(h.get('x-powered-by')).toBeNull();
    expect(h.get('strict-transport-security')).toBeNull(); // só em HTTPS
  });

  it('token inválido não autentica', async () => {
    const r = await run('/caixa', { cookieToken: 'a'.repeat(43) });
    expect(r).toMatchObject({ ok: false, status: 303 });
  });

  it('limita escritas por pessoa por minuto (429)', async () => {
    process.env.WRITES_PER_MINUTE = '10';
    resetConfig();
    try {
      const dono = await newStore();
      const { createSession } = await import('#lib/server/sessions');
      const s = await createSession(dono.db, dono.userId, 1);
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const r = await run('/api/pdv/venda', { method: 'POST', cookieToken: s.token });
        statuses.push(r.ok ? r.value.status : -1);
      }
      expect(statuses.slice(0, 10).every((x) => x === 200)).toBe(true);
      expect(statuses[10]).toBe(429);
    } finally {
      delete process.env.WRITES_PER_MINUTE;
      resetConfig();
    }
  });
});
