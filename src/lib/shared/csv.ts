/** Leitura e escrita de CSV (RFC 4180), com os cuidados de segurança de planilha. */

export interface ParseResult {
  rows: string[][];
  delimiter: string;
}

export class CsvLimitError extends Error {}

/** Descobre o separador (; , ou tab) olhando a primeira linha fora de aspas. */
export function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch in counts) counts[ch]!++;
  }
  const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]!;
  return n > 0 ? best : ';';
}

export function parseCsv(input: string, opts: { maxRows?: number } = {}): ParseResult {
  const text = input.replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(cell);
    cell = '';
    // ignora linhas totalmente vazias
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
    if (opts.maxRows && rows.length > opts.maxRows) throw new CsvLimitError(`O arquivo passa do limite de ${opts.maxRows - 1} linhas de dados.`);
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') endRow();
    else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else cell += ch;
    i++;
  }
  if (quoted) throw new Error('Aspas abertas sem fechar no arquivo.');
  if (cell !== '' || row.length > 0) endRow();
  return { rows, delimiter };
}

/** Texto já pronto que não deve passar pela proteção (ex.: número negativo formatado). */
export class Raw {
  constructor(readonly value: string) {}
}
export type Cell = string | number | null | undefined | Raw;

/**
 * Proteção contra injeção de fórmula (CSV injection): uma célula de texto que começa com = + - @
 * (ou tab/CR) é lida como fórmula por Excel e Planilhas Google. Prefixamos com apóstrofo.
 */
export function guardFormula(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function cellText(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Raw) return c.value;
  if (typeof c === 'number') return String(c);
  return guardFormula(c);
}

export function toCsv(rows: Cell[][], delimiter = ';'): string {
  const esc = (s: string) => (s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  // BOM: o Excel abre em UTF-8 com os acentos corretos.
  return '﻿' + rows.map((r) => r.map((c) => esc(cellText(c))).join(delimiter)).join('\r\n') + '\r\n';
}
