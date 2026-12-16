import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createInvite, listPeople, removeOperator, revokeInvite, updateSettings, settingsSchema } from '#lib/server/people';
import { commitImport, createProduct, getProduct, listProducts, previewImport, searchProducts, setArchived, setMinQty, updateProduct, validateProductFields } from '#lib/server/products';
import { cancelOrder, createOrder, createSupplier, getOrder, receiveOrder, sendOrder, supplierSchema, updateSupplier } from '#lib/server/purchases';
import { abcCurve, belowMinimum, marginByProduct, salesByDay, resolvePeriod, stockValue, topProducts } from '#lib/server/reports';
import { cancelSale, createSale, getSale, listSales } from '#lib/server/sales';
import { countStock, listMovements, registerEntry } from '#lib/server/stock';
import { addProduct, newPerson, newStore } from './helpers';

const key = () => randomUUID().replaceAll('-', '');

describe('isolamento entre lojas (recurso de outra loja = 404)', () => {
  it('não lê, edita, vende nem movimenta produto de outra loja', async () => {
    const a = await newStore();
    const b = await newStore();
    const pa = await addProduct(a, { initial: 5000, name: 'Segredo da loja A', barcode: '5901234123457' });
    await expect(getProduct(b, pa.id)).rejects.toMatchObject({ status: 404 });
    await expect(registerEntry(b, { productId: pa.id, qtyText: '1' })).rejects.toMatchObject({ status: 404 });
    await expect(countStock(b, { productId: pa.id, countedText: '0' })).rejects.toMatchObject({ status: 404 });
    await expect(createSale(b, { idempotencyKey: key(), items: [{ productId: pa.id, qty: 1000 }], discountCents: 0, paymentMethod: 'pix' })).rejects.toMatchObject({ status: 404 });
    await expect(setArchived(b, pa.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(setMinQty(b, pa.id, '1')).rejects.toMatchObject({ status: 404 });
    const v = validateProductFields({ sku: 'X', name: 'Yy', price: '1' });
    if (!v.ok) throw new Error('inesperado');
    await expect(updateProduct(b, pa.id, v.data)).rejects.toMatchObject({ status: 404 });
    expect((await getProduct(a, pa.id)).onHand).toBe(5000);
    expect((await listProducts(b)).rows).toHaveLength(0);
    expect(await searchProducts(b, 'Segredo')).toEqual([]);
    expect(await searchProducts(b, '5901234123457')).toEqual([]);
    expect((await listMovements(b, { productId: pa.id })).rows).toHaveLength(0);
  });

  it('o mesmo SKU e o mesmo código de barras podem existir em lojas diferentes', async () => {
    const a = await newStore();
    const b = await newStore();
    await addProduct(a, { sku: 'ARROZ-5', barcode: '5901234123457' });
    await expect(addProduct(b, { sku: 'ARROZ-5', barcode: '5901234123457' })).resolves.toBeTruthy();
    await expect(addProduct(a, { sku: 'arroz-5x', barcode: '5901234123457' })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/código de barras/) });
    await expect(addProduct(a, { sku: 'ARROZ-5' })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/SKU/) });
  });

  it('vendas, cancelamento, fornecedores e pedidos de outra loja dão 404', async () => {
    const a = await newStore();
    const b = await newStore();
    const p = await addProduct(a, { initial: 5000 });
    const s = await createSale(a, { idempotencyKey: key(), items: [{ productId: p.id, qty: 1000 }], discountCents: 0, paymentMethod: 'pix' });
    await expect(getSale(b, s.id)).rejects.toMatchObject({ status: 404 });
    await expect(cancelSale(b, s.id, 'tentativa')).rejects.toMatchObject({ status: 404 });
    expect((await listSales(b)).rows).toHaveLength(0);
    const sid = await createSupplier(a, supplierSchema.parse({ name: 'Forn A', leadTimeDays: '3', contact: '' }));
    const oid = await createOrder(a, { supplierId: sid, lines: [{ productId: p.id, qtyText: '1', costText: '1' }] });
    await expect(getOrder(b, oid)).rejects.toMatchObject({ status: 404 });
    await expect(sendOrder(b, oid)).rejects.toMatchObject({ status: 404 });
    await expect(cancelOrder(b, oid)).rejects.toMatchObject({ status: 404 });
    await expect(receiveOrder(b, oid, [{ itemId: randomUUID(), qtyText: '1' }])).rejects.toMatchObject({ status: 404 });
    await expect(updateSupplier(b, sid, supplierSchema.parse({ name: 'Hack', leadTimeDays: '1', contact: '' }))).rejects.toMatchObject({ status: 404 });
    await expect(createOrder(b, { supplierId: sid, lines: [{ productId: p.id, qtyText: '1', costText: '1' }] })).rejects.toMatchObject({ status: 404 });
    // a loja A continua intacta
    expect((await getOrder(a, oid)).status).toBe('rascunho');
    expect((await getSale(a, s.id)).status).toBe('concluida');
  });

  it('relatórios só somam a própria loja', async () => {
    const a = await newStore();
    const b = await newStore();
    const pa = await addProduct(a, { initial: 5000, priceCents: 1000 });
    await createSale(a, { idempotencyKey: key(), items: [{ productId: pa.id, qty: 2000 }], discountCents: 0, paymentMethod: 'pix' });
    const per = resolvePeriod();
    expect((await salesByDay(b, per)).reduce((x, d) => x + d.totalCents, 0)).toBe(0);
    expect(await topProducts(b, per)).toEqual([]);
    expect(await abcCurve(b, per)).toEqual([]);
    expect(await marginByProduct(b, per)).toEqual([]);
    expect((await stockValue(b)).totalCents).toBe(0);
    expect(await belowMinimum(b)).toEqual([]);
    expect((await salesByDay(a, per)).reduce((x, d) => x + d.totalCents, 0)).toBe(2000);
  });

  it('convite de uma loja não aparece nem se revoga em outra', async () => {
    const a = await newStore();
    const b = await newStore();
    const inv = await createInvite(a);
    await expect(revokeInvite(b, inv.id)).rejects.toMatchObject({ status: 404 });
    const op = await newPerson(a);
    await expect(removeOperator(b, op.userId)).rejects.toMatchObject({ status: 404 });
    expect((await listPeople(b)).map((x) => x.id)).not.toContain(op.userId);
  });
});

