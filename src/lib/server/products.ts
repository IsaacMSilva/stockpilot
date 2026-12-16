import { and, asc, eq, ilike, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { isUniqueViolation, violatedConstraint } from './auth';
import { assertOwner, audit, type Ctx } from './context';
import { conflict, invalid, notFound } from './errors';
import { postMovement } from './stock';
import { products, suppliers } from './schema';
import { isValidEan13 } from '../shared/barcode';
import { CsvLimitError, parseCsv } from '../shared/csv';
import { MAX_PRICE_CENTS, parseMoney } from '../shared/money';
import { isUnit, MAX_QTY_MILLI, parseQty, type Unit } from '../shared/qty';

export const SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,31}$/;
export const CSV_MAX_BYTES = 1_000_000;
export const CSV_MAX_ROWS = 5000;

export interface ProductInput {
  sku: string;
  name: string;
  barcode: string | null;
  category: string | null;
  unit: Unit;
  priceCents: number;
  costCents: number;
  minQty: number;
  supplierId: string | null;
}

const blankToNull = (v: string) => (v.trim() === '' ? null : v.trim());

/** Valida os campos de texto de um produto (formulário ou linha de CSV). Devolve erros por campo. */
export function validateProductFields(raw: Record<string, string>): { ok: true; data: ProductInput } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const sku = (raw.sku ?? '').trim();
  if (!SKU_PATTERN.test(sku)) errors.sku = 'SKU de 1 a 32 caracteres: letras, números, ponto, hífen, barra ou sublinhado.';
  const name = (raw.name ?? '').trim();
  if (name.length < 2 || name.length > 120) errors.name = 'Informe o nome (2 a 120 caracteres).';
  const barcode = blankToNull(raw.barcode ?? '');
  if (barcode !== null && !isValidEan13(barcode)) errors.barcode = 'Código de barras EAN-13 inválido (13 dígitos com dígito verificador correto).';
  const category = blankToNull(raw.category ?? '');
  if (category !== null && category.length > 60) errors.category = 'Categoria longa demais (máximo 60).';
  const unit = (raw.unit ?? 'un').trim().toLowerCase();
  if (!isUnit(unit)) errors.unit = 'Unidade deve ser un, kg ou cx.';
  const price = parseMoney(raw.price ?? '');
  if (price === null || price > MAX_PRICE_CENTS) errors.price = 'Preço inválido. Exemplo: 12,50.';
  const costText = (raw.cost ?? '').trim();
  const cost = costText === '' ? 0 : parseMoney(costText);
  if (cost === null || cost > MAX_PRICE_CENTS) errors.cost = 'Custo inválido. Exemplo: 8,90.';
  const minText = (raw.min ?? '').trim();
  const min = minText === '' ? 0 : isUnit(unit) ? parseQty(minText, unit) : null;
  if (min === null || min > MAX_QTY_MILLI) errors.min = unit === 'kg' ? 'Estoque mínimo inválido (até 3 casas decimais).' : 'Estoque mínimo inválido (número inteiro).';
  const supplierId = blankToNull(raw.supplierId ?? '');
  if (supplierId !== null && !z.uuid().safeParse(supplierId).success) errors.supplierId = 'Fornecedor inválido.';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, data: { sku, name, barcode, category, unit: unit as Unit, priceCents: price!, costCents: cost!, minQty: min!, supplierId } };
}

function duplicateMessage(err: unknown): string {
  const c = violatedConstraint(err) ?? '';
  if (c.includes('barcode')) return 'Já existe outro produto com esse código de barras.';
  return 'Já existe um produto com esse SKU.';
}

async function checkSupplier(ctx: Ctx, supplierId: string | null) {
  if (!supplierId) return;
  const [s] = await ctx.db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.id, supplierId), eq(suppliers.storeId, ctx.storeId)));
  if (!s) throw invalid('Fornecedor não encontrado.');
}

