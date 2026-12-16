<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatDate } from '#lib/shared/dates';
  import { formatMoney, formatMoneyPlain } from '#lib/shared/money';
  import { formatQty, qtyInputValue } from '#lib/shared/qty';

  let { data, form } = $props();
  const o = $derived(data.order);
  const label: Record<string, string> = { rascunho: 'Rascunho', enviado: 'Enviado', recebido: 'Recebido', cancelado: 'Cancelado' };
  const enh = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: true });
</script>

<svelte:head><title>Pedido #{o.number} · stockpilot</title></svelte:head>

<div class="page-head">
  <div>
    <h1>Pedido #{o.number}</h1>
    <div class="sub">{o.supplierName} · criado em {formatDate(o.createdAt)} · <span class="badge" class:info={o.status === 'enviado'} class:ok={o.status === 'recebido'} class:err={o.status === 'cancelado'}>{label[o.status]}</span></div>
  </div>
  <div class="actions"><a class="btn" href="/compras">← Pedidos</a></div>
</div>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
{#if form?.ok}<div class="alert ok" role="status">{form.ok}</div>{/if}
{#if o.note}<p class="muted">Obs.: {o.note}</p>{/if}

{#if o.status === 'rascunho' && data.isOwner}
  <div class="card" style="margin-bottom: 16px">
    <h2>Adicionar item</h2>
    <form method="POST" action="?/adicionar" use:enhance={enh} class="row" style="margin-top: 10px">
      <label class="f grow">SKU ou código de barras <input name="code" class="mono" required /></label>
      <label class="f">Quantidade <input name="qty" class="mono" inputmode="decimal" required style="width: 110px" /></label>
      <label class="f">Custo un. (R$) <input name="cost" class="mono" inputmode="decimal" placeholder="custo atual" style="width: 120px" /></label>
      <button class="btn primary">Adicionar</button>
    </form>
  </div>
{/if}

{#if o.items.length === 0}
  <div class="empty"><h3>Sem itens ainda</h3><p>Adicione produtos pelo SKU ou código de barras.</p></div>
{:else if o.status === 'enviado'}
  <form method="POST" action="?/receber" use:enhance={enh}>
    <div class="table-wrap">
      <table class="tbl">
        <thead><tr><th>Produto</th><th class="num">Pedido</th><th class="num">Já recebido</th><th class="num">Falta</th>{#if data.isOwner}<th class="num">Custo un.</th>{/if}<th>Recebendo agora</th></tr></thead>
        <tbody>
          {#each o.items as i (i.id)}
            {@const pending = i.qtyOrdered - i.qtyReceived}
            <tr>
              <td><span class="cell-name">{i.name}</span><div class="sku">{i.sku}</div></td>
              <td class="num mono">{formatQty(i.qtyOrdered, i.unit)} {i.unit}</td>
              <td class="num mono">{formatQty(i.qtyReceived, i.unit)}</td>
              <td class="num mono">{formatQty(pending, i.unit)}</td>
              {#if data.isOwner}<td class="num">{formatMoney(i.unitCostCents ?? 0)}</td>{/if}
              <td>{#if pending > 0}<input name="recebe_{i.id}" class="mono" inputmode="decimal" value={qtyInputValue(pending, i.unit)} style="width: 100px" aria-label="Quantidade recebida de {i.name}" />{:else}<span class="badge ok">Completo</span>{/if}</td>
            </tr>
          {/each}
        </tbody>
        {#if data.isOwner}<tfoot><tr><td colspan="4">Total do pedido</td><td class="num">{formatMoney(o.totalCents ?? 0)}</td><td></td></tr></tfoot>{/if}
      </table>
    </div>
    <div class="actions" style="margin-top: 14px">
      <button class="btn primary">Registrar recebimento</button>
      <span class="muted small">Deixe 0 ou apague o campo dos itens que não chegaram. Cada recebimento entra no estoque e atualiza o custo médio.</span>
    </div>
  </form>
{:else}
  <div class="table-wrap">
    <table class="tbl">
      <thead><tr><th>Produto</th><th class="num">Pedido</th><th class="num">Recebido</th>{#if data.isOwner}<th class="num">Custo un.</th>{/if}{#if o.status === 'rascunho' && data.isOwner}<th>Editar</th>{/if}</tr></thead>
      <tbody>
        {#each o.items as i (i.id)}
          <tr>
            <td><span class="cell-name">{i.name}</span><div class="sku">{i.sku}</div></td>
            <td class="num mono">{formatQty(i.qtyOrdered, i.unit)} {i.unit}</td>
            <td class="num mono">{formatQty(i.qtyReceived, i.unit)}</td>
            {#if data.isOwner}<td class="num">{formatMoney(i.unitCostCents ?? 0)}</td>{/if}
            {#if o.status === 'rascunho' && data.isOwner}
              <td>
                <form method="POST" action="?/atualizar" use:enhance={enh} class="inline-form">
                  <input type="hidden" name="itemId" value={i.id} />
                  <input name="qty" class="mono" value={qtyInputValue(i.qtyOrdered, i.unit)} aria-label="Quantidade de {i.name}" />
                  <input name="cost" class="mono" value={formatMoneyPlain(i.unitCostCents ?? 0)} aria-label="Custo de {i.name}" />
                  <button class="btn sm">Salvar</button>
                </form>
                <form method="POST" action="?/remover" use:enhance class="inline-form"><input type="hidden" name="itemId" value={i.id} /><button class="btn sm danger">Remover</button></form>
              </td>
            {/if}
          </tr>
        {/each}
      </tbody>
      {#if data.isOwner}<tfoot><tr><td colspan="3">Total do pedido</td><td class="num">{formatMoney(o.totalCents ?? 0)}</td>{#if o.status === 'rascunho'}<td></td>{/if}</tr></tfoot>{/if}
    </table>
  </div>
{/if}

{#if data.isOwner && (o.status === 'rascunho' || o.status === 'enviado')}
  <div class="actions" style="margin-top: 16px">
    {#if o.status === 'rascunho'}
      <form method="POST" action="?/enviar" use:enhance><button class="btn primary" disabled={o.items.length === 0}>Marcar como enviado</button></form>
    {/if}
    <form method="POST" action="?/cancelar" use:enhance><button class="btn danger">Cancelar pedido</button></form>
  </div>
  {#if o.status === 'rascunho'}<p class="muted small" style="margin-top: 8px">O stockpilot não envia o pedido ao fornecedor: copie os itens ou imprima esta página e envie por onde costuma. "Enviado" só libera o recebimento.</p>{/if}
{/if}
