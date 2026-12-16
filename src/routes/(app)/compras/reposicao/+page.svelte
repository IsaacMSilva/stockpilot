<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatQty } from '#lib/shared/qty';

  let { data, form } = $props();
</script>

<svelte:head><title>Reposição · stockpilot</title></svelte:head>

<div class="page-head"><div><h1>Sugestão de reposição</h1></div><div class="actions"><a class="btn" href="/compras">← Compras</a></div></div>

<div class="card" style="margin-bottom: 16px">
  <h2>Como a quantidade é calculada</h2>
  <p class="mono" style="margin: 10px 0">sugestão = ⌈ média diária vendida (30 dias) × prazo do fornecedor + estoque mínimo − estoque atual − já pedido em aberto ⌉</p>
  <p class="muted small">A média diária é o total vendido nos últimos 30 dias dividido por 30 (vendas canceladas não contam). "Já pedido em aberto" soma o que falta chegar em pedidos em rascunho ou enviados. O resultado é arredondado para cima e só aparece quando é maior que zero.</p>
</div>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}

{#if data.groups.length === 0}
  <div class="empty"><h3>Nada para repor agora</h3><p>Defina o estoque mínimo e o fornecedor padrão dos produtos para receber sugestões.</p></div>
{:else}
  {#each data.groups as g (g.supplierId ?? 'none')}
    <div class="card" style="margin-bottom: 16px">
      <div class="page-head" style="margin-bottom: 10px">
        <div><h2>{g.supplierName}</h2><div class="muted small">{g.supplierId ? `Prazo de entrega: ${g.leadTimeDays} dia(s)` : 'Produtos sem fornecedor padrão: prazo considerado 0 dia.'}</div></div>
        {#if data.isOwner && g.supplierId}
          <form method="POST" action="?/criar" use:enhance><input type="hidden" name="supplierId" value={g.supplierId} /><button class="btn primary">Criar rascunho de pedido</button></form>
        {/if}
      </div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Produto</th><th class="num">Vendido (30 d)</th><th class="num">Média/dia</th><th class="num">Mínimo</th><th class="num">Estoque</th><th class="num">Em aberto</th><th class="num">Sugerido</th></tr></thead>
          <tbody>
            {#each g.items as i (i.productId)}
              <tr>
                <td><a class="cell-name" href="/estoque/{i.productId}">{i.name}</a><div class="sku">{i.sku}</div></td>
                <td class="num mono">{formatQty(i.sold30, i.unit)}</td>
                <td class="num mono">{(i.dailyMilli / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}</td>
                <td class="num mono">{formatQty(i.minQty, i.unit)}</td>
                <td class="num mono">{formatQty(i.onHand, i.unit)}</td>
                <td class="num mono">{formatQty(i.open, i.unit)}</td>
                <td class="num mono"><strong>{formatQty(i.suggestMilli, i.unit)} {i.unit}</strong></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  {/each}
{/if}
