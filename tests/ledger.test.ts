import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getProduct } from '#lib/server/products';
import { stockMovements } from '#lib/server/schema';
import { countStock, listMovements, registerEntry, registerLoss } from '#lib/server/stock';
import { cancelSale, createSale, type SaleInput } from '#lib/server/sales';
import { addProduct, newPerson, newStore } from './helpers';

const key = () => randomUUID().replaceAll('-', '');
const sale = (items: { productId: string; qty: number }[], over: Partial<SaleInput> = {}): SaleInput => ({ idempotencyKey: key(), items, discountCents: 0, paymentMethod: 'pix', ...over });

describe('livro-razão do estoque', () => {
  it('o saldo é a soma dos lançamentos e cada lançamento guarda o saldo depois dele', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 10_000 });
    await registerEntry(dono, { productId: p.id, qtyText: '5' });
    await createSale(dono, sale([{ productId: p.id, qty: 3000 }]));
    await registerLoss(dono, { productId: p.id, qtyText: '2', reason: 'quebra' });
    const cur = await getProduct(dono, p.id);
    expect(cur.onHand).toBe(10_000 + 5_000 - 3_000 - 2_000);
    const { rows } = await listMovements(dono, { productId: p.id });
    expect(rows.reduce((a, r) => a + r.qty, 0)).toBe(cur.onHand);
    expect(rows[0]!.balanceAfter).toBe(cur.onHand);
    expect(rows.map((r) => r.type).sort()).toEqual(['ajuste', 'compra', 'perda', 'venda']);
  });

  it('o banco recusa alterar ou apagar lançamentos (só inserção)', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 1000 });
    await expect(dono.db.execute(sql`UPDATE stock_movements SET qty = 5 WHERE product_id = ${p.id}`)).rejects.toThrow();
    await expect(dono.db.execute(sql`DELETE FROM stock_movements WHERE product_id = ${p.id}`)).rejects.toThrow();
    const rows = await dono.db.select().from(stockMovements).where(sql`product_id = ${p.id}`);
    expect(rows).toHaveLength(1);
  });

  it('o saldo nunca fica negativo (restrição no banco)', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 1000 });
    await expect(dono.db.execute(sql`UPDATE products SET on_hand = -1 WHERE id = ${p.id}`)).rejects.toThrow();
  });

  it('contagem gera um ajuste com a diferença e o motivo', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 10_000 });
    const r = await countStock(op, { productId: p.id, countedText: '7', reason: 'Prateleira conferida' });
    expect(r).toMatchObject({ changed: true, diff: -3000, onHand: 7000 });
    const { rows } = await listMovements(dono, { productId: p.id, type: 'ajuste' });
    expect(rows[0]).toMatchObject({ qty: -3000, reason: 'Prateleira conferida', balanceAfter: 7000, userName: op.userName });
    // contar o mesmo valor de novo não gera lançamento
    expect((await countStock(op, { productId: p.id, countedText: '7' })).changed).toBe(false);
    expect((await listMovements(dono, { productId: p.id, type: 'ajuste' })).rows).toHaveLength(2); // inicial + contagem
  });

  it('contagem em kg aceita 3 casas e un recusa fração', async () => {
    const dono = await newStore();
    const kg = await addProduct(dono, { unit: 'kg', initial: 1500 });
    expect((await countStock(dono, { productId: kg.id, countedText: '1,25' })).diff).toBe(-250);
    const un = await addProduct(dono);
    await expect(countStock(dono, { productId: un.id, countedText: '1,5' })).rejects.toThrow(/inteiro/);
  });

  it('perda é só do dono e exige motivo', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 5000 });
    await expect(registerLoss(op, { productId: p.id, qtyText: '1', reason: 'x' })).rejects.toMatchObject({ status: 403 });
    await expect(registerLoss(dono, { productId: p.id, qtyText: '1', reason: '  ' })).rejects.toMatchObject({ status: 400 });
  });

  it('o histórico filtra por tipo, pessoa e período e esconde custo do operador', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 5000, costCents: 777 });
    await registerEntry(op, { productId: p.id, qtyText: '2' });
    const feitoPeloOp = await listMovements(op, { userId: op.userId });
    expect(feitoPeloOp.rows).toHaveLength(1);
    expect(feitoPeloOp.rows[0]!.unitCostCents).toBeNull();
    expect((await listMovements(dono, { userId: op.userId })).rows[0]!.unitCostCents).toBe(777);
    const hoje = new Date().toISOString().slice(0, 10);
    expect((await listMovements(dono, { from: '2000-01-01', to: '2000-01-02' })).rows).toHaveLength(0);
    expect((await listMovements(dono, { from: '2000-01-01', to: '2999-01-01' })).rows.length).toBeGreaterThan(0);
    void hoje;
  });
});

