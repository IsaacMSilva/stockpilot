/**
 * Dinheiro: sempre em centavos inteiros (number, nunca float).
 * Aqui ficam só leitura/escrita de texto; as contas usam inteiros (ou BigInt quando o produto pode passar de 2^53).
 */
export const MAX_PRICE_CENTS = 99_999_999; // R$ 999.999,99

const BR_THOUSANDS = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/;
const SIMPLE = /^\d+([.,]\d{1,2})?$/;

/** "12,50", "12.5", "1.234,56", "R$ 7" -> centavos. Devolve null se não for um valor monetário válido (sem negativos). */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/^R\$\s*/i, '');
  let normalized: string;
  if (BR_THOUSANDS.test(s)) normalized = s.replace(/\./g, '').replace(',', '.');
  else if (SIMPLE.test(s)) normalized = s.replace(',', '.');
  else return null;
  const [whole = '0', frac = ''] = normalized.split('.');
  if (whole.length > 10) return null;
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const plain = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 1234 -> "R$ 12,34" (só para exibir). */
export function formatMoney(cents: number): string {
  return brl.format(cents / 100);
}

/** 1234 -> "12,34" (para campos de formulário e CSV). */
export function formatMoneyPlain(cents: number): string {
  return plain.format(cents / 100);
}

/** Valor da linha: preço por unidade (centavos) x quantidade em milésimos, arredondado para o centavo mais próximo. */
export function lineTotal(unitPriceCents: number, qtyMilli: number): number {
  return Number((BigInt(unitPriceCents) * BigInt(qtyMilli) + 500n) / 1000n);
}

/**
 * Reparte um desconto (centavos) entre as linhas, proporcional ao valor de cada uma.
 * Usa o maior resto: a soma das partes é sempre exatamente o desconto.
 */
export function allocateDiscount(lines: number[], discount: number): number[] {
  const total = lines.reduce((a, b) => a + b, 0);
  if (discount <= 0 || total <= 0) return lines.map(() => 0);
  const base = lines.map((l) => Math.floor((l * discount) / total));
  let left = discount - base.reduce((a, b) => a + b, 0);
  const order = lines
    .map((l, i) => ({ i, rest: (l * discount) % total }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    base[i]! += 1;
    left -= 1;
  }
  return base;
}
