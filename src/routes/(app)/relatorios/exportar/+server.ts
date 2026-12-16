import { error } from '@sveltejs/kit';
import { getCtx } from '#lib/server/event';
import { AppError } from '#lib/server/errors';
import { abcCurve, belowMinimum, marginByProduct, resolvePeriod, salesByDay, stalledProducts, stockValue, topProducts } from '#lib/server/reports';
import { type Cell, Raw, toCsv } from '#lib/shared/csv';
import { formatMoneyPlain } from '#lib/shared/money';
import { qtyInputValue } from '#lib/shared/qty';

const m = (c: number) => new Raw(formatMoneyPlain(c));
const pct = (v: number | null) => (v === null ? '' : new Raw(v.toFixed(1).replace('.', ',')));

/** Exporta um relatório em CSV. Relatórios com custo/margem exigem dono (checado nos serviços). */
export const GET = async (event) => {
  const ctx = await getCtx(event);
  const tipo = event.url.searchParams.get('tipo') ?? '';
  let rows: Cell[][];
  try {
    const p = resolvePeriod(event.url.searchParams.get('de'), event.url.searchParams.get('ate'));
    switch (tipo) {
      case 'vendas':
        rows = [['dia', 'vendas', 'total_reais'], ...(await salesByDay(ctx, p)).map((d) => [d.day, d.count, m(d.totalCents)])];
        break;
      case 'mais-vendidos':
        rows = [['sku', 'produto', 'unidade', 'quantidade', 'faturamento_reais'], ...(await topProducts(ctx, p, 200)).map((t) => [t.sku, t.name, t.unit, new Raw(qtyInputValue(t.qty, t.unit)), m(t.revenueCents)])];
        break;
      case 'abc':
        rows = [['classe', 'sku', 'produto', 'faturamento_reais', 'participacao_pct', 'acumulado_pct'], ...(await abcCurve(ctx, p)).map((a) => [a.klass, a.sku, a.name, m(a.revenue), pct(a.share), pct(a.cumulative)])];
        break;
      case 'margem':
        rows = [['sku', 'produto', 'faturamento_reais', 'custo_reais', 'margem_reais', 'margem_pct'], ...(await marginByProduct(ctx, p)).map((r) => [r.sku, r.name, m(r.revenueCents), m(r.costCents), m(r.marginCents), pct(r.marginPct)])];
        break;
      case 'valor-estoque': {
        const v = await stockValue(ctx);
        rows = [['categoria', 'valor_a_custo_reais'], ...v.byCategory.map((c) => [c.category, m(c.totalCents)]), ['TOTAL', m(v.totalCents)]];
        break;
      }
      case 'abaixo-minimo':
        rows = [['sku', 'produto', 'unidade', 'saldo', 'minimo'], ...(await belowMinimum(ctx)).map((b) => [b.sku, b.name, b.unit, new Raw(qtyInputValue(b.onHand, b.unit)), new Raw(qtyInputValue(b.minQty, b.unit))])];
        break;
      case 'parados':
        rows = [['sku', 'produto', 'unidade', 'saldo', ...(ctx.role === 'dono' ? ['capital_parado_reais'] : [])], ...(await stalledProducts(ctx)).map((s) => [s.sku, s.name, s.unit, new Raw(qtyInputValue(s.onHand, s.unit)), ...(s.tiedCents === null ? [] : [m(s.tiedCents)])])];
        break;
      default:
        error(400, 'Relatório desconhecido.');
    }
  } catch (e) {
    if (e instanceof AppError) error(e.status, e.message);
    throw e;
  }
  return new Response(toCsv(rows), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="relatorio-${tipo}.csv"`, 'Cache-Control': 'no-store' },
  });
};
