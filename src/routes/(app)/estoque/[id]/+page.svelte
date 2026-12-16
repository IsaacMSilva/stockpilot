<script lang="ts">
  import { enhance } from '$app/forms';
  import Barcode from '#lib/components/Barcode.svelte';
  import LevelBar from '#lib/components/LevelBar.svelte';
  import ProductForm from '#lib/components/ProductForm.svelte';
  import { barcodeFor } from '#lib/shared/barcode';
  import { formatDateTime } from '#lib/shared/dates';
  import { formatMoney } from '#lib/shared/money';
  import { formatQty } from '#lib/shared/qty';

  let { data, form } = $props();
  const p = $derived(data.product);
  const code = $derived(barcodeFor({ barcode: p.barcode, sku: p.sku }));
  const typeLabel: Record<string, string> = { compra: 'Compra', venda: 'Venda', ajuste: 'Ajuste', perda: 'Perda', cancelamento: 'Cancelamento' };
  const enh = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
</script>

<svelte:head><title>{p.name} · stockpilot</title></svelte:head>

<div class="page-head">
  <div>
    <h1>{p.name}</h1>
    <div class="sub"><span class="sku">{p.sku}</span>{p.category ? ` · ${p.category}` : ''} {#if p.archived}<span class="badge">Arquivado</span>{/if}</div>
  </div>
  <div class="actions"><a class="btn" href="/estoque">← Estoque</a></div>
</div>

{#if data.created}<div class="alert ok">Produto criado.</div>{/if}
{#if form?.ok}<div class="alert ok" role="status">{form.ok}</div>{/if}
{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}

<div class="grid c2" style="align-items: start; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr)">
  <div class="cards">
    <div class="card">
      <h2>Situação do estoque</h2>
      <div class="stats" style="margin: 12px 0">
        <div class="stat"><span class="v mono">{formatQty(p.onHand, p.unit)} {p.unit}</span><span class="l">Saldo</span></div>
        <div class="stat"><span class="v mono">{formatQty(p.minQty, p.unit)} {p.unit}</span><span class="l">Mínimo</span></div>
        <div class="stat"><span class="v">{formatMoney(p.priceCents)}</span><span class="l">Preço</span></div>
        {#if data.isOwner}<div class="stat"><span class="v">{formatMoney(p.costCents ?? 0)}</span><span class="l">Custo médio</span></div>{/if}
      </div>
      <LevelBar onHand={p.onHand} minQty={p.minQty} state={p.state} />
    </div>

    <div class="card">
      <h2>Lançar movimentação</h2>
      <div class="grid c2" style="margin-top: 12px; align-items: start">
        <form method="POST" action="?/entrada" use:enhance={enh} class="stack">
          <h3>Entrada de mercadoria</h3>
          <label class="f">Quantidade ({p.unit}) <input name="qty" inputmode="decimal" required class="mono" /></label>
          {#if data.isOwner}<label class="f">Custo unitário (R$, opcional) <input name="cost" inputmode="decimal" class="mono" /><span class="hint">Se informar, o custo médio é recalculado.</span></label>{/if}
          <label class="f">Observação <input name="reason" maxlength="200" /></label>
          <button class="btn">Registrar entrada</button>
        </form>
        <form method="POST" action="?/contagem" use:enhance={enh} class="stack">
          <h3>Contagem de inventário</h3>
          <label class="f">Quantidade contada ({p.unit}) <input name="counted" inputmode="decimal" required class="mono" /><span class="hint">O sistema grava só a diferença como "ajuste".</span></label>
          <label class="f">Motivo <input name="reason" maxlength="200" placeholder="Contagem de inventário" /></label>
          <button class="btn">Registrar contagem</button>
        </form>
      </div>
      {#if data.isOwner}
        <form method="POST" action="?/perda" use:enhance={enh} class="row" style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line)">
          <label class="f">Perda ({p.unit}) <input name="qty" inputmode="decimal" required class="mono" style="width: 120px" /></label>
          <label class="f grow">Motivo (obrigatório) <input name="reason" required maxlength="200" placeholder="Quebra, vencimento…" /></label>
          <button class="btn danger">Registrar perda</button>
        </form>
      {/if}
    </div>

    <div class="card">
      <h2>Últimas movimentações</h2>
      {#if data.movements.length === 0}
        <p class="muted" style="margin-top: 8px">Nenhuma movimentação ainda.</p>
      {:else}
        <div class="table-wrap" style="margin-top: 10px">
          <table class="tbl">
            <thead><tr><th>Data</th><th>Tipo</th><th class="num">Qtd</th><th class="num">Saldo</th><th>Pessoa</th><th>Motivo</th></tr></thead>
            <tbody>
              {#each data.movements as m (m.id)}
                <tr>
                  <td class="nowrap">{formatDateTime(m.createdAt)}</td>
                  <td><span class="badge">{typeLabel[m.type]}</span></td>
                  <td class="num mono">{m.qty > 0 ? '+' : ''}{formatQty(m.qty, p.unit)}</td>
                  <td class="num mono">{formatQty(m.balanceAfter, p.unit)}</td>
                  <td>{m.userName}</td>
                  <td class="small">{m.reason ?? ''}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p style="margin-top: 8px"><a href="/estoque/movimentos?produto={p.id}">Ver todas →</a></p>
      {/if}
    </div>
  </div>

  <div class="cards">
    {#if code}
      <div class="card">
        <h2>Código de barras</h2>
        <div style="background: #fff; padding: 8px; border-radius: 4px; margin-top: 10px; max-width: 320px">
          <Barcode bars={code.bars} label="Código {code.text}" height={56} />
          <div class="mono small" style="text-align: center; color: #000">{code.text}</div>
        </div>
        <p class="muted small" style="margin-top: 8px">{code.kind === 'ean13' ? 'EAN-13 do produto.' : 'Code 128 gerado a partir do SKU (o produto não tem EAN-13).'}</p>
      </div>
    {/if}
    {#if data.isOwner}
      <form method="POST" action="?/salvar" use:enhance={enh} class="card">
        <h2>Editar produto</h2>
        <div style="margin-top: 12px">
          <ProductForm values={form?.action === 'salvar' && form?.values ? form.values : data.values} errors={form?.action === 'salvar' && form?.errors ? form.errors : {}} suppliers={data.suppliers} />
        </div>
        <div class="actions" style="margin-top: 14px"><button class="btn primary">Salvar alterações</button></div>
      </form>
      <div class="card">
        <h2>{p.archived ? 'Reativar' : 'Arquivar'}</h2>
        <p class="muted small">Produtos com movimentações não são excluídos: ao arquivar, somem do caixa e das listas, e o histórico permanece.</p>
        <form method="POST" action={p.archived ? '?/desarquivar' : '?/arquivar'} use:enhance style="margin-top: 10px">
          <button class="btn" class:danger={!p.archived}>{p.archived ? 'Reativar produto' : 'Arquivar produto'}</button>
        </form>
      </div>
    {/if}
  </div>
</div>
