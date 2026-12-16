<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty } from '#lib/shared/qty';

  let { form } = $props();
  let busy = $state(false);
  const enh = () => {
    busy = true;
    return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
      await update({ reset: false });
      busy = false;
    };
  };
</script>

<svelte:head><title>Importar CSV · stockpilot</title></svelte:head>

<div class="page-head">
  <div><h1>Importar produtos (CSV)</h1><div class="sub">Passo 1: enviar o arquivo e conferir a prévia. Passo 2: confirmar. Tudo ou nada.</div></div>
  <div class="actions"><a class="btn" href="/estoque">← Estoque</a><a class="btn" href="/estoque/modelo.csv" data-sveltekit-reload>Baixar modelo vazio</a></div>
</div>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
{#if form?.imported}
  <div class="alert ok" role="status">Importação concluída: {form.imported.created} produto(s) novo(s) e {form.imported.updated} atualizado(s). <a href="/estoque">Ver estoque</a></div>
{/if}

<div class="card">
  <h2>Arquivo</h2>
  <p class="muted small">Colunas: <code>sku;nome;codigo_barras;categoria;unidade;preco;custo;estoque_minimo;estoque_inicial</code>. Obrigatórias: sku, nome e preco. Aceita ; , ou tab como separador, até 1 MB e 5.000 linhas. Produtos com SKU já cadastrado são atualizados; o estoque inicial só vale para produtos novos.</p>
  <form method="POST" action="?/previa" enctype="multipart/form-data" use:enhance={enh} class="stack" style="margin-top: 12px">
    <label class="f">Arquivo .csv <input type="file" name="arquivo" accept=".csv,text/csv,text/plain" /></label>
    <details><summary class="small muted">ou cole o conteúdo</summary><textarea name="texto" rows="6" class="mono" style="margin-top: 8px"></textarea></details>
    <div><button class="btn primary" disabled={busy}>{busy ? 'Conferindo…' : 'Conferir arquivo'}</button></div>
  </form>
</div>

{#if form?.preview}
  {@const pv = form.preview}
  <div class="card">
    <h2>Prévia</h2>
    <p style="margin-top: 8px"><span class="badge ok">{pv.created} novo(s)</span> <span class="badge info">{pv.updated} atualização(ões)</span> <span class="badge" class:err={pv.errors > 0}>{pv.errors} com erro</span></p>
    <div class="table-wrap" style="margin-top: 12px">
      <table class="tbl">
        <thead><tr><th>Linha</th><th>Ação</th><th>SKU</th><th>Nome</th><th class="num">Preço</th><th class="num">Estoque inicial</th><th>Problemas</th></tr></thead>
        <tbody>
          {#each pv.rows as r (r.line)}
            <tr>
              <td class="mono">{r.line}</td>
              <td><span class="badge" class:ok={r.action === 'novo'} class:info={r.action === 'atualiza'} class:err={r.action === 'erro'}>{r.action === 'erro' ? 'Erro' : r.action === 'novo' ? 'Novo' : 'Atualiza'}</span></td>
              <td class="sku">{r.data?.sku ?? ''}</td>
              <td>{r.data?.name ?? ''}</td>
              <td class="num">{r.data ? formatMoney(r.data.priceCents) : ''}</td>
              <td class="num mono">{r.data && r.initialQty ? `${formatQty(r.initialQty, r.data.unit)} ${r.data.unit}` : ''}</td>
              <td class="small" style="color: var(--zero-text)">{r.errors.join(' ')}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if pv.errors === 0}
      <form method="POST" action="?/confirmar" use:enhance={enh} style="margin-top: 14px">
        <textarea name="csv" hidden>{form.csv}</textarea>
        <button class="btn primary" disabled={busy}>Confirmar importação de {pv.created + pv.updated} produto(s)</button>
      </form>
    {:else}
      <p class="alert error" style="margin-top: 14px">Corrija as linhas com erro na planilha e envie de novo. Nada é importado enquanto houver erro.</p>
    {/if}
  </div>
{/if}
