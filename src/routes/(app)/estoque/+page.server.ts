import { getCtx, getOwnerCtx, fields, runAction } from '#lib/server/event';
import { listCategories, listProducts, setMinQty, type StockFilter } from '#lib/server/products';

const FILTERS: StockFilter[] = ['todos', 'baixo', 'zerados', 'arquivados'];

export const load = async (event) => {
  const ctx = await getCtx(event);
  const p = event.url.searchParams;
  const f = p.get('filtro') as StockFilter;
  const filter = FILTERS.includes(f) ? f : 'todos';
  const q = (p.get('q') ?? '').slice(0, 80);
  const category = (p.get('categoria') ?? '').slice(0, 60);
  const page = Math.max(1, Number(p.get('pagina')) || 1);
  const [list, categories] = await Promise.all([listProducts(ctx, { q, filter, category: category || undefined, page }), listCategories(ctx)]);
  return { ...list, categories, filters: { q, filter, category }, isOwner: ctx.role === 'dono' };
};

export const actions = {
  /** Edição do estoque mínimo direto na tabela (só dono). */
  minimo: async (event) => {
    const f = fields(await event.request.formData());
    return runAction(event, async () => {
      const ctx = await getOwnerCtx(event);
      await setMinQty(ctx, f.id ?? '', f.min ?? '');
      return { savedId: f.id };
    });
  },
};
