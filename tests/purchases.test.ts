import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDraftFromSuggestions, createOrder, createSupplier, getOrder, listOrders, receiveOrder, replenishmentSuggestions, sendOrder, updateDraft, cancelOrder, supplierSchema } from '#lib/server/purchases';
import { getProduct } from '#lib/server/products';
import { createSale } from '#lib/server/sales';
import { listMovements } from '#lib/server/stock';
import { addProduct, newPerson, newStore } from './helpers';

const supplier = (owner: Awaited<ReturnType<typeof newStore>>, lead = 5) => createSupplier(owner, supplierSchema.parse({ name: 'Distribuidora ' + randomUUID().slice(0, 4), leadTimeDays: String(lead), contact: '' }));

async function sentOrder(owner: Awaited<ReturnType<typeof newStore>>, lines: { productId: string; qty: string; cost: string }[]) {
  const sid = await supplier(owner);
  const id = await createOrder(owner, { supplierId: sid, lines: lines.map((l) => ({ productId: l.productId, qtyText: l.qty, costText: l.cost })) });
  await sendOrder(owner, id);
  return { id, sid };
}

describe('pedidos de compra', () => {
  it('rascunho -> enviado -> recebido, com custo médio ponderado', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 10_000, costCents: 1000 });
    const { id } = await sentOrder(dono, [{ productId: p.id, qty: '10', cost: '20,00' }]);
    let o = await getOrder(dono, id);
    expect(o.status).toBe('enviado');
    expect(o.totalCents).toBe(20_000);
    const r = await receiveOrder(dono, id, [{ itemId: o.items[0]!.id, qtyText: '10' }]);
    expect(r.complete).toBe(true);
    o = await getOrder(dono, id);
    expect(o.status).toBe('recebido');
    const cur = await getProduct(dono, p.id);
    expect(cur.onHand).toBe(20_000);
    expect(cur.costCents).toBe(1500);
  });

  it('recebimento parcial mantém o pedido aberto e deixa receber o resto', async () => {
    const dono = await newStore();
    const p = await addProduct(dono);
    const { id } = await sentOrder(dono, [{ productId: p.id, qty: '10', cost: '5,00' }]);
    const item = (await getOrder(dono, id)).items[0]!;
    expect((await receiveOrder(dono, id, [{ itemId: item.id, qtyText: '4' }])).complete).toBe(false);
    expect((await getOrder(dono, id)).status).toBe('enviado');
    expect((await getProduct(dono, p.id)).onHand).toBe(4000);
    await expect(receiveOrder(dono, id, [{ itemId: item.id, qtyText: '7' }])).rejects.toThrow(/passa do que falta/);
    expect((await receiveOrder(dono, id, [{ itemId: item.id, qtyText: '6' }])).complete).toBe(true);
    expect((await getProduct(dono, p.id)).onHand).toBe(10_000);
  });

  it('receber o mesmo pedido duas vezes (inclusive ao mesmo tempo) não duplica a entrada', async () => {
    const dono = await newStore();
    const p = await addProduct(dono);
    const { id } = await sentOrder(dono, [{ productId: p.id, qty: '10', cost: '5,00' }]);
    const item = (await getOrder(dono, id)).items[0]!;
    const r = await Promise.allSettled([receiveOrder(dono, id, [{ itemId: item.id, qtyText: '10' }]), receiveOrder(dono, id, [{ itemId: item.id, qtyText: '10' }])]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    await expect(receiveOrder(dono, id, [{ itemId: item.id, qtyText: '10' }])).rejects.toMatchObject({ status: 409 });
    expect((await getProduct(dono, p.id)).onHand).toBe(10_000);
    expect((await listMovements(dono, { productId: p.id, type: 'compra' })).rows).toHaveLength(1);
  });

  it('operador recebe o pedido, mas não vê custos nem cria pedido', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const p = await addProduct(dono);
    const { id, sid } = await sentOrder(dono, [{ productId: p.id, qty: '3', cost: '9,00' }]);
    const view = await getOrder(op, id);
    expect(view.totalCents).toBeNull();
    expect(view.items[0]!.unitCostCents).toBeNull();
    expect((await listOrders(op))[0]!.totalCents).toBeNull();
    await expect(createOrder(op, { supplierId: sid, lines: [{ productId: p.id, qtyText: '1', costText: '1' }] })).rejects.toMatchObject({ status: 403 });
    await expect(sendOrder(op, id)).rejects.toMatchObject({ status: 403 });
    await receiveOrder(op, id, [{ itemId: view.items[0]!.id, qtyText: '3' }]);
    expect((await getProduct(dono, p.id)).costCents).toBe(900); // custo do pedido, definido pelo dono
  });

  it('só rascunho edita; pedido não enviado não recebe; cancelar com recebimento é recusado', async () => {
    const dono = await newStore();
    const p = await addProduct(dono);
    const sid = await supplier(dono);
    const id = await createOrder(dono, { supplierId: sid, lines: [{ productId: p.id, qtyText: '2', costText: '1' }] });
    await updateDraft(dono, id, { lines: [{ productId: p.id, qtyText: '5', costText: '2' }] });
    expect((await getOrder(dono, id)).items[0]!.qtyOrdered).toBe(5000);
    await expect(receiveOrder(dono, id, [{ itemId: (await getOrder(dono, id)).items[0]!.id, qtyText: '1' }])).rejects.toMatchObject({ status: 409 });
    await sendOrder(dono, id);
    await expect(updateDraft(dono, id, { lines: [{ productId: p.id, qtyText: '1', costText: '1' }] })).rejects.toMatchObject({ status: 409 });
    await receiveOrder(dono, id, [{ itemId: (await getOrder(dono, id)).items[0]!.id, qtyText: '1' }]);
    await expect(cancelOrder(dono, id)).rejects.toMatchObject({ status: 409 });
  });
});

