<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty } from '#lib/shared/qty';

  let { data, form } = $props();
</script>

<svelte:head><title>Contagem e entrada · stockpilot</title></svelte:head>

<div class="page-head">
  <div><h1>Contagem e entrada</h1><div class="sub">Procure o produto (leitor de código, SKU ou nome) e informe a quantidade.</div></div>
  <div class="actions"><a class="btn" href="/estoque">← Estoque</a></div>
</div>

<nav class="tabs" aria-label="Modo">
  <a href="?modo=contagem{data.q ? '&q=' + encodeURIComponent(data.q) : ''}" aria-current={data.modo === 'contagem' ? 'true' : undefined}>Contagem de inventário</a>
  <a href="?modo=entrada{data.q ? '&q=' + encodeURIComponent(data.q) : ''}" aria-current={data.modo === 'entrada' ? 'true' : undefined}>Entrada de mercadoria</a>
</nav>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
{#if form?.ok}<div class="alert ok" role="status">{form.ok}</div>{/if}

<form method="GET" class="row card" style="margin-bottom: 14px">
  <input type="hidden" name="modo" value={data.modo} />
  <label class="f grow">Produto <input type="search" name="q" value={data.q} class="mono" placeholder="Leia o código de barras ou digite SKU/nome" /></label>
  <button class="btn primary">Procurar</button>
</form>

{#if data.q && data.hits.length === 0}
  <div class="empty"><h3>Nenhum produto encontrado</h3></div>
{:else if data.hits.length}
  <div class="table-wrap">
    <table class="tbl">
      <thead><tr><th>Produto</th><th class="num">Saldo</th><th>{data.modo === 'contagem' ? 'Quantidade contada' : 'Quantidade que entrou'}</th></tr></thead>
      <tbody>
        {#each data.hits as h (h.id)}
          <tr>
            <td><a class="cell-name" href="/estoque/{h.id}">{h.name}</a><div class="sku">{h.sku} · {formatMoney(h.priceCents)}</div></td>
            <td class="num mono">{formatQty(h.onHand, h.unit)} {h.unit}</td>
            <td>
              <form method="POST" action="?/{data.modo}&modo={data.modo}&q={encodeURIComponent(data.q)}" use:enhance={() => async ({ update }) => update({ reset: true })} class="inline-form">
                <input type="hidden" name="id" value={h.id} />
                {#if data.modo === 'contagem'}
                  <input name="counted" class="mono" inputmode="decimal" required aria-label="Quantidade contada de {h.name}" />
                {:else}
                  <input name="qty" class="mono" inputmode="decimal" required aria-label="Quantidade de {h.name}" />
                  {#if data.isOwner}<input name="cost" class="mono" inputmode="decimal" placeholder="custo un." aria-label="Custo unitário" />{/if}
                {/if}
                <span class="muted">{h.unit}</span>
                <button class="btn sm primary">Registrar</button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
