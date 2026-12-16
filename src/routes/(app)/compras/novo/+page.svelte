<script lang="ts">
  import { enhance } from '$app/forms';

  let { data, form } = $props();
</script>

<svelte:head><title>Novo pedido · stockpilot</title></svelte:head>

<div class="page-head"><div><h1>Novo pedido de compra</h1></div><div class="actions"><a class="btn" href="/compras">Cancelar</a></div></div>
{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}

{#if data.suppliers.length === 0}
  <div class="empty"><h3>Cadastre um fornecedor primeiro</h3><p><a class="btn primary" href="/compras/fornecedores">Cadastrar fornecedor</a></p></div>
{:else}
  <form method="POST" use:enhance class="card stack" style="max-width: 560px">
    <label class="f">Fornecedor
      <select name="supplierId" required>
        <option value="">Escolha…</option>
        {#each data.suppliers as s (s.id)}<option value={s.id}>{s.name} · prazo {s.leadTimeDays} dia(s)</option>{/each}
      </select>
    </label>
    <label class="f">Observação (opcional) <input name="note" maxlength="300" /></label>
    <div><button class="btn primary">Criar rascunho e adicionar itens</button></div>
  </form>
{/if}
