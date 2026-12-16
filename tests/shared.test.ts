import { describe, expect, it } from 'vitest';
import { abcClassify } from '#lib/shared/abc';
import { CODE128_PATTERNS, canEncode128B, code128B, code128BValues, EAN13_TABLES, ean13, ean13CheckDigit, ean13Modules, isValidEan13, barcodeFor } from '#lib/shared/barcode';
import { guardFormula, parseCsv, Raw, toCsv } from '#lib/shared/csv';
import { addDays, isDateStr, todayBR } from '#lib/shared/dates';
import { allocateDiscount, formatMoneyPlain, lineTotal, parseMoney } from '#lib/shared/money';
import { formatQty, parseQty, parseSignedQty } from '#lib/shared/qty';
import { suggestQty } from '#lib/shared/replenish';

describe('dinheiro em centavos', () => {
  it('lê valores em formato brasileiro e simples', () => {
    expect(parseMoney('12,50')).toBe(1250);
    expect(parseMoney('12.5')).toBe(1250);
    expect(parseMoney('1.234,56')).toBe(123456);
    expect(parseMoney('R$ 7')).toBe(700);
    expect(parseMoney('0,05')).toBe(5);
    expect(parseMoney('1234,5')).toBe(123450);
  });
  it('recusa lixo, negativos e mais de 2 casas', () => {
    for (const bad of ['', 'abc', '-3', '1,234', '1.2.3', '12,5,0', '1e3', '0x10', '10 20', '1.23,4,5', '99999999999']) expect(parseMoney(bad), bad).toBeNull();
  });
  it('0,10 + 0,20 não vira 0,30000000004: tudo é inteiro', () => {
    expect(parseMoney('0,10')! + parseMoney('0,20')!).toBe(30);
  });
  it('formata sem float', () => {
    expect(formatMoneyPlain(123456)).toBe('1.234,56');
  });
  it('total da linha arredonda para o centavo mais próximo', () => {
    expect(lineTotal(1000, 3000)).toBe(3000); // R$10,00 x 3
    expect(lineTotal(1999, 500)).toBe(1000); // 19,99 x 0,5 kg = 9,995 -> 10,00
    expect(lineTotal(333, 1000)).toBe(333);
    expect(lineTotal(99_999_999, 1_000_000_000)).toBe(99_999_999_000_000); // sem estourar 2^53
  });
  it('reparte desconto sem perder nem inventar centavo', () => {
    const lines = [333, 333, 334];
    const parts = allocateDiscount(lines, 100);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(parts.every((p) => p >= 33 && p <= 34)).toBe(true);
    expect(allocateDiscount([100, 200], 0)).toEqual([0, 0]);
    expect(allocateDiscount([1, 1, 1], 2).reduce((a, b) => a + b, 0)).toBe(2);
  });
});

describe('quantidades em milésimos', () => {
  it('un e cx só aceitam inteiros', () => {
    expect(parseQty('3', 'un')).toBe(3000);
    expect(parseQty('2,5', 'un')).toBeNull();
    expect(parseQty('-1', 'un')).toBeNull();
  });
  it('kg aceita até 3 casas', () => {
    expect(parseQty('0,25', 'kg')).toBe(250);
    expect(parseQty('1.5', 'kg')).toBe(1500);
    expect(parseQty('1,2345', 'kg')).toBeNull();
  });
  it('lê quantidade com sinal e formata', () => {
    expect(parseSignedQty('-2', 'un')).toBe(-2000);
    expect(formatQty(2500, 'kg')).toBe('2,5');
    expect(formatQty(3000, 'un')).toBe('3');
  });
});