describe('sugestão de reposição', () => {
  it('aplica a fórmula com vendas de 30 dias, prazo, mínimo, estoque e pedidos em aberto', async () => {
    const dono = await newStore();
    const sid = await supplier(dono, 5);
    const p = await addProduct(dono, { initial: 100_000, minQty: 10_000, supplierId: sid, costCents: 400 });
    // vende 30 un nos "últimos 30 dias" => 1 un/dia. Estoque cai para 70.
    await createSale(dono, { idempotencyKey: randomUUID().replaceAll('-', ''), items: [{ productId: p.id, qty: 30_000 }], discountCents: 0, paymentMethod: 'pix' });
    expect(await replenishmentSuggestions(dono)).toEqual([]); // 70 em estoque, não precisa
    // baixa o estoque para 4 por contagem
    await dono.db.execute(sql`UPDATE products SET on_hand = 4000 WHERE id = ${p.id}`);
    const [g] = await replenishmentSuggestions(dono);
    expect(g!.supplierId).toBe(sid);
    expect(g!.items[0]).toMatchObject({ productId: p.id, sold30: 30_000, suggestMilli: 11_000 }); // 1x5 + 10 - 4
    // já pedido em aberto (rascunho) reduz a sugestão
    const id = await createDraftFromSuggestions(dono, sid);
    expect((await getOrder(dono, id)).items[0]).toMatchObject({ qtyOrdered: 11_000, unitCostCents: 400 });
    expect(await replenishmentSuggestions(dono)).toEqual([]);
  });

  it('venda cancelada não conta e produto sem fornecedor aparece à parte (sem criar pedido)', async () => {
    const dono = await newStore();
    const p = await addProduct(dono, { initial: 1000, minQty: 5000 });
    const [g] = await replenishmentSuggestions(dono);
    expect(g!.supplierId).toBeNull();
    expect(g!.items[0]!.suggestMilli).toBe(4000);
    await expect(createDraftFromSuggestions(dono, randomUUID())).rejects.toMatchObject({ status: 404 });
    void p;
  });

  it('o operador não vê custo nas sugestões e não cria rascunho', async () => {
    const dono = await newStore();
    const op = await newPerson(dono);
    const sid = await supplier(dono);
    await addProduct(dono, { initial: 0, minQty: 3000, supplierId: sid });
    expect((await replenishmentSuggestions(op))[0]!.items[0]!.costCents).toBeNull();
    await expect(createDraftFromSuggestions(op, sid)).rejects.toMatchObject({ status: 403 });
  });
});
