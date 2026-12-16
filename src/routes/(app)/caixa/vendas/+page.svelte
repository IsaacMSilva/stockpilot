<script lang="ts">
  import { formatDateTime } from '#lib/shared/dates';
  import { formatMoney } from '#lib/shared/money';

  let { data } = $props();
  const pay: Record<string, string> = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Débito', credito: 'Crédito' };
  const qs = (page: number) => {
    const p = new URLSearchParams();
    if (data.filters.from) p.set('de', data.filters.from);
    if (data.filters.to) p.set('ate', data.filters.to);
    if (data.filters.status) p.set('situacao', data.filters.status);
    p.set('pagina', String(page));
    return '?' + p;
  };
</script>

<svelte:head><title>Vendas · stockpilot</title></svelte:head>

<div class="page-head">
  <div>
    <h1>Vendas</h1>
    <div class="sub">Histórico de vendas registradas. Pagamentos são apenas anotados.</div>
  </div>
  <div class="actions"><a class="btn primary" href="/caixa">Voltar ao caixa</a></div>
</div>

<form method="GET" class="row card" style="margin-bottom: 14px">
  <label class="f">De <input type="date" name="de" value={data.filters.from} /></label>
  <label class="f">Até <input type="date" name="ate" value={data.filters.to} /></label>
  <label class="f">Situação
    <select name="situacao">
      <option value="" selected={data.filters.status === ''}>Todas</option>
      <option value="concluida" selected={data.filters.status === 'concluida'}>Concluídas</option>
      <option value="cancelada" selected={data.filters.status === 'cancelada'}>Canceladas</option>
    </select>
  </label>
  <button class="btn">Filtrar</button>
</form>

{#if data.rows.length === 0}
  <div class="empty"><h3>Nenhuma venda encontrada</h3><p>As vendas feitas no caixa aparecem aqui.</p></div>
{:else}
  <div class="table-wrap">
    <table class="tbl">
      <thead><tr><th>Nº</th><th>Data</th><th>Operador</th><th>Pagamento (registrado)</th><th class="num">Total</th><th>Situação</th><th></th></tr></thead>
      <tbody>
        {#each data.rows as s (s.id)}
          <tr>
            <td class="mono">#{s.number}</td>
            <td>{formatDateTime(s.createdAt)}</td>
            <td>{s.cashier}</td>
            <td>{pay[s.paymentMethod]}</td>
            <td class="num">{formatMoney(s.totalCents)}</td>
            <td><span class="badge" class:err={s.status === 'cancelada'} class:ok={s.status === 'concluida'}>{s.status === 'cancelada' ? 'Cancelada' : 'Concluída'}</span></td>
            <td class="right"><a href="/caixa/venda/{s.id}">Abrir</a></td>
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