describe('papéis: o servidor recusa o que o operador não pode', () => {
  it('operador não cria, edita, arquiva nem importa produtos', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 1000 });
    const v = validateProductFields({ sku: 'NOVO', name: 'Novo', price: '1' });
    if (!v.ok) throw new Error('inesperado');
    await expect(createProduct(op, v.data)).rejects.toMatchObject({ status: 403 });
    await expect(updateProduct(op, p.id, v.data)).rejects.toMatchObject({ status: 403 });
    await expect(setArchived(op, p.id, true)).rejects.toMatchObject({ status: 403 });
    await expect(setMinQty(op, p.id, '5')).rejects.toMatchObject({ status: 403 });
    await expect(previewImport(op, 'sku;nome;preco\nA;B;1')).rejects.toMatchObject({ status: 403 });
    await expect(commitImport(op, 'sku;nome;preco\nA;B;1')).rejects.toMatchObject({ status: 403 });
  });

  it('operador não vê custo e não gerencia pessoas, configurações nem fornecedores', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { costCents: 1234, initial: 1000 });
    expect((await getProduct(op, p.id)).costCents).toBeNull();
    expect((await listProducts(op)).rows[0]!.costCents).toBeNull();
    expect((await getProduct(dono, p.id)).costCents).toBe(1234);
    await expect(createInvite(op)).rejects.toMatchObject({ status: 403 });
    await expect(listPeople(op)).rejects.toMatchObject({ status: 403 });
    await expect(removeOperator(op, dono.userId)).rejects.toMatchObject({ status: 403 });
    await expect(updateSettings(op, settingsSchema.parse({ storeName: 'Minha', maxDiscount: '50' }))).rejects.toMatchObject({ status: 403 });
    await expect(createSupplier(op, supplierSchema.parse({ name: 'Xx', leadTimeDays: '1', contact: '' }))).rejects.toMatchObject({ status: 403 });
    await expect(abcCurve(op, resolvePeriod())).rejects.toMatchObject({ status: 403 });
    await expect(marginByProduct(op, resolvePeriod())).rejects.toMatchObject({ status: 403 });
    await expect(stockValue(op)).rejects.toMatchObject({ status: 403 });
  });

  it('o dono pode se desativar? Não: não remove a si mesmo; e remover operador encerra as sessões', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    await expect(removeOperator(dono, dono.userId)).rejects.toMatchObject({ status: 400 });
    await removeOperator(dono, op.userId);
    const { findSessionUser, createSession } = await import('#lib/server/sessions');
    const s = await createSession(dono.db, op.userId, 1);
    expect(await findSessionUser(dono.db, s.token)).toBeUndefined(); // desativado não entra
  });
});