describe('custo médio ponderado', () => {
  it('entrada do dono com custo recalcula a média; entrada do operador não mexe no custo', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 10_000, costCents: 1000 }); // 10 un a R$10,00
    await registerEntry(dono, { productId: p.id, qtyText: '10', unitCostText: '20,00' });
    expect((await getProduct(dono, p.id)).costCents).toBe(1500); // (10x10 + 10x20)/20
    await registerEntry(op, { productId: p.id, qtyText: '5' });
    expect((await getProduct(dono, p.id)).costCents).toBe(1500);
    await expect(registerEntry(op, { productId: p.id, qtyText: '1', unitCostText: '1,00' })).rejects.toMatchObject({ status: 403 });
  });

  it('arredonda ao centavo e funciona com estoque zerado', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { costCents: 999 });
    await registerEntry(dono, { productId: p.id, qtyText: '3', unitCostText: '1,00' });
    expect((await getProduct(dono, p.id)).costCents).toBe(100); // estoque 0 -> custo do lote
    await registerEntry(dono, { productId: p.id, qtyText: '2', unitCostText: '1,01' });
    expect((await getProduct(dono, p.id)).costCents).toBe(100); // (3x100 + 2x101)/5 = 100,4
  });
});

describe('venda: saída atômica, idempotência e cancelamento', () => {
  it('duas vendas ao mesmo tempo do último item: só uma passa', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 1000 });
    const results = await Promise.allSettled([createSale(dono, sale([{ productId: p.id, qty: 1000 }])), createSale(dono, sale([{ productId: p.id, qty: 1000 }]))]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const falha = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(falha.reason.message).toMatch(/Estoque insuficiente/);
    expect((await getProduct(dono, p.id)).onHand).toBe(0);
  });

  it('20 vendas simultâneas de 1 un com 7 em estoque: exatamente 7 passam e o saldo termina em 0', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 7000 });
    const r = await Promise.allSettled(Array.from({ length: 20 }, () => createSale(dono, sale([{ productId: p.id, qty: 1000 }]))));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(7);
    expect((await getProduct(dono, p.id)).onHand).toBe(0);
  });

  it('a venda inteira falha se um item faltar, e diz qual (nada é baixado)', async () => {
    const dono = await newStore();
    const a = await addProduct(dono, { name: 'Arroz', initial: 5000 });
    const b = await addProduct(dono, { name: 'Feijão', initial: 1000 });
    await expect(createSale(dono, sale([{ productId: a.id, qty: 2000 }, { productId: b.id, qty: 3000 }]))).rejects.toThrow(/Feijão.*disponível 1/);
    expect((await getProduct(dono, a.id)).onHand).toBe(5000);
    expect((await getProduct(dono, b.id)).onHand).toBe(1000);
  });

  it('o preço e o custo vêm do servidor e o total é calculado em centavos', async () => {
    const dono = await newStore();
    const kg = await addProduct(dono, { unit: 'kg', priceCents: 1999, costCents: 1000, initial: 10_000 });
    const un = await addProduct(dono, { priceCents: 333, initial: 10_000 });
    const s = await createSale(dono, sale([{ productId: kg.id, qty: 500 }, { productId: un.id, qty: 3000 }], { discountCents: 100, paymentMethod: 'dinheiro', cashReceivedCents: 2000 }));
    expect(s.items.find((i) => i.productId === kg.id)!.lineTotalCents).toBe(1000); // 19,99 x 0,5 = 9,995 -> 10,00
    expect(s.subtotalCents).toBe(1000 + 999);
    expect(s.totalCents).toBe(1999 - 100);
    expect(s.changeCents).toBe(2000 - 1899);
    expect(s.number).toBe(1);
    const second = await createSale(dono, sale([{ productId: un.id, qty: 1000 }]));
    expect(second.number).toBe(2);
  });

  it('dinheiro menor que o total é recusado e não baixa estoque', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { priceCents: 1000, initial: 5000 });
    await expect(createSale(dono, sale([{ productId: p.id, qty: 1000 }], { paymentMethod: 'dinheiro', cashReceivedCents: 500 }))).rejects.toThrow(/menor/);
    expect((await getProduct(dono, p.id)).onHand).toBe(5000);
  });

  it('repetir o envio com a mesma chave devolve a mesma venda e não duplica nada', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 10_000 });
    const input = sale([{ productId: p.id, qty: 2000 }]);
    const [a, b] = await Promise.all([createSale(dono, input), createSale(dono, input)]);
    const c = await createSale(dono, input);
    expect(new Set([a.id, b.id, c.id]).size).toBe(1);
    expect([a.replayed, b.replayed].filter(Boolean)).toHaveLength(1);
    expect(c.replayed).toBe(true);
    expect((await getProduct(dono, p.id)).onHand).toBe(8000);
    expect((await listMovements(dono, { productId: p.id, type: 'venda' })).rows).toHaveLength(1);
  });

  it('desconto de operador respeita o máximo configurado; dono não tem limite', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { priceCents: 10_000, initial: 10_000 });
    await dono.db.execute(sql`UPDATE stores SET max_operator_discount_bp = 500 WHERE id = ${dono.storeId}`);
    await expect(createSale(op, sale([{ productId: p.id, qty: 1000 }], { discountCents: 501 }))).rejects.toMatchObject({ status: 403, code: 'discount_limit' });
    expect((await createSale(op, sale([{ productId: p.id, qty: 1000 }], { discountCents: 500 }))).totalCents).toBe(9500);
    expect((await createSale(dono, sale([{ productId: p.id, qty: 1000 }], { discountCents: 9000 }))).totalCents).toBe(1000);
    await expect(createSale(dono, sale([{ productId: p.id, qty: 1000 }], { discountCents: 10_001 }))).rejects.toThrow(/desconto/i);
  });

  it('produto arquivado não vende; un recusa quantidade fracionada', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 5000 });
    await expect(createSale(dono, sale([{ productId: p.id, qty: 1500 }]))).rejects.toThrow(/inteiros/);
    await dono.db.execute(sql`UPDATE products SET archived_at = now() WHERE id = ${p.id}`);
    await expect(createSale(dono, sale([{ productId: p.id, qty: 1000 }]))).rejects.toThrow(/arquivado/);
    expect((await getProduct(dono, p.id)).onHand).toBe(5000);
  });

  it('cancelar devolve o estoque uma única vez e só o dono cancela', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono, { initial: 5000 });
    const s = await createSale(op, sale([{ productId: p.id, qty: 2000 }]));
    expect((await getProduct(dono, p.id)).onHand).toBe(3000);
    await expect(cancelSale(op, s.id, 'erro')).rejects.toMatchObject({ status: 403 });
    await Promise.all([cancelSale(dono, s.id, 'Cliente desistiu'), cancelSale(dono, s.id, 'de novo')].map((x) => x.catch(() => undefined)));
    expect((await getProduct(dono, p.id)).onHand).toBe(5000);
    await expect(cancelSale(dono, s.id, 'terceira')).rejects.toMatchObject({ status: 409 });
    expect((await listMovements(dono, { productId: p.id, type: 'cancelamento' })).rows).toHaveLength(1);
  });
});
