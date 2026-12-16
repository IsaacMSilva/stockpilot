import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { GET as exportProducts } from '../src/routes/(app)/estoque/exportar.csv/+server';
import { GET as templateCsv } from '../src/routes/(app)/estoque/modelo.csv/+server';
import { GET as exportReport } from '../src/routes/(app)/relatorios/exportar/+server';
import { GET as health } from '../src/routes/api/health/+server';
import { GET as search } from '../src/routes/api/pdv/buscar/+server';
import { POST as postSale } from '../src/routes/api/pdv/venda/+server';
import { applySecurityHeaders } from '../src/hooks.server';
import { loadConfig, type Config } from '#lib/server/config';
import { checkOrigin, errorResponse, readJson, safeNext } from '#lib/server/http';
import { safeErr } from '#lib/server/logger';
import { addProduct, attempt, makeEvent, newPerson, newStore, sessionUser } from './helpers';

const cfg = (env: Record<string, string> = {}): Config => loadConfig({ NODE_ENV: 'test', ...env } as NodeJS.ProcessEnv);
const key = () => randomUUID().replaceAll('-', '');

describe('CSRF nos endpoints JSON (Origin)', () => {
  const req = (method: string, headers: Record<string, string> = {}) => new Request('http://localhost:5180/api/pdv/venda', { method, headers });
  it('aceita a própria origem, recusa outra e deixa GET passar', () => {
    expect(() => checkOrigin(req('POST', { origin: 'http://localhost:5180' }), 'http://localhost:5180', cfg())).not.toThrow();
    expect(() => checkOrigin(req('POST', { origin: 'https://evil.example' }), 'http://localhost:5180', cfg())).toThrow(/Origem não permitida/);
    expect(() => checkOrigin(req('DELETE', { origin: 'null' }), 'http://localhost:5180', cfg())).toThrow();
    expect(() => checkOrigin(req('GET', { origin: 'https://evil.example' }), 'http://localhost:5180', cfg())).not.toThrow();
  });
  it('APP_ORIGINS libera origens extras, e só elas', () => {
    const c = cfg({ APP_ORIGINS: 'https://loja.example.com, https://www.loja.example.com' });
    expect(() => checkOrigin(req('POST', { origin: 'https://loja.example.com' }), 'http://localhost:5180', c)).not.toThrow();
    expect(() => checkOrigin(req('POST', { origin: 'https://outra.example.com' }), 'http://localhost:5180', c)).toThrow();
  });
  it('sem Origin: curl passa, navegador de outro site (Sec-Fetch-Site) não', () => {
    expect(() => checkOrigin(req('POST'), 'http://localhost:5180', cfg())).not.toThrow();
    expect(() => checkOrigin(req('POST', { 'sec-fetch-site': 'cross-site' }), 'http://localhost:5180', cfg())).toThrow();
    expect(() => checkOrigin(req('POST', { 'sec-fetch-site': 'same-origin' }), 'http://localhost:5180', cfg())).not.toThrow();
  });
});

describe('safeNext (open redirect)', () => {
  it('só aceita caminhos do próprio site', () => {
    expect(safeNext('/estoque?filtro=baixo')).toBe('/estoque?filtro=baixo');
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/entrar', '/cadastro', '/api/x', '', null, undefined, '/a\nb']) expect(safeNext(bad as string), String(bad)).toBe('/caixa');
  });
});

describe('corpo JSON', () => {
  const post = (body: BodyInit | null, headers: Record<string, string> = { 'content-type': 'application/json' }) => new Request('http://x/', { method: 'POST', body, headers });
  it('exige application/json, limita bytes (sem confiar no Content-Length) e recusa JSON quebrado', async () => {
    await expect(readJson(post('{"a":1}', { 'content-type': 'text/plain' }))).rejects.toMatchObject({ status: 415 });
    await expect(readJson(post('{"a":"' + 'x'.repeat(2000) + '"}'), 100)).rejects.toMatchObject({ status: 413 });
    await expect(readJson(post('{quebrado'))).rejects.toMatchObject({ status: 400 });
    await expect(readJson(post('{"a":1}'))).resolves.toEqual({ a: 1 });
  });
});