describe('importação CSV', () => {
  const HEAD = 'sku;nome;codigo_barras;categoria;unidade;preco;custo;estoque_minimo;estoque_inicial\n';
  it('prévia mostra erros por linha e confirmar com erro não grava nada', async () => {
    const dono = await newStore();
    const csv = HEAD + 'A1;Arroz;;Grãos;kg;7,50;5,00;2;10\nA2;;;;un;abc;;;\nA1;Duplicado;;;un;1;;;\nA3;Leite;1234567890123;;un;4,00;;;\n';
    const prev = await previewImport(dono, csv);
    expect(prev.created).toBe(1);
    expect(prev.errors).toBe(3);
    expect(prev.rows[1]!.errors.join(' ')).toMatch(/nome/i);
    expect(prev.rows[1]!.errors.join(' ')).toMatch(/preço/i);
    expect(prev.rows[2]!.errors.join(' ')).toMatch(/repetido/);
    expect(prev.rows[3]!.errors.join(' ')).toMatch(/EAN-13/);
    await expect(commitImport(dono, csv)).rejects.toThrow(/nada foi importado/);
    expect((await listProducts(dono)).total).toBe(0);
  });

  it('importa tudo em transação, com estoque inicial como ajuste, e reimportar atualiza por SKU', async () => {
    const dono = await newStore();
    const csv = HEAD + 'A1;Arroz;5901234123457;Grãos;kg;7,50;5,00;2;10,5\nA2;Leite;;Laticínios;un;4,00;2,50;12;48\n';
    expect(await commitImport(dono, csv)).toEqual({ created: 2, updated: 0 });
    const list = (await listProducts(dono)).rows;
    expect(list.map((p) => [p.sku, p.onHand, p.priceCents, p.unit, p.minQty])).toEqual([['A1', 10_500, 750, 'kg', 2000], ['A2', 48_000, 400, 'un', 12_000]]);
    const mv = (await listMovements(dono, { type: 'ajuste' })).rows;
    expect(mv).toHaveLength(2);
    expect(mv[0]!.reason).toMatch(/importação/);
    const again = HEAD + 'A1;Arroz Tipo 1;5901234123457;Grãos;kg;8,00;5,00;2;\n';
    expect(await commitImport(dono, again)).toEqual({ created: 0, updated: 1 });
    expect((await listProducts(dono, { q: 'Tipo 1' })).rows[0]!.priceCents).toBe(800);
    const bad = HEAD + 'A1;Arroz;;;kg;8;;;5\n';
    expect((await previewImport(dono, bad)).rows[0]!.errors.join(' ')).toMatch(/contagem de inventário/);
  });

  it('recusa cabeçalho sem colunas obrigatórias, arquivo vazio e limites', async () => {
    const dono = await newStore();
    await expect(previewImport(dono, 'nome;preco\nA;1')).rejects.toThrow(/"sku"/);
    await expect(previewImport(dono, '')).rejects.toThrow(/vazio/);
    await expect(previewImport(dono, 'sku;nome;preco\n')).rejects.toThrow(/só tem o cabeçalho/);
    await expect(previewImport(dono, 'sku;nome;preco\n' + 'x'.repeat(1_100_000))).rejects.toThrow(/1 MB/);
    const many = 'sku;nome;preco\n' + Array.from({ length: 5001 }, (_, i) => `S${i};P${i};1`).join('\n');
    await expect(previewImport(dono, many)).rejects.toThrow(/limite/);
  });

  it('aceita vírgula como separador, acentos no cabeçalho e valores com R$', async () => {
    const dono = await newStore();
    const csv = 'SKU,Nome,Preço,Código de barras\nB1,"Café, torrado",R$ 12.90,\n';
    const prev = await previewImport(dono, csv);
    expect(prev.errors).toBe(0);
    expect(prev.rows[0]!.data).toMatchObject({ name: 'Café, torrado', priceCents: 1290 });
  });
});

describe('busca de produtos', () => {
  it('acha sem acento, sem diferenciar maiúsculas, por SKU e por código de barras', async () => {
    const dono = await newStore();
    await addProduct(dono, { name: 'Água Mineral 1,5 L', sku: 'AGUA15', barcode: '5901234123457' });
    await addProduct(dono, { name: 'Feijão Carioca', sku: 'FEIJ1' });
    expect((await searchProducts(dono, 'agua mineral')).map((h) => h.sku)).toEqual(['AGUA15']);
    expect((await searchProducts(dono, 'FEIJAO')).map((h) => h.sku)).toEqual(['FEIJ1']);
    expect((await searchProducts(dono, 'feij1')).map((h) => h.sku)).toEqual(['FEIJ1']);
    expect((await searchProducts(dono, '5901234123457')).map((h) => h.sku)).toEqual(['AGUA15']);
    expect((await listProducts(dono, { q: 'água' })).rows.map((r) => r.sku)).toEqual(['AGUA15']);
    // % e _ não viram curinga
    expect(await searchProducts(dono, '%')).toEqual([]);
    expect(await searchProducts(dono, "'; DROP TABLE products; --")).toEqual([]);
    expect((await listProducts(dono)).total).toBe(2);
  });
});
