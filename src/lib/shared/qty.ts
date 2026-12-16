/**
 * Quantidades: inteiros em milésimos (1000 = 1 unidade) para todas as unidades.
 * `un` e `cx` só aceitam múltiplos de 1000; `kg` aceita até 3 casas decimais.
 */
export const UNITS = ['un', 'kg', 'cx'] as const;
export type Unit = (typeof UNITS)[number];
export const MAX_QTY_MILLI = 1_000_000_000; // 1 milhão de unidades por movimento

export const isUnit = (v: unknown): v is Unit => typeof v === 'string' && (UNITS as readonly string[]).includes(v);
export const isFractional = (unit: string) => unit === 'kg';

/** "3" -> 3000; "0,25" (kg) -> 250. Devolve null se o texto não vale para a unidade. */
export function parseQty(input: string, unit: string): number | null {
  const s = input.trim();
  if (isFractional(unit)) {
    if (!/^\d+([.,]\d{1,3})?$/.test(s)) return null;
    const [whole = '0', frac = ''] = s.replace(',', '.').split('.');
    const v = Number(whole) * 1000 + Number(frac.padEnd(3, '0'));
    return Number.isSafeInteger(v) && v <= MAX_QTY_MILLI ? v : null;
  }
  if (!/^\d+$/.test(s) || s.length > 7) return null;
  const v = Number(s) * 1000;
  return v <= MAX_QTY_MILLI ? v : null;
}

/** Aceita número com sinal (para contagens e ajustes). */
export function parseSignedQty(input: string, unit: string): number | null {
  const s = input.trim();
  if (s.startsWith('-')) {
    const v = parseQty(s.slice(1), unit);
    return v === null ? null : -v;
  }
  return parseQty(s.startsWith('+') ? s.slice(1) : s, unit);
}

const fmtKg = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

/** 2500 (kg) -> "2,5"; 3000 (un) -> "3". */
export function formatQty(milli: number, unit: string): string {
  return isFractional(unit) ? fmtKg.format(milli / 1000) : fmtInt.format(milli / 1000);
}

/** Para preencher campos de formulário. */
export function qtyInputValue(milli: number, unit: string): string {
  return isFractional(unit) ? String(milli / 1000).replace('.', ',') : String(milli / 1000);
}

export const isValidQtyForUnit = (milli: number, unit: string) =>
  Number.isSafeInteger(milli) && (isFractional(unit) ? true : milli % 1000 === 0);

export const unitLabel: Record<Unit, string> = { un: 'un', kg: 'kg', cx: 'cx' };
