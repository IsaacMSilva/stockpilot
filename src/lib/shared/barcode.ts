/**
 * Codificadores de código de barras feitos aqui mesmo (sem biblioteca): Code 128 (conjunto B) e EAN-13.
 * Cada um devolve a lista de barras em "módulos" (x e largura), pronta para virar um <rect> de SVG.
 */
export interface Bars {
  /** Largura total em módulos, sem a zona de silêncio. */
  width: number;
  bars: { x: number; w: number }[];
}

// ---------- Code 128 ----------
// Larguras alternadas barra/espaço de cada símbolo (valores 0..105); o de parada (106) tem 7 larguras.
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
] as const;

export const CODE128_START_B = 104;
export const CODE128_STOP = 106;

/** Code 128 B cobre os caracteres ASCII de 32 a 126. */
export const canEncode128B = (text: string) => text.length > 0 && text.length <= 40 && /^[\x20-\x7e]+$/.test(text);

/** Valores dos símbolos (início, dados, dígito verificador, parada). */
export function code128BValues(text: string): number[] {
  if (!canEncode128B(text)) throw new Error('Texto não pode ser codificado em Code 128 B.');
  const data = [...text].map((c) => c.charCodeAt(0) - 32);
  let sum = CODE128_START_B;
  data.forEach((v, i) => (sum += v * (i + 1)));
  return [CODE128_START_B, ...data, sum % 103, CODE128_STOP];
}

export function code128B(text: string): Bars {
  let x = 0;
  const bars: Bars['bars'] = [];
  for (const value of code128BValues(text)) {
    const widths = [...CODE128_PATTERNS[value]!].map(Number);
    widths.forEach((w, i) => {
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    });
  }
  return { width: x, bars };
}

// ---------- EAN-13 ----------
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
export const EAN13_TABLES = { L, G, R, PARITY };

/** Dígito verificador de 12 dígitos. */
export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/** Os 95 módulos do EAN-13 (1 = barra). */
export function ean13Modules(code: string): string {
  if (!isValidEan13(code)) throw new Error('EAN-13 inválido.');
  const parity = PARITY[Number(code[0])]!;
  let m = '101';
  for (let i = 0; i < 6; i++) m += (parity[i] === 'L' ? L : G)[Number(code[i + 1])]!;
  m += '01010';
  for (let i = 7; i < 13; i++) m += R[Number(code[i])]!;
  return m + '101';
}

export function ean13(code: string): Bars {
  const modules = ean13Modules(code);
  const bars: Bars['bars'] = [];
  for (let i = 0; i < modules.length; ) {
    if (modules[i] === '1') {
      let j = i;
      while (modules[j] === '1') j++;
      bars.push({ x: i, w: j - i });
      i = j;
    } else i++;
  }
  return { width: modules.length, bars };
}

/** EAN-13 quando o código é válido; senão Code 128 B com o SKU. Devolve também o texto legível abaixo das barras. */
export function barcodeFor(opts: { barcode?: string | null; sku: string }): { kind: 'ean13' | 'code128'; text: string; bars: Bars } | null {
  if (opts.barcode && isValidEan13(opts.barcode)) return { kind: 'ean13', text: opts.barcode, bars: ean13(opts.barcode) };
  if (canEncode128B(opts.sku)) return { kind: 'code128', text: opts.sku, bars: code128B(opts.sku) };
  return null;
}