describe('datas', () => {
  it('valida e soma dias', () => {
    expect(isDateStr('2026-02-30')).toBe(false);
    expect(isDateStr('2026-12-16')).toBe(true);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('o dia em São Paulo vira à meia-noite local, não em UTC', () => {
    expect(todayBR(new Date('2026-12-16T02:30:00Z'))).toBe('2026-12-15');
    expect(todayBR(new Date('2026-12-16T03:30:00Z'))).toBe('2026-12-16');
  });
});

describe('Code 128 B', () => {
  it('a tabela de padrões é consistente', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => {
      const w = [...p].map(Number);
      const total = w.reduce((a, b) => a + b, 0);
      expect(total, `símbolo ${i}`).toBe(i === 106 ? 13 : 11);
      expect(w.length).toBe(i === 106 ? 7 : 6);
      // barras (posições 0, 2, 4) somam um número par: a propriedade que torna o código autoverificável
      const bars = w.filter((_, k) => k % 2 === 0).reduce((a, b) => a + b, 0);
      if (i !== 106) expect(bars % 2, `símbolo ${i}`).toBe(0);
    });
  });
  it('calcula o dígito verificador (vetor conhecido: PJJ123C)', () => {
    // Exemplo clássico: com início B (104): 104 + 1*48 + 2*42 + 3*42 + 4*17 + 5*18 + 6*19 + 7*35 = 879; 879 mod 103 = 55.
    const v = code128BValues('PJJ123C');
    expect(v).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });
  it('largura total = 11 módulos por símbolo + 2 do final', () => {
    const b = code128B('ABC');
    expect(b.width).toBe(11 * (1 + 3 + 1) + 13);
    expect(b.bars[0]!.x).toBe(0);
  });
  it('recusa texto que não cabe no conjunto B', () => {
    expect(canEncode128B('SKU-001/A')).toBe(true);
    expect(canEncode128B('açúcar')).toBe(false);
    expect(canEncode128B('')).toBe(false);
    expect(() => code128B('ção')).toThrow();
  });
});

describe('EAN-13', () => {
  it('dígito verificador (vetores conhecidos)', () => {
    expect(ean13CheckDigit('400638133393')).toBe(1);
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('5901234123457')).toBe(true);
    expect(isValidEan13('7891000100103')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('123')).toBe(false);
    expect(isValidEan13('abcdefghijklm')).toBe(false);
  });
  it('as tabelas L, G e R se relacionam como na norma', () => {
    const { L, G, R } = EAN13_TABLES;
    L.forEach((l, i) => {
      expect(R[i]).toBe([...l].map((c) => (c === '1' ? '0' : '1')).join(''));
      expect(G[i]).toBe([...R[i]!].reverse().join(''));
      expect(l).toHaveLength(7);
    });
  });
  it('gera 95 módulos com as guardas certas (vetor 5901234123457)', () => {
    const m = ean13Modules('5901234123457');
    expect(m).toHaveLength(95);
    expect(m.slice(0, 3)).toBe('101');
    expect(m.slice(45, 50)).toBe('01010');
    expect(m.slice(92)).toBe('101');
    // o primeiro dígito (5) define a paridade LGGLLG: 9=L, 0=G, 1=G, 2=L, 3=L, 4=G
    const { L, G, R } = EAN13_TABLES;
    expect(m.slice(3, 10)).toBe(L[9]);
    expect(m.slice(10, 17)).toBe(G[0]);
    expect(m.slice(17, 24)).toBe(G[1]);
    expect(m.slice(24, 31)).toBe(L[2]);
    expect(m.slice(31, 38)).toBe(L[3]);
    expect(m.slice(38, 45)).toBe(G[4]);
    expect(m.slice(50, 57)).toBe(R[1]);
  });
  it('barras = trechos de módulos acesos', () => {
    const b = ean13('5901234123457');
    const rebuilt = Array(b.width).fill('0');
    b.bars.forEach(({ x, w }) => { for (let i = 0; i < w; i++) rebuilt[x + i] = '1'; });
    expect(rebuilt.join('')).toBe(ean13Modules('5901234123457'));
  });
  it('usa EAN-13 quando válido e Code 128 como alternativa', () => {
    expect(barcodeFor({ barcode: '5901234123457', sku: 'ABC' })!.kind).toBe('ean13');
    expect(barcodeFor({ barcode: null, sku: 'ABC-1' })!.kind).toBe('code128');
    expect(barcodeFor({ barcode: '1234567890123', sku: 'ABC-1' })!.kind).toBe('code128');
  });
});

