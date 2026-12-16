<script lang="ts">
  import { enhance } from '$app/forms';
  import ProductForm from '#lib/components/ProductForm.svelte';

  let { data, form } = $props();
</script>

<svelte:head><title>Novo produto · stockpilot</title></svelte:head>

<div class="page-head">
  <div><h1>Novo produto</h1><div class="sub">Em lote? Use <a href="/estoque/importar">Importar CSV</a>.</div></div>
  <div class="actions"><a class="btn" href="/estoque">Cancelar</a></div>
</div>

{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
<form method="POST" use:enhance={() => async ({ update }) => update({ reset: false })} class="card">
  <ProductForm values={form?.values ?? {}} errors={form?.errors ?? {}} suppliers={data.suppliers} isNew />
  <div class="actions" style="margin-top: 16px"><button class="btn primary">Salvar produto</button></div>
</form>
