<script lang="ts">
  import { enhance } from '$app/forms';
  import LevelBar from '#lib/components/LevelBar.svelte';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty, qtyInputValue } from '#lib/shared/qty';

  let { data, form } = $props();

  const tabs = [
    { id: 'todos', label: 'Todos' },
    { id: 'baixo', label: 'Abaixo do mínimo' },
    { id: 'zerados', label: 'Zerados' },
    { id: 'arquivados', label: 'Arquivados' },
  ] as const;
  const qs = (over: Record<string, string | number>) => {
    const p = new URLSearchParams();
    if (data.filters.q) p.set('q', data.filters.q);
    if (data.filters.filter !== 'todos') p.set('filtro', data.filters.filter);
    if (data.filters.category) p.set('categoria', data.filters.category);
    for (const [k, v] of Object.entries(over)) v === '' || v === 'todos' ? p.delete(k) : p.set(k, String(v));
    const s = p.toString();
    return s ? '?' + s : '?';
  };
</script>

<svelte:head><title>Estoque · stockpilot</title></svelte:head>

<div class="page-head">
  <div>
    <h1>Estoque</h1>
    <div class="sub">{data.total} produto(s) {data.filters.filter === 'arquivados' ? 'arquivado(s)' : 'ativo(s)'}</div>
  </div>
  <div class="actions">
    <a class="btn" href="/estoque/movimentos">Movimentações</a>
    <a class="btn" href="/estoque/contagem">Contagem e entrada</a>
    <a class="btn" href="/estoque/etiquetas">Etiquetas</a>
    {#if data.isOwner}
      <a class="btn" href="/estoque/exportar.csv" data-sveltekit-reload>Exportar CSV</a>
      <a class="btn" href="/estoque/importar">Importar CSV</a>
      <a class="btn primary" href="/estoque/novo">Novo produto</a>
    {/if}
  </div>
</div>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}

<nav class="tabs" aria-label="Filtros rápidos">
  {#each tabs as t (t.id)}
    <a href={qs({ filtro: t.id, pagina: '' })} aria-current={data.filters.filter === t.id ? 'true' : undefined}>{t.label}</a>
  {/each}
</nav>

<form method="GET" class="row" style="margin-bottom: 14px">
  {#if data.filters.filter !== 'todos'}<input type="hidden" name="filtro" value={data.filters.filter} />{/if}
  <label class="f grow">Buscar <input type="search" name="q" value={data.filters.q} placeholder="Nome, SKU ou código de barras" /></label>
  {#if data.categories.length}
    <label class="f">Categoria
      <select name="categoria">
        <option value="">Todas</option>
        {#each data.categories as c (c)}<option value={c} selected={data.filters.category === c}>{c}</option>{/each}
      </select>
    </label>
  {/if}
  <button class="btn">Buscar</button>
</form>

{#if data.rows.length === 0}
  <div class="empty">
    {#if data.filters.q || data.filters.filter !== 'todos' || data.filters.category}
      <h3>Nenhum produto neste filtro</h3>
      <p><a href="/estoque">Limpar filtros</a></p>
    {:else}
      <h3>Nenhum produto cadastrado ainda</h3>
      {#if data.isOwner}
        <p>Cadastre o primeiro produto ou importe uma planilha CSV (há um modelo vazio para baixar).</p>
        <p style="margin-top: 12px"><a class="btn primary" href="/estoque/novo">Novo produto</a> <a class="btn" href="/estoque/importar">Importar CSV</a></p>
      {:else}
        <p>Peça ao dono da loja para cadastrar os produtos.</p>
      {/if}
    {/if}
  </div>
{:else}
  <div class="table-wrap">
    <table class="tbl">
      <thead>
        <tr>
          <th>Produto</th><th>Nível</th><th class="num">Saldo</th><th class="num">Mínimo</th><th class="num">Preço</th>
          {#if data.isOwner}<th class="num">Custo médio</th>{/if}<th></th>
        </tr>
      </thead>
      <tbody>
        {#each data.rows as p (p.id)}
          <tr>
            <td>
              <a class="cell-name" href="/estoque/{p.id}">{p.name}</a>
              <div class="sku">{p.sku}{p.category ? ` · ${p.category}` : ''}</div>
            </td>
            <td><LevelBar onHand={p.onHand} minQty={p.minQty} state={p.state} /></td>
            <td class="num mono">{formatQty(p.onHand, p.unit)} {p.unit}</td>
            <td class="num">
              {#if data.isOwner}
                <form method="POST" action="?/minimo" use:enhance class="inline-form">
                  <input type="hidden" name="id" value={p.id} />
                  <input class="mono" name="min" value={qtyInputValue(p.minQty, p.unit)} inputmode="decimal" aria-label="Estoque mínimo de {p.name}" />
                  <button class="btn sm">Salvar</button>
                </form>
              {:else}
                <span class="mono">{formatQty(p.minQty, p.unit)}</span>
              {/if}
            </td>
            <td class="num">{formatMoney(p.priceCents)}</td>
            {#if data.isOwner}<td class="num">{formatMoney(p.costCents ?? 0)}</td>{/if}
            <td class="right"><a href="/estoque/{p.id}">Abrir</a></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if data.pages > 1}
    <div class="pager">
      {#if data.page > 1}<a class="btn sm" href={qs({ pagina: data.page - 1 })}>← Anteriores</a>{/if}
      <span class="muted small">Página {data.page} de {data.pages}</span>
      {#if data.page < data.pages}<a class="btn sm" href={qs({ pagina: data.page + 1 })}>Próximos →</a>{/if}
    </div>
  {/if}
{/if}
