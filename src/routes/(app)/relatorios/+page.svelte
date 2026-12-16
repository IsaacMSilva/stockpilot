<script lang="ts">
  import BarChart from '#lib/components/BarChart.svelte';
  import { formatDayStr } from '#lib/shared/dates';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty } from '#lib/shared/qty';

  let { data } = $props();
  const range = $derived(`de=${data.period.from}&ate=${data.period.to}`);
  const exp = (tipo: string) => `/relatorios/exportar?tipo=${tipo}&${range}`;
  const avg = $derived(data.totals.count ? Math.round(data.totals.totalCents / data.totals.count) : 0);
  const daysWithSales = $derived(data.days.filter((d) => d.count > 0));
</script>

<svelte:head><title>Relatórios · stockpilot</title></svelte:head>

<div class="page-head">
  <div><h1>Relatórios</h1><div class="sub">{formatDayStr(data.period.from)} a {formatDayStr(data.period.to)} · dias no fuso de São Paulo</div></div>
  <form method="GET" class="row">
    <label class="f">De <input type="date" name="de" value={data.period.from} /></label>
    <label class="f">Até <input type="date" name="ate" value={data.period.to} /></label>
    <button class="btn">Aplicar</button>
  </form>
</div>

<div class="card">
  <div class="page-head" style="margin-bottom: 8px"><h2>Vendas por dia</h2><a class="btn sm" href={exp('vendas')} data-sveltekit-reload>Exportar CSV</a></div>
  <div class="stats" style="margin-bottom: 14px">
    <div class="stat"><span class="v">{formatMoney(data.totals.totalCents)}</span><span class="l">Vendido no período</span></div>
    <div class="stat"><span class="v">{data.totals.count}</span><span class="l">Vendas</span></div>
    <div class="stat"><span class="v">{formatMoney(avg)}</span><span class="l">Ticket médio</span></div>
  </div>
  {#if data.totals.count === 0}
    <div class="empty"><h3>Nenhuma venda neste período</h3><p>Os gráficos aparecem quando houver vendas registradas no caixa.</p></div>
  {:else}
    <BarChart days={data.days} />
    <details style="margin-top: 10px"><summary class="small muted">Ver valores por dia</summary>
      <div class="table-wrap" style="margin-top: 8px"><table class="tbl"><thead><tr><th>Dia</th><th class="num">Vendas</th><th class="num">Total</th></tr></thead><tbody>
        {#each daysWithSales as d (d.day)}<tr><td>{formatDayStr(d.day)}</td><td class="num">{d.count}</td><td class="num">{formatMoney(d.totalCents)}</td></tr>{/each}
      </tbody></table></div>
    </details>
  {/if}
</div>

<div class="card">
  <div class="page-head" style="margin-bottom: 8px"><h2>Mais vendidos</h2><a class="btn sm" href={exp('mais-vendidos')} data-sveltekit-reload>Exportar CSV</a></div>
  {#if data.top.length === 0}<p class="muted">Sem vendas no período.</p>{:else}
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Produto</th><th class="num">Quantidade</th><th class="num">Faturamento</th></tr></thead><tbody>
      {#each data.top as t (t.productId)}<tr><td><a class="cell-name" href="/estoque/{t.productId}">{t.name}</a><div class="sku">{t.sku}</div></td><td class="num mono">{formatQty(t.qty, t.unit)} {t.unit}</td><td class="num">{formatMoney(t.revenueCents)}</td></tr>{/each}
    </tbody></table></div>
  {/if}
</div>

{#if data.isOwner && data.abc}
  <div class="card">
    <div class="page-head" style="margin-bottom: 8px"><div><h2>Curva ABC por faturamento</h2><div class="muted small">A: até 80% do faturamento acumulado · B: até 95% · C: o resto.</div></div><a class="btn sm" href={exp('abc')} data-sveltekit-reload>Exportar CSV</a></div>
    {#if data.abc.length === 0}<p class="muted">Sem vendas no período.</p>{:else}
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Classe</th><th>Produto</th><th class="num">Faturamento</th><th class="num">Participação</th><th class="num">Acumulado</th></tr></thead><tbody>
        {#each data.abc as a (a.productId)}<tr><td><span class="klass {a.klass}">{a.klass}</span></td><td><span class="cell-name">{a.name}</span><div class="sku">{a.sku}</div></td><td class="num">{formatMoney(a.revenue)}</td><td class="num">{a.share.toFixed(1).replace('.', ',')}%</td><td class="num">{a.cumulative.toFixed(1).replace('.', ',')}%</td></tr>{/each}
      </tbody></table></div>
    {/if}
  </div>

  <div class="card">
    <div class="page-head" style="margin-bottom: 8px"><h2>Margem por produto</h2><a class="btn sm" href={exp('margem')} data-sveltekit-reload>Exportar CSV</a></div>
    {#if !data.margin || data.margin.length === 0}<p class="muted">Sem vendas no período.</p>{:else}
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Produto</th><th class="num">Faturamento</th><th class="num">Custo</th><th class="num">Margem</th><th class="num">%</th></tr></thead><tbody>
        {#each data.margin as m (m.productId)}<tr><td><span class="cell-name">{m.name}</span><div class="sku">{m.sku}</div></td><td class="num">{formatMoney(m.revenueCents)}</td><td class="num">{formatMoney(m.costCents)}</td><td class="num">{formatMoney(m.marginCents)}</td><td class="num">{m.marginPct === null ? '' : m.marginPct.toFixed(1).replace('.', ',') + '%'}</td></tr>{/each}
      </tbody></table></div>
    {/if}
  </div>

  {#if data.value}
    <div class="card">
      <div class="page-head" style="margin-bottom: 8px"><h2>Valor do estoque a custo</h2><a class="btn sm" href={exp('valor-estoque')} data-sveltekit-reload>Exportar CSV</a></div>
      <div class="stats"><div class="stat"><span class="v">{formatMoney(data.value.totalCents)}</span><span class="l">Custo médio × saldo</span></div><div class="stat"><span class="v">{data.value.itemsInStock}</span><span class="l">Produtos com saldo</span></div></div>
      {#if data.value.byCategory.length}
        <div class="table-wrap" style="margin-top: 12px"><table class="tbl"><thead><tr><th>Categoria</th><th class="num">Valor a custo</th></tr></thead><tbody>
          {#each data.value.byCategory as c (c.category)}<tr><td>{c.category}</td><td class="num">{formatMoney(c.totalCents)}</td></tr>{/each}
        </tbody></table></div>
      {/if}
    </div>
  {/if}
{/if}

<div class="card">
  <div class="page-head" style="margin-bottom: 8px"><h2>Abaixo do mínimo</h2><a class="btn sm" href={exp('abaixo-minimo')} data-sveltekit-reload>Exportar CSV</a></div>
  {#if data.below.length === 0}<p class="muted">Nenhum produto abaixo do mínimo.</p>{:else}
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Produto</th><th class="num">Saldo</th><th class="num">Mínimo</th></tr></thead><tbody>
      {#each data.below as b (b.productId)}<tr><td><a class="cell-name" href="/estoque/{b.productId}">{b.name}</a><div class="sku">{b.sku}</div></td><td class="num mono">{formatQty(b.onHand, b.unit)} {b.unit}</td><td class="num mono">{formatQty(b.minQty, b.unit)} {b.unit}</td></tr>{/each}
    </tbody></table></div>
  {/if}
</div>

<div class="card">
  <div class="page-head" style="margin-bottom: 8px"><div><h2>Produtos parados</h2><div class="muted small">Com estoque e sem nenhuma venda nos últimos 60 dias.</div></div><a class="btn sm" href={exp('parados')} data-sveltekit-reload>Exportar CSV</a></div>
  {#if data.stalled.length === 0}<p class="muted">Nenhum produto parado.</p>{:else}
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Produto</th><th class="num">Saldo</th>{#if data.isOwner}<th class="num">Capital parado</th>{/if}</tr></thead><tbody>
      {#each data.stalled as s (s.productId)}<tr><td><a class="cell-name" href="/estoque/{s.productId}">{s.name}</a><div class="sku">{s.sku}</div></td><td class="num mono">{formatQty(s.onHand, s.unit)} {s.unit}</td>{#if data.isOwner}<td class="num">{formatMoney(s.tiedCents ?? 0)}</td>{/if}</tr>{/each}
    </tbody></table></div>
  {/if}
</div>