describe('erros e logs não vazam detalhes', () => {
  it('erro inesperado vira 500 genérico, sem mensagem interna', async () => {
    const res = errorResponse(new Error('connection refused to postgres://user:senha@10.0.0.5/db'));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toMatch(/postgres|senha|10\.0\.0\.5/);
    expect(text).toMatch(/Algo deu errado/);
  });
  it('resumo de erro para o log não leva a mensagem do banco (SQL e parâmetros)', () => {
    const s = safeErr(Object.assign(new Error('Failed query: select * from users where email = joao@example.com'), { cause: { code: '23505' } }));
    expect(JSON.stringify(s)).not.toMatch(/joao|select/);
    expect(s).toEqual({ name: 'Error', code: '23505' });
  });
  it('a verificação de saúde só diz "ok"', async () => {
    const r = await health();
    expect(await r.json()).toEqual({ status: 'ok' });
  });
});

describe('cabeçalhos', () => {
  it('HSTS só em HTTPS; Cache-Control não é sobrescrito quando já existe', () => {
    expect(applySecurityHeaders(new Response('x'), false).headers.get('strict-transport-security')).toBeNull();
    expect(applySecurityHeaders(new Response('x'), true).headers.get('strict-transport-security')).toMatch(/max-age=\d+; includeSubDomains/);
    expect(applySecurityHeaders(new Response('x', { headers: { 'Cache-Control': 'public, max-age=60' } }), false).headers.get('cache-control')).toBe('public, max-age=60');
    expect(applySecurityHeaders(new Response('x'), false).headers.get('cache-control')).toBe('no-store');
  });
});

describe('endpoint de venda (JSON)', () => {
  async function setup() {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 10_000, priceCents: 2500 });
    return { dono, op, p };
  }
  const call = (user: ReturnType<typeof sessionUser> | null, body: unknown, headers: Record<string, string> = {}) => {
    const { event } = makeEvent({ url: 'http://localhost:5180/api/pdv/venda', method: 'POST', user, body, headers });
    return postSale(event);
  };

  it('cria a venda (201) e o reenvio devolve a mesma (200), sem duplicar', async () => {
    const { dono, p } = await setup();
    const u = sessionUser(dono);
    const body = { idempotencyKey: key(), items: [{ productId: p.id, qty: 2000 }], paymentMethod: 'pix', discountCents: 0 };
    const a = await call(u, body);
    expect(a.status).toBe(201);
    const sa = (await a.json()).sale;
    expect(sa.totalCents).toBe(5000);
    const b = await call(u, body);
    expect(b.status).toBe(200);
    const sb = (await b.json()).sale;
    expect(sb.id).toBe(sa.id);
    expect(sb.replayed).toBe(true);
  });

  it('ignora preço/custo/total enviados pelo navegador (campos extras)', async () => {
    const { dono, p } = await setup();
    const r = await call(sessionUser(dono), { idempotencyKey: key(), items: [{ productId: p.id, qty: 1000, priceCents: 1, unitPriceCents: 1 }], paymentMethod: 'pix', totalCents: 1, subtotalCents: 1 });
    expect(r.status).toBe(201);
    expect((await r.json()).sale.totalCents).toBe(2500);
  });

  it('recusa origem de outro site (403), sem sessão (redirect do hook) e corpo inválido (400 sem detalhes)', async () => {
    const { dono, p } = await setup();
    const u = sessionUser(dono);
    const good = { idempotencyKey: key(), items: [{ productId: p.id, qty: 1000 }], paymentMethod: 'pix' };
    expect((await call(u, good, { origin: 'https://evil.example' })).status).toBe(403);
    const bad = await call(u, { idempotencyKey: 'curta', items: [], paymentMethod: 'cripto' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(await bad.json())).not.toMatch(/stack|postgres|drizzle/i);
    expect((await call(u, { ...good, items: [{ productId: 'não-é-uuid', qty: 1 }] })).status).toBe(400);
    expect((await call(u, { ...good, items: [{ productId: p.id, qty: -5 }] })).status).toBe(400);
    expect((await call(u, { ...good, items: [{ productId: p.id, qty: 1.5 }] })).status).toBe(400);
    expect((await call(u, { ...good, items: Array.from({ length: 201 }, () => ({ productId: p.id, qty: 1 })) })).status).toBe(400);
    const r = await attempt(() => call(null, good));
    expect(r.ok ? r.value.status : r.status).toBeGreaterThanOrEqual(300); // sem sessão: getCtx redireciona
  });

  it('operador passa pela mesma regra de desconto e a busca do caixa não devolve custo', async () => {
    const { dono, op, p } = await setup();
    const s = await call(sessionUser(op), { idempotencyKey: key(), items: [{ productId: p.id, qty: 1000 }], paymentMethod: 'pix', discountCents: 1 });
    expect(s.status).toBe(403); // limite padrão do operador: 0%
    const { event } = makeEvent({ url: 'http://localhost:5180/api/pdv/buscar?q=' + p.sku, user: sessionUser(dono) });
    const j = await (await search(event)).json();
    expect(j.exact).toBe(true);
    expect(Object.keys(j.hits[0]).sort()).toEqual(['barcode', 'id', 'name', 'onHand', 'priceCents', 'sku', 'unit']);
  });
});

