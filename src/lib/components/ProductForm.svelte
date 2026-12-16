<script lang="ts">
  type Supplier = { id: string; name: string };
  let {
    values = {},
    errors = {},
    suppliers = [],
    isNew = false,
  }: { values?: Record<string, string>; errors?: Record<string, string>; suppliers?: Supplier[]; isNew?: boolean } = $props();
</script>

<div class="grid c2">
  <label class="f">Nome
    <input name="name" required maxlength="120" value={values.name ?? ''} aria-invalid={errors.name ? 'true' : undefined} />
    {#if errors.name}<span class="field-error">{errors.name}</span>{/if}
  </label>
  <label class="f">SKU (único na loja)
    <input name="sku" class="mono" required maxlength="32" value={values.sku ?? ''} aria-invalid={errors.sku ? 'true' : undefined} />
    {#if errors.sku}<span class="field-error">{errors.sku}</span>{/if}
  </label>
  <label class="f">Código de barras (EAN-13, opcional)
    <input name="barcode" class="mono" inputmode="numeric" maxlength="13" value={values.barcode ?? ''} aria-invalid={errors.barcode ? 'true' : undefined} />
    {#if errors.barcode}<span class="field-error">{errors.barcode}</span>{:else}<span class="hint">Com o leitor, basta ler o código aqui.</span>{/if}
  </label>
  <label class="f">Categoria
    <input name="category" maxlength="60" value={values.category ?? ''} aria-invalid={errors.category ? 'true' : undefined} />
    {#if errors.category}<span class="field-error">{errors.category}</span>{/if}
  </label>
  <label class="f">Unidade
    <select name="unit">
      {#each [['un', 'un (unidade)'], ['kg', 'kg (quilo, até 3 casas)'], ['cx', 'cx (caixa)']] as [v, l] (v)}
        <option value={v} selected={(values.unit ?? 'un') === v}>{l}</option>
      {/each}
    </select>
    {#if errors.unit}<span class="field-error">{errors.unit}</span>{/if}
  </label>
  <label class="f">Fornecedor padrão
    <select name="supplierId">
      <option value="">Nenhum</option>
      {#each suppliers as s (s.id)}<option value={s.id} selected={values.supplierId === s.id}>{s.name}</option>{/each}
    </select>
    {#if errors.supplierId}<span class="field-error">{errors.supplierId}</span>{/if}
  </label>
  <label class="f">Preço de venda (R$)
    <input name="price" class="mono" inputmode="decimal" required value={values.price ?? ''} aria-invalid={errors.price ? 'true' : undefined} />
    {#if errors.price}<span class="field-error">{errors.price}</span>{/if}
  </label>
  <label class="f">Custo médio (R$)
    <input name="cost" class="mono" inputmode="decimal" value={values.cost ?? ''} aria-invalid={errors.cost ? 'true' : undefined} />
    {#if errors.cost}<span class="field-error">{errors.cost}</span>{:else}<span class="hint">Atualiza sozinho a cada compra recebida.</span>{/if}
  </label>
  <label class="f">Estoque mínimo
    <input name="min" class="mono" inputmode="decimal" value={values.min ?? ''} aria-invalid={errors.min ? 'true' : undefined} />
    {#if errors.min}<span class="field-error">{errors.min}</span>{/if}
  </label>
  {#if isNew}
    <label class="f">Estoque inicial (opcional)
      <input name="initial" class="mono" inputmode="decimal" value={values.initial ?? ''} aria-invalid={errors.initial ? 'true' : undefined} />
      {#if errors.initial}<span class="field-error">{errors.initial}</span>{:else}<span class="hint">Vira um lançamento "ajuste" no livro-razão.</span>{/if}
    </label>
  {/if}
</div>
