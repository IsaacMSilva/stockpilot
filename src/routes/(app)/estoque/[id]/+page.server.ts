import { fail } from '@sveltejs/kit';
import { fields, getCtx, getOwnerCtx, runAction } from '#lib/server/event';
import { getProduct, setArchived, updateProduct, validateProductFields } from '#lib/server/products';
import { listSuppliers } from '#lib/server/purchases';
import { countStock, listMovements, registerEntry, registerLoss } from '#lib/server/stock';
import { formatMoneyPlain } from '#lib/shared/money';
import { qtyInputValue } from '#lib/shared/qty';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const product = await getProduct(ctx, event.params.id);
  const [moves, suppliers] = await Promise.all([listMovements(ctx, { productId: product.id }), ctx.role === 'dono' ? listSuppliers(ctx) : Promise.resolve([])]);
  return {
    product,
    movements: moves.rows.slice(0, 15),
    suppliers,
    isOwner: ctx.role === 'dono',
    created: event.url.searchParams.get('criado') === '1',
    values: {
      name: product.name,
      sku: product.sku,
      barcode: product.barcode ?? '',
      category: product.category ?? '',
      unit: product.unit,
      supplierId: product.supplierId ?? '',
      price: formatMoneyPlain(product.priceCents),
      cost: formatMoneyPlain(product.costCents ?? 0),
      min: qtyInputValue(product.minQty, product.unit),
    },
  };
};

export const actions = {
  salvar: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      const v = validateProductFields(f);
      if (!v.ok) return fail(400, { error: 'Corrija os campos indicados.', errors: v.errors, values: f, action: 'salvar' });
      await updateProduct(ctx, event.params.id, v.data);
      return { ok: 'Produto atualizado.', action: 'salvar' };
    }, { action: 'salvar', values: f });
  },
  arquivar: async (event) =>
    runAction(event, async () => {
      await setArchived(await getOwnerCtx(event), event.params.id, true);
      return { ok: 'Produto arquivado: sai do caixa, mas o histórico fica guardado.', action: 'arquivar' };
    }),
  desarquivar: async (event) =>
    runAction(event, async () => {
      await setArchived(await getOwnerCtx(event), event.params.id, false);
      return { ok: 'Produto reativado.', action: 'desarquivar' };
    }),
  entrada: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getCtx(event);
      const r = await registerEntry(ctx, { productId: event.params.id, qtyText: f.qty ?? '', unitCostText: f.cost, reason: f.reason });
      return { ok: 'Entrada registrada.', action: 'entrada', onHand: r.onHand };
    }, { action: 'entrada' });
  },
  contagem: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getCtx(event);
      const r = await countStock(ctx, { productId: event.params.id, countedText: f.counted ?? '', reason: f.reason });
      return { ok: r.changed ? 'Contagem registrada: o estoque foi ajustado.' : 'A contagem confere com o saldo: nada a ajustar.', action: 'contagem' };
    }, { action: 'contagem' });
  },
  perda: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      await registerLoss(ctx, { productId: event.params.id, qtyText: f.qty ?? '', reason: f.reason ?? '' });
      return { ok: 'Perda registrada.', action: 'perda' };
    }, { action: 'perda' });
  },
};
