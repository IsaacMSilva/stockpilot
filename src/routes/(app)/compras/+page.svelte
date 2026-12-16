<script lang="ts">
  import { formatDate } from '#lib/shared/dates';
  import { formatMoney } from '#lib/shared/money';

  let { data } = $props();
  const tabs = [['', 'Todos'], ['rascunho', 'Rascunhos'], ['enviado', 'Enviados'], ['recebido', 'Recebidos'], ['cancelado', 'Cancelados']] as const;
  const label: Record<string, string> = { rascunho: 'Rascunho', enviado: 'Enviado', recebido: 'Recebido', cancelado: 'Cancelado' };
</script>

<svelte:head><title>Compras · stockpilot</title></svelte:head>

<div class="page-head">
  <div><h1>Compras</h1><div class="sub">Pedidos aos fornecedores: rascunho → enviado → recebido.</div></div>
  <div class="actions">
    <a class="btn" href="/compras/reposicao">Sugestão de reposição</a>
    {#if data.isOwner}
      <a class="btn" href="/compras/fornecedores">Fornecedores</a>
      <a class="btn primary" href="/compras/novo">Novo pedido</a>
    {/if}
  </div>
</div>

<nav class="tabs" aria-label="Situação">
  {#each tabs as [v, l] (v)}<a href={v ? `?situacao=${v}` : '?'} aria-current={data.status === v ? 'true' : undefined}>{l}</a>{/each}
</nav>

{#if data.orders.length === 0}
  <div class="empty">
    <h3>Nenhum pedido {data.status ? 'nesta situação' : 'ainda'}</h3>
    {#if data.isOwner}<p>Cadastre um fornecedor e crie o primeiro pedido, ou comece pela <a href="/compras/reposicao">sugestão de reposição</a>.</p>{/if}
  </div>
{:else}
  <div class="table-wrap">
    <table class="tbl">
      <thead><tr><th>Nº</th><th>Fornecedor</th><th>Criado em</th><th class="num">Itens</th>{#if data.isOwner}<th class="num">Total</th>{/if}<th>Situação</th><th></th></tr></thead>
      <tbody>
        {#each data.orders as o (o.id)}
          <tr>
            <td class="mono">#{o.number}</td>
            <td class="cell-name">{o.supplierName}</td>
            <td>{formatDate(o.createdAt)}</td>
            <td class="num">{o.itemCount}</td>
            {#if data.isOwner}<td class="num">{formatMoney(o.totalCents ?? 0)}</td>{/if}
            <td><span class="badge" class:info={o.status === 'enviado'} class:ok={o.status === 'recebido'} class:err={o.status === 'cancelado'}>{label[o.status]}</span></td>
            <td class="right"><a href="/compras/{o.id}">Abrir</a></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
