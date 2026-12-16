<script lang="ts">
  import { formatDateTime } from '#lib/shared/dates';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty } from '#lib/shared/qty';

  let { data } = $props();
  const typeLabel: Record<string, string> = { compra: 'Compra', venda: 'Venda', ajuste: 'Ajuste', perda: 'Perda', cancelamento: 'Cancelamento' };
  const qs = (page: number) => {
    const p = new URLSearchParams();
    const f = data.filters;
    if (f.productId) p.set('produto', f.productId);
    if (f.userId) p.set('pessoa', f.userId);
    if (f.type) p.set('tipo', f.type);
    if (f.from) p.set('de', f.from);
    if (f.to) p.set('ate', f.to);
    p.set('pagina', String(page));
    return '?' + p;
  };
</script>

<svelte:head><title>Movimentações · stockpilot</title></svelte:head>

<div class="page-head">
  <div>
    <h1>Movimentações</h1>
    <div class="sub">Livro-razão do estoque: só inserção. Nada é apagado nem editado, só corrigido com um novo lançamento.</div>
  </div>
  <div class="actions"><a class="btn" href="/estoque">← Estoque</a></div>
</div>

<form method="GET" class="row card" style="margin-bottom: 14px">
  {#if data.filters.productId}<input type="hidden" name="produto" value={data.filters.productId} />{/if}
  {#if data.product}<div class="f"><span class="muted small">Produto</span><span class="badge info">{data.product.name} ({data.product.sku}) <a href="/estoque/movimentos">limpar</a></span></div>{/if}
  <label class="f">Tipo
    <select name="tipo">
      <option value="">Todos</option>
      {#each Object.entries(typeLabel) as [v, l] (v)}<option value={v} selected={data.filters.type === v}>{l}</option>{/each}
    </select>
  </label>
  {#if data.isOwner}
    <label class="f">Pessoa
      <select name="pessoa">
        <option value="">Todas</option>
        {#each data.people as u (u.id)}<option value={u.id} selected={data.filters.userId === u.id}>{u.name}</option>{/each}
      </select>
    </label>
  {/if}
  <label class="f">De <input type="date" name="de" value={data.filters.from} /></label>
  <label class="f">Até <input type="date" name="ate" value={data.filters.to} /></label>
  <button class="btn">Filtrar</button>
</form>

{#if data.rows.length === 0}
  <div class="empty"><h3>Nenhuma movimentação neste filtro</h3></div>
{:else}
  <div class="table-wrap">
    <table class="tbl">
      <thead>
        <tr><th>Data</th><th>Produto</th><th>Tipo</th><th class="num">Quantidade</th><th class="num">Saldo depois</th>{#if data.isOwner}<th class="num">Custo un.</th>{/if}<th>Pessoa</th><th>Motivo</th></tr>
      </thead>
      <tbody>
        {#each data.rows as m (m.id)}
          <tr>
            <td class="nowrap">{formatDateTime(m.createdAt)}</td>
            <td><a class="cell-name" href="/estoque/{m.productId}">{m.productName}</a><div class="sku">{m.sku}</div></td>
            <td><span class="badge">{typeLabel[m.type]}</span></td>
            <td class="num mono">{m.qty > 0 ? '+' : ''}{formatQty(m.qty, m.unit)} {m.unit}</td>
            <td class="num mono">{formatQty(m.balanceAfter, m.unit)}</td>
            {#if data.isOwner}<td class="num">{m.unitCostCents === null ? '' : formatMoney(m.unitCostCents)}</td>{/if}
            <td>{m.userName}</td>
            <td class="small">{m.reason ?? ''}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="pager">
    {#if data.page > 1}<a class="btn sm" href={qs(data.page - 1)}>← Anteriores</a>{/if}
    <span class="muted small">Página {data.page}</span>
    {#if data.hasMore}<a class="btn sm" href={qs(data.page + 1)}>Próximas →</a>{/if}
  </div>
{/if}
