<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatDateTime } from '#lib/shared/dates';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty } from '#lib/shared/qty';

  let { data, form } = $props();
  const s = $derived(data.sale);
  const pay: Record<string, string> = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Débito', credito: 'Crédito' };

  function print() {
    document.body.classList.add('print-receipt');
    window.print();
  }
</script>

<svelte:head><title>Venda #{s.number} · stockpilot</title></svelte:head>
<svelte:window onafterprint={() => document.body.classList.remove('print-receipt')} />

<div class="page-head">
  <div>
    <h1>Venda #{s.number}</h1>
    <div class="sub">{formatDateTime(s.createdAt)} · operador(a) {s.cashier}</div>
  </div>
  <div class="actions">
    <a class="btn" href="/caixa/vendas">Todas as vendas</a>
    <button class="btn" onclick={print}>Imprimir comprovante (80 mm)</button>
  </div>
</div>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
{#if form?.cancelled}<div class="alert ok">Venda cancelada. Os itens voltaram ao estoque.</div>{/if}

<div class="sale-detail">
  <div class="cards no-print">
    <div class="card">
      <h2>Resumo</h2>
      <div class="stats" style="margin-top: 12px">
        <div class="stat"><span class="v">{formatMoney(s.totalCents)}</span><span class="l">Total</span></div>
        <div class="stat"><span class="v">{pay[s.paymentMethod]}</span><span class="l">Pagamento (só registrado)</span></div>
        <div class="stat"><span class="v"><span class="badge" class:err={s.status === 'cancelada'} class:ok={s.status === 'concluida'}>{s.status === 'cancelada' ? 'Cancelada' : 'Concluída'}</span></span><span class="l">Situação</span></div>
      </div>
      {#if s.status === 'cancelada'}
        <p class="muted" style="margin-top: 12px">Cancelada em {s.cancelledAt ? formatDateTime(s.cancelledAt) : ''}. Motivo: {s.cancelReason}</p>
      {/if}
    </div>
    {#if data.isOwner && s.status === 'concluida'}
      <div class="card">
        <h2>Cancelar venda</h2>
        <p class="muted small">Cada item volta ao estoque com um lançamento "cancelamento". Não dá para desfazer.</p>
        <form method="POST" action="?/cancelar" use:enhance class="row" style="margin-top: 10px">
          <label class="f grow">Motivo <input name="reason" required minlength="3" maxlength="200" placeholder="Ex.: cliente desistiu" /></label>
          <button class="btn danger">Cancelar esta venda</button>
        </form>
      </div>
    {/if}
  </div>

  <div class="receipt-col">
    <div class="receipt cut">
      <div class="r-head">
        <div class="r-store">{s.storeName}</div>
        <div>CUPOM · NÃO É DOCUMENTO FISCAL</div>
        <div>Venda #{s.number} · {formatDateTime(s.createdAt)}</div>
        {#if s.status === 'cancelada'}<div style="color: #a42a20; font-weight: 600">*** CANCELADA ***</div>{/if}
      </div>
      <ul class="r-lines">
        {#each s.items as it (it.productId)}
          <li class="r-line">
            <span class="nm">{it.name}</span><span>{formatMoney(it.lineTotalCents)}</span>
            <span class="qt">{formatQty(it.qty, it.unit)} {it.unit} × {formatMoney(it.unitPriceCents)}</span>
          </li>
        {/each}
      </ul>
      <div class="r-sum">
        <div><span>Subtotal</span><span>{formatMoney(s.subtotalCents)}</span></div>
        {#if s.discountCents > 0}<div><span>Desconto</span><span>-{formatMoney(s.discountCents)}</span></div>{/if}
        <div class="r-total"><span>TOTAL</span><span>{formatMoney(s.totalCents)}</span></div>
        <div><span>Pagamento (registrado)</span><span>{pay[s.paymentMethod]}</span></div>
        {#if s.cashReceivedCents !== null}
          <div><span>Recebido</span><span>{formatMoney(s.cashReceivedCents)}</span></div>
          <div><span>Troco</span><span>{formatMoney(s.changeCents ?? 0)}</span></div>
        {/if}
      </div>
      <div class="r-foot">Operador: {s.cashier}<br />Pagamento apenas registrado · sem valor fiscal</div>
    </div>
  </div>
</div>