export async function createProduct(ctx: Ctx, input: ProductInput, initialQty = 0) {
  assertOwner(ctx);
  await checkSupplier(ctx, input.supplierId);
  try {
    return await ctx.db.transaction(async (tx) => {
      const [p] = await tx
        .insert(products)
        .values({ storeId: ctx.storeId, ...input })
        .returning({ id: products.id });
      if (initialQty > 0) {
        await postMovement(tx, ctx, { productId: p!.id, type: 'ajuste', qty: initialQty, reason: 'Estoque inicial', ref: { type: 'estoque_inicial', id: p!.id } });
      }
      await audit(tx, ctx, 'produto.criado', { productId: p!.id });
      return p!.id;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(duplicateMessage(err));
    throw err;
  }
}

/** Editar produto: só dono. Mudanças de preço e custo ficam no registro de atividades. */
export async function updateProduct(ctx: Ctx, id: string, input: ProductInput) {
  assertOwner(ctx);
  await checkSupplier(ctx, input.supplierId);
  try {
    await ctx.db.transaction(async (tx) => {
      const [old] = await tx.select({ priceCents: products.priceCents, costCents: products.costCents, unit: products.unit, onHand: products.onHand }).from(products).where(and(eq(products.id, id), eq(products.storeId, ctx.storeId))).for('update');
      if (!old) throw notFound('Produto não encontrado.');
      if (old.unit !== input.unit && old.onHand > 0) throw invalid('Não dá para trocar a unidade de um produto com estoque. Zere o estoque antes.');
      await tx
        .update(products)
        .set({ ...input, updatedAt: sql`now()` })
        .where(and(eq(products.id, id), eq(products.storeId, ctx.storeId)));
      if (old.priceCents !== input.priceCents || old.costCents !== input.costCents) {
        await audit(tx, ctx, 'produto.preco_alterado', { productId: id, de: { preco: old.priceCents, custo: old.costCents }, para: { preco: input.priceCents, custo: input.costCents } });
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(duplicateMessage(err));
    throw err;
  }
}

/** Produtos com movimentação nunca são excluídos: arquivam (somem do caixa, ficam no histórico). */
export async function setArchived(ctx: Ctx, id: string, archived: boolean) {
  assertOwner(ctx);
  const res = await ctx.db
    .update(products)
    .set({ archivedAt: archived ? new Date() : null, updatedAt: sql`now()` })
    .where(and(eq(products.id, id), eq(products.storeId, ctx.storeId)))
    .returning({ id: products.id });
  if (!res.length) throw notFound('Produto não encontrado.');
  await audit(ctx.db, ctx, archived ? 'produto.arquivado' : 'produto.desarquivado', { productId: id });
}

export async function setMinQty(ctx: Ctx, id: string, minText: string) {
  assertOwner(ctx);
  const [p] = await ctx.db.select({ unit: products.unit }).from(products).where(and(eq(products.id, id), eq(products.storeId, ctx.storeId)));
  if (!p) throw notFound('Produto não encontrado.');
  const v = minText.trim() === '' ? 0 : parseQty(minText, p.unit);
  if (v === null) throw invalid('Estoque mínimo inválido.');
  await ctx.db.update(products).set({ minQty: v, updatedAt: sql`now()` }).where(and(eq(products.id, id), eq(products.storeId, ctx.storeId)));
}

export type StockState = 'ok' | 'baixo' | 'zerado';
export const stockState = (onHand: number, minQty: number): StockState => (onHand <= 0 ? 'zerado' : minQty > 0 && onHand < minQty ? 'baixo' : 'ok');

export interface ProductView {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: string | null;
  unit: string;
  priceCents: number;
  /** null para operador */
  costCents: number | null;
  minQty: number;
  onHand: number;
  supplierId: string | null;
  archived: boolean;
  state: StockState;
}

const columns = {
  id: products.id,
  sku: products.sku,
  barcode: products.barcode,
  name: products.name,
  category: products.category,
  unit: products.unit,
  priceCents: products.priceCents,
  costCents: products.costCents,
  minQty: products.minQty,
  onHand: products.onHand,
  supplierId: products.supplierId,
  archivedAt: products.archivedAt,
};

function view(ctx: Ctx, r: { archivedAt: Date | null; costCents: number } & Omit<ProductView, 'archived' | 'state' | 'costCents'>): ProductView {
  const { archivedAt, costCents, ...rest } = r;
  return { ...rest, costCents: ctx.role === 'dono' ? costCents : null, archived: archivedAt !== null, state: stockState(r.onHand, r.minQty) };
}

export async function getProduct(ctx: Ctx, id: string): Promise<ProductView> {
  if (!z.uuid().safeParse(id).success) throw notFound('Produto não encontrado.');
  const [r] = await ctx.db.select(columns).from(products).where(and(eq(products.id, id), eq(products.storeId, ctx.storeId)));
  if (!r) throw notFound('Produto não encontrado.');
  return view(ctx, r);
}

export type StockFilter = 'todos' | 'baixo' | 'zerados' | 'arquivados';
export const PRODUCTS_PAGE = 50;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
/** Mesma normalização da coluna name_search: sem acento, minúsculas. */
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export async function listProducts(ctx: Ctx, f: { q?: string; filter?: StockFilter; category?: string; page?: number } = {}) {
  const conds: (SQL | undefined)[] = [eq(products.storeId, ctx.storeId)];
  const filter = f.filter ?? 'todos';
  if (filter === 'arquivados') conds.push(isNotNull(products.archivedAt));
  else conds.push(isNull(products.archivedAt));
  if (filter === 'baixo') conds.push(sql`${products.onHand} > 0 AND ${products.minQty} > 0 AND ${products.onHand} < ${products.minQty}`);
  if (filter === 'zerados') conds.push(sql`${products.onHand} <= 0`);
  if (f.category) conds.push(eq(products.category, f.category));
  const q = f.q?.trim();
  if (q) {
    const like = `%${escapeLike(q.slice(0, 80))}%`;
    conds.push(or(ilike(products.nameSearch, `%${escapeLike(fold(q.slice(0, 80)))}%`), ilike(products.sku, like), eq(products.barcode, q)));
  }
  const where = and(...conds);
  const page = Math.max(1, f.page ?? 1);
  const [{ total }] = (await ctx.db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(products).where(where)) as [{ total: number }];
  const rows = await ctx.db
    .select(columns)
    .from(products)
    .where(where)
    .orderBy(asc(products.name), asc(products.sku))
    .limit(PRODUCTS_PAGE)
    .offset((page - 1) * PRODUCTS_PAGE);
  return { total, page, pages: Math.max(1, Math.ceil(total / PRODUCTS_PAGE)), rows: rows.map((r) => view(ctx, r)) };
}

export async function listCategories(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ category: products.category })
    .from(products)
    .where(and(eq(products.storeId, ctx.storeId), isNotNull(products.category)))
    .orderBy(asc(products.category));
  return rows.map((r) => r.category!).filter(Boolean);
}

export interface SearchHit {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  priceCents: number;
  onHand: number;
}

/**
 * Busca do caixa e do campo global: código de barras ou SKU exatos primeiro, depois nome.
 * Só produtos ativos; nunca devolve custo.
 */
export async function searchProducts(ctx: Ctx, q: string, limit = 8, includeArchived = false): Promise<SearchHit[]> {
  const term = q.trim().slice(0, 80);
  if (!term) return [];
  const like = `%${escapeLike(term)}%`;
  const rows = await ctx.db
    .select({ id: products.id, sku: products.sku, barcode: products.barcode, name: products.name, unit: products.unit, priceCents: products.priceCents, onHand: products.onHand, archivedAt: products.archivedAt })
    .from(products)
    .where(
      and(
        eq(products.storeId, ctx.storeId),
        includeArchived ? undefined : isNull(products.archivedAt),
        or(eq(products.barcode, term), sql`lower(${products.sku}) = lower(${term})`, ilike(products.nameSearch, `%${escapeLike(fold(term))}%`), ilike(products.sku, like)),
      ),
    )
    .orderBy(
      sql`CASE WHEN ${products.barcode} = ${term} THEN 0 WHEN lower(${products.sku}) = lower(${term}) THEN 1 WHEN ${products.nameSearch} LIKE ${escapeLike(fold(term)) + '%'} THEN 2 ELSE 3 END`,
      asc(products.name),
    )
    .limit(Math.min(limit, 20));
  return rows.map(({ archivedAt: _a, ...r }) => r);
}

export async function lowStockCount(ctx: Ctx): Promise<number> {
  const [r] = await ctx.db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(products)
    .where(and(eq(products.storeId, ctx.storeId), isNull(products.archivedAt), lt(products.onHand, products.minQty), sql`${products.minQty} > 0`));
  return r!.n;
}

// ---------- importação CSV ----------
export const CSV_HEADERS = ['sku', 'nome', 'codigo_barras', 'categoria', 'unidade', 'preco', 'custo', 'estoque_minimo', 'estoque_inicial'] as const;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/[\s-]+/g, '_');

export interface ImportRow {
  line: number;
  action: 'novo' | 'atualiza' | 'erro';
  errors: string[];
  data?: ProductInput;
  initialQty?: number;
}
export interface ImportPreview {
  rows: ImportRow[];
  created: number;
  updated: number;
  errors: number;
}

/** Lê o CSV e confere cada linha (formato, duplicados no arquivo e no cadastro). Não grava nada. */
export async function previewImport(ctx: Ctx, text: string): Promise<ImportPreview> {
  assertOwner(ctx);
  if (Buffer.byteLength(text, 'utf8') > CSV_MAX_BYTES) throw invalid('Arquivo grande demais (máximo 1 MB).');
  let parsed;
  try {
    parsed = parseCsv(text, { maxRows: CSV_MAX_ROWS + 1 });
  } catch (e) {
    if (e instanceof CsvLimitError || e instanceof Error) throw invalid(e.message);
    throw e;
  }
  const [header, ...body] = parsed.rows;
  if (!header) throw invalid('O arquivo está vazio. Baixe o modelo e preencha as linhas.');
  const index = new Map<string, number>();
  header.forEach((h, i) => index.set(norm(h), i));
  for (const required of ['sku', 'nome', 'preco']) {
    if (!index.has(required)) throw invalid(`Falta a coluna "${required}" no cabeçalho. Use o modelo para baixar o formato certo.`);
  }
  if (body.length === 0) throw invalid('O arquivo só tem o cabeçalho. Preencha ao menos uma linha.');
  const cell = (row: string[], name: string) => (index.has(name) ? (row[index.get(name)!] ?? '').trim() : '');

  const existing = await ctx.db
    .select({ id: products.id, sku: products.sku, barcode: products.barcode, unit: products.unit, onHand: products.onHand })
    .from(products)
    .where(eq(products.storeId, ctx.storeId));
  const bySku = new Map(existing.map((p) => [p.sku.toLowerCase(), p]));
  const barcodeOwner = new Map(existing.filter((p) => p.barcode).map((p) => [p.barcode!, p.sku.toLowerCase()]));
  const seenSku = new Set<string>();
  const seenBarcode = new Map<string, string>();

  const rows: ImportRow[] = [];
  for (let i = 0; i < body.length; i++) {
    const row = body[i]!;
    const line = i + 2;
    const errors: string[] = [];
    const v = validateProductFields({
      sku: cell(row, 'sku'),
      name: cell(row, 'nome'),
      barcode: cell(row, 'codigo_barras'),
      category: cell(row, 'categoria'),
      unit: cell(row, 'unidade') || 'un',
      price: cell(row, 'preco'),
      cost: cell(row, 'custo'),
      min: cell(row, 'estoque_minimo'),
    });
    if (!v.ok) errors.push(...Object.values(v.errors));
    const sku = cell(row, 'sku');
    const skuKey = sku.toLowerCase();
    if (v.ok) {
      if (seenSku.has(skuKey)) errors.push(`SKU "${sku}" repetido no arquivo.`);
      seenSku.add(skuKey);
      const cur = bySku.get(skuKey);
      if (cur && cur.unit !== v.data.unit && cur.onHand > 0) errors.push('Não dá para trocar a unidade de um produto com estoque.');
      const code = v.data.barcode;
      if (code) {
        const owner = barcodeOwner.get(code);
        if (owner && owner !== skuKey) errors.push(`Código de barras ${code} já pertence a outro produto.`);
        const inFile = seenBarcode.get(code);
        if (inFile && inFile !== skuKey) errors.push(`Código de barras ${code} repetido no arquivo.`);
        seenBarcode.set(code, skuKey);
      }
      let initialQty = 0;
      const initialText = cell(row, 'estoque_inicial');
      if (initialText) {
        const q = parseQty(initialText, v.data.unit);
        if (q === null) errors.push('Estoque inicial inválido.');
        else if (cur && q > 0) errors.push('Produto já cadastrado: use a contagem de inventário para mudar o estoque.');
        else initialQty = q;
      }
      rows.push({ line, action: errors.length ? 'erro' : cur ? 'atualiza' : 'novo', errors, data: v.data, initialQty });
    } else {
      rows.push({ line, action: 'erro', errors });
    }
  }
  return {
    rows,
    created: rows.filter((r) => r.action === 'novo').length,
    updated: rows.filter((r) => r.action === 'atualiza').length,
    errors: rows.filter((r) => r.action === 'erro').length,
  };
}

/** Confirma a importação: refaz toda a conferência no servidor e grava tudo numa transação (ou nada). */
export async function commitImport(ctx: Ctx, text: string) {
  assertOwner(ctx);
  const preview = await previewImport(ctx, text);
  if (preview.errors > 0) throw invalid(`O arquivo tem ${preview.errors} linha(s) com erro. Corrija e envie de novo: nada foi importado.`);
  try {
    await ctx.db.transaction(async (tx) => {
      for (const r of preview.rows) {
        const d = r.data!;
        if (r.action === 'novo') {
          const [p] = await tx.insert(products).values({ storeId: ctx.storeId, ...d }).returning({ id: products.id });
          if (r.initialQty! > 0) await postMovement(tx, ctx, { productId: p!.id, type: 'ajuste', qty: r.initialQty!, reason: 'Estoque inicial (importação CSV)', ref: { type: 'importacao', id: p!.id } });
        } else {
          // Na atualização o fornecedor não vem do CSV: preserva o que já está cadastrado.
          const { supplierId: _s, ...rest } = d;
          await tx
            .update(products)
            .set({ ...rest, updatedAt: sql`now()` })
            .where(and(eq(products.storeId, ctx.storeId), sql`lower(${products.sku}) = lower(${d.sku})`));
        }
      }
      await audit(tx, ctx, 'produtos.importados', { novos: preview.created, atualizados: preview.updated });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('Algum SKU ou código de barras já existe. Envie o arquivo de novo.');
    throw err;
  }
  return { created: preview.created, updated: preview.updated };
}
