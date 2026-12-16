import { fields, getCtx, runAction } from '#lib/server/event';
import { searchProducts } from '#lib/server/products';
import { countStock, registerEntry } from '#lib/server/stock';

export const load = async (event) => {
  const ctx = await getCtx(event);
  const q = (event.url.searchParams.get('q') ?? '').slice(0, 80);
  const modo = event.url.searchParams.get('modo') === 'entrada' ? 'entrada' : 'contagem';
  return { q, modo, hits: q ? await searchProducts(ctx, q, 12, false) : [], isOwner: ctx.role === 'dono' };
};

export const actions = {
  contagem: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const r = await countStock(await getCtx(event), { productId: f.id ?? '', countedText: f.counted ?? '', reason: f.reason });
      return { ok: r.changed ? `Contagem registrada (${r.diff > 0 ? '+' : ''}${r.diff / 1000} em relação ao saldo anterior).` : 'A contagem confere com o saldo.', id: f.id };
    }, { id: f.id });
  },
  entrada: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      await registerEntry(await getCtx(event), { productId: f.id ?? '', qtyText: f.qty ?? '', unitCostText: f.cost, reason: f.reason });
      return { ok: 'Entrada registrada.', id: f.id };
    }, { id: f.id });
  },
};