describe('CSV', () => {
  it('lê aspas, vírgulas internas, quebra de linha e BOM', () => {
    const { rows, delimiter } = parseCsv('﻿sku;nome\r\nA1;"Café; ""especial"""\r\nB2;"linha1\nlinha2"\r\n');
    expect(delimiter).toBe(';');
    expect(rows).toEqual([['sku', 'nome'], ['A1', 'Café; "especial"'], ['B2', 'linha1\nlinha2']]);
  });
  it('detecta vírgula e ignora linhas vazias', () => {
    expect(parseCsv('a,b\n\n1,2\n').rows).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('limita o número de linhas', () => {
    const text = 'a\n' + Array.from({ length: 20 }, (_, i) => String(i)).join('\n');
    expect(() => parseCsv(text, { maxRows: 10 })).toThrow(/limite/);
  });
  it('recusa aspas abertas', () => {
    expect(() => parseCsv('a;"b\n1;2')).toThrow();
  });
  it('protege contra injeção de fórmula', () => {
    for (const evil of ['=1+1', '+SOMA(A1)', '-2+3', '@cmd', '\t=x']) expect(guardFormula(evil).startsWith("'")).toBe(true);
    expect(guardFormula('Arroz')).toBe('Arroz');
    const out = toCsv([['nome'], ['=HYPERLINK("http://x")'], [new Raw('-5,00')], [12.5], [null]]);
    expect(out).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(out).toContain('\r\n-5,00\r\n');
    expect(out.startsWith('﻿')).toBe(true);
  });
  it('escreve e relê o mesmo conteúdo (ida e volta)', () => {
    const rows = [['a;b', 'c"d', 'e\nf', 'ç']];
    expect(parseCsv(toCsv(rows)).rows).toEqual(rows);
  });
});

describe('curva ABC', () => {
  it('classifica por participação acumulada (A até 80%, B até 95%, C o resto)', () => {
    const r = abcClassify([{ revenue: 10 }, { revenue: 5 }, { revenue: 70 }, { revenue: 15 }]);
    expect(r.map((x) => [x.revenue, x.klass])).toEqual([[70, 'A'], [15, 'B'], [10, 'B'], [5, 'C']]);
    expect(r[3]!.cumulative).toBeCloseTo(100);
  });
  it('um único item é A; lista vazia ou zerada não quebra', () => {
    expect(abcClassify([{ revenue: 5 }])[0]!.klass).toBe('A');
    expect(abcClassify([])).toEqual([]);
    expect(abcClassify([{ revenue: 0 }])[0]!.share).toBe(0);
  });
  it('a soma das participações é 100', () => {
    const r = abcClassify([{ revenue: 1 }, { revenue: 2 }, { revenue: 3 }]);
    expect(r.reduce((a, b) => a + b.share, 0)).toBeCloseTo(100);
  });
});

describe('sugestão de reposição', () => {
  const base = { leadTimeDays: 5, minMilli: 10_000, onHandMilli: 4_000, openMilli: 0, unit: 'un' };
  it('média diária x prazo + mínimo - estoque - em aberto, arredondado para cima', () => {
    // vendeu 30 un em 30 dias = 1/dia; prazo 5 => 5 + 10 - 4 = 11
    expect(suggestQty({ ...base, soldMilli30: 30_000 }).suggestMilli).toBe(11_000);
    // vendeu 31 un => 1,0333/dia x 5 = 5,1667 + 6 = 11,1667 -> 12
    expect(suggestQty({ ...base, soldMilli30: 31_000 }).suggestMilli).toBe(12_000);
  });
  it('desconta o que já foi pedido e some quando não precisa', () => {
    expect(suggestQty({ ...base, soldMilli30: 30_000, openMilli: 11_000 }).suggestMilli).toBe(0);
    expect(suggestQty({ ...base, soldMilli30: 30_000, onHandMilli: 50_000 }).suggestMilli).toBe(0);
  });
  it('em kg arredonda para o grama', () => {
    const r = suggestQty({ soldMilli30: 10_000, leadTimeDays: 3, minMilli: 0, onHandMilli: 0, openMilli: 0, unit: 'kg' });
    expect(r.suggestMilli).toBe(1000); // 10 kg/30 dias x 3 = 1 kg
    expect(suggestQty({ soldMilli30: 10_001, leadTimeDays: 3, minMilli: 0, onHandMilli: 0, openMilli: 0, unit: 'kg' }).suggestMilli).toBe(1001);
  });
  it('sem venda e sem mínimo não sugere nada', () => {
    expect(suggestQty({ soldMilli30: 0, leadTimeDays: 7, minMilli: 0, onHandMilli: 0, openMilli: 0, unit: 'un' }).suggestMilli).toBe(0);
  });
});
