export type AbcClass = 'A' | 'B' | 'C';

/**
 * Curva ABC por faturamento: ordena do maior para o menor e vai acumulando a participação.
 * A = acumulado até 80%, B = até 95%, C = o resto. O primeiro item é sempre A.
 */
export function abcClassify<T extends { revenue: number }>(items: T[]): (T & { share: number; cumulative: number; klass: AbcClass })[] {
  const sorted = [...items].sort((a, b) => b.revenue - a.revenue);
  const total = sorted.reduce((s, i) => s + i.revenue, 0);
  let acc = 0;
  return sorted.map((it, idx) => {
    acc += it.revenue;
    const cumulative = total > 0 ? (acc / total) * 100 : 0;
    const share = total > 0 ? (it.revenue / total) * 100 : 0;
    const klass: AbcClass = idx === 0 || cumulative <= 80 + 1e-9 ? 'A' : cumulative <= 95 + 1e-9 ? 'B' : 'C';
    return { ...it, share, cumulative, klass };
  });
}
