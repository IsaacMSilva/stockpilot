export const MILLI_PER_UNIT = 1000;
export const REPLENISH_WINDOW_DAYS = 30;

export interface ReplenishInput {
  /** Total vendido nos últimos 30 dias (milésimos). */
  soldMilli30: number;
  leadTimeDays: number;
  minMilli: number;
  onHandMilli: number;
  /** Quantidade já pedida e ainda não recebida (milésimos). */
  openMilli: number;
  unit: string;
}

export interface ReplenishResult {
  /** Média diária vendida (milésimos, fracionária). */
  dailyMilli: number;
  /** Quantidade sugerida (milésimos); 0 quando não precisa repor. */
  suggestMilli: number;
}

/**
 * Sugestão de reposição:
 *   média diária vendida (30 dias) × prazo do fornecedor + estoque mínimo − estoque atual − já pedido em aberto
 * arredondada para CIMA (para o inteiro, em un/cx; para o grama, em kg). Só vale se for maior que zero.
 */
export function suggestQty(i: ReplenishInput): ReplenishResult {
  const dailyMilli = i.soldMilli30 / REPLENISH_WINDOW_DAYS;
  const need = dailyMilli * i.leadTimeDays + i.minMilli - i.onHandMilli - i.openMilli;
  if (!(need > 1e-9)) return { dailyMilli, suggestMilli: 0 };
  // Arredonda para cima na granularidade da unidade; o epsilon evita que 2000.0000000001 vire 3000.
  const step = i.unit === 'kg' ? 1 : MILLI_PER_UNIT;
  const suggestMilli = Math.ceil(need / step - 1e-9) * step;
  return { dailyMilli, suggestMilli };
}
