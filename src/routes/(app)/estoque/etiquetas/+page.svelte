<script lang="ts">
  import Barcode from '#lib/components/Barcode.svelte';
  import { barcodeFor } from '#lib/shared/barcode';
  import { formatMoney } from '#lib/shared/money';

  let { data } = $props();
  type Item = { id: string; name: string; sku: string; barcode: string | null; priceCents: number; unit: string; copies: number };
  let selected = $state<Item[]>([]);

  function add(h: (typeof data.hits)[number]) {
    const ex = selected.find((s) => s.id === h.id);
    if (ex) ex.copies = Math.min(200, ex.copies + 1);
    else selected.push({ id: h.id, name: h.name, sku: h.sku, barcode: h.barcode, priceCents: h.priceCents, unit: h.unit, copies: 1 });
  }
  const labels = $derived(selected.flatMap((s) => Array.from({ length: Math.max(0, Math.min(200, s.copies)) }, (_, i) => ({ key: `${s.id}-${i}`, item: s, code: barcodeFor({ barcode: s.barcode, sku: s.sku }) }))));
  const total = $derived(labels.length);

  function print() {
    document.body.classList.add('print-labels');
    window.print();
  }
</script>

<svelte:head><title>Etiquetas · stockpilot</title></svelte:head>
<svelte:window onafterprint={() => document.body.classList.remove('print-labels')} />

<div class="page-head">
  <div><h1>Etiquetas de gôndola</h1><div class="sub">Escolha os produtos e as cópias. O código de barras é gerado aqui mesmo (EAN-13 do produto ou Code 128 do SKU).</div></div>
  <div class="actions"><a class="btn" href="/estoque">← Estoque</a><button class="btn primary" onclick={print} disabled={total === 0}>Imprimir folha A4 ({total})</button></div>
</div>

<div class="labels-ui grid c2" style="align-items: start; margin-bottom: 18px">
  <div class="card">
    <h2>Procurar produto</h2>
    <form method="GET" class="row" style="margin: 10px 0" data-sveltekit-keepfocus>
      <label class="f grow">Nome, SKU ou código <input type="search" name="q" value={data.q} /></label>
      <button class="btn">Procurar</button>
    </form>
    {#if data.hits.length === 0}
      <p class="muted">Nenhum produto encontrado.</p>
    {:else}
      <ul class="hits" style="box-shadow: none; max-height: 320px">
        {#each data.hits as h (h.id)}
          <li><span><span class="name">{h.name}</span> <span class="meta">{h.sku}</span></span><button class="btn sm" onclick={() => add(h)}>+ {formatMoney(h.priceCents)}</button></li>
        {/each}
      </ul>
    {/if}
  </div>
  <div class="card">
    <h2>Na folha</h2>
    {#if selected.length === 0}
      <p class="muted" style="margin-top: 8px">Adicione produtos ao lado.</p>
    {:else}
      <table class="tbl" style="margin-top: 8px">
        <thead><tr><th>Produto</th><th class="num">Cópias</th><th></th></tr></thead>
        <tbody>
          {#each selected as s, i (s.id)}
            <tr>
              <td>{s.name}<div class="sku">{s.sku}</div></td>
              <td class="num"><input type="number" min="1" max="200" bind:value={s.copies} style="width: 80px" aria-label="Cópias de {s.name}" /></td>
              <td class="right"><button class="btn sm" onclick={() => selected.splice(i, 1)}>Tirar</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
</div>

{#if total > 0}
  <h2 class="no-print" style="margin-bottom: 8px">Pré-visualização da folha</h2>
  <div class="label-sheet">
    {#each labels as l (l.key)}
      <div class="glabel">
        <div class="n">{l.item.name}</div>
        <div class="p">{formatMoney(l.item.priceCents)}<span style="font-size: 8pt; font-weight: 600"> /{l.item.unit}</span></div>
        <div>
          {#if l.code}
            <Barcode bars={l.code.bars} label="Código {l.code.text}" height={40} quiet={6} />
            <div class="bt">{l.code.text}</div>
          {:else}
            <div class="bt">SKU {l.item.sku}</div>
          {/if}
        </div>
      </div>
    {/each}
  </div>
{/if}