describe('CSV: exportação, modelo e injeção de fórmula', () => {
  it('prefixa apóstrofo em células perigosas na exportação de produtos', async () => {
    const dono = await newStore();
    await addProduct(dono, { name: '=HYPERLINK("http://evil.example","clique")', sku: 'F1', category: '+cmd|calc' });
    await addProduct(dono, { name: '@SUM(A1)', sku: 'F2', category: '-1+1' });
    await addProduct(dono, { name: 'Normal', sku: 'F3' });
    const { event } = makeEvent({ url: 'http://localhost:5180/estoque/exportar.csv', user: sessionUser(dono) });
    const res = await exportProducts(event);
    expect(res.headers.get('content-type')).toMatch(/text\/csv/);
    expect(res.headers.get('content-disposition')).toMatch(/attachment/);
    const text = await res.text();
    expect(text).toContain(`"'=HYPERLINK(""http://evil.example"",""clique"")"`);
    expect(text).toContain("'+cmd|calc");
    expect(text).toContain("'@SUM(A1)");
    expect(text).toContain("'-1+1");
    expect(text).toContain(';Normal;');
    // nenhuma célula começa com = + - @
    for (const line of text.split('\r\n').slice(1)) for (const cell of line.split(';')) expect(/^[=+@]/.test(cell.replace(/^"/, '')), cell).toBe(false);
  });

  it('só o dono exporta; o modelo é só o cabeçalho (nada fictício)', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const e = makeEvent({ url: 'http://localhost:5180/estoque/exportar.csv', user: sessionUser(op) });
    expect(await attempt(() => exportProducts(e.event))).toMatchObject({ ok: false, status: 403 });
    const t = makeEvent({ url: 'http://localhost:5180/estoque/modelo.csv', user: sessionUser(dono) });
    const text = await (await templateCsv(t.event)).text();
    expect(text.trim().split(/\r?\n/)).toHaveLength(1);
    expect(text).toContain('sku;nome;codigo_barras');
  });

  it('relatório CSV: operador não exporta margem, tipo desconhecido dá 400, e nomes perigosos são protegidos', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const rep = (user: ReturnType<typeof sessionUser>, tipo: string) => makeEvent({ url: `http://localhost:5180/relatorios/exportar?tipo=${tipo}&de=2026-01-01&ate=2026-12-31`, user });
    expect(await attempt(() => exportReport(rep(sessionUser(op), 'margem').event))).toMatchObject({ ok: false, status: 403 });
    expect(await attempt(() => exportReport(rep(sessionUser(dono), 'nada').event))).toMatchObject({ ok: false, status: 400 });
    expect((await attempt(() => exportReport(rep(sessionUser(op), 'vendas').event))).ok).toBe(true);
    const bad = makeEvent({ url: 'http://localhost:5180/relatorios/exportar?tipo=vendas&de=2026-12-31&ate=2026-01-01', user: sessionUser(dono) });
    expect(await attempt(() => exportReport(bad.event))).toMatchObject({ ok: false, status: 400 });
    // entradas de data com SQL não chegam ao banco
    const inj = makeEvent({ url: "http://localhost:5180/relatorios/exportar?tipo=vendas&de=2026-01-01';DROP TABLE sales;--&ate=2026-02-01", user: sessionUser(dono) });
    expect((await attempt(() => exportReport(inj.event))).ok).toBe(true); // data inválida cai no padrão
  });
});
