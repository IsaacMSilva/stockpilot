<script lang="ts">
  import { enhance } from '$app/forms';

  let { data, form } = $props();
</script>

<svelte:head><title>Fornecedores · stockpilot</title></svelte:head>

<div class="page-head"><div><h1>Fornecedores</h1><div class="sub">O prazo de entrega alimenta a sugestão de reposição.</div></div><div class="actions"><a class="btn" href="/compras">← Compras</a></div></div>
{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
{#if form?.ok}<div class="alert ok" role="status">{form.ok}</div>{/if}

<div class="card" style="margin-bottom: 16px">
  <h2>Novo fornecedor</h2>
  <form method="POST" action="?/criar" use:enhance={() => async ({ update }) => update({ reset: true })} class="row" style="margin-top: 10px">
    <label class="f grow">Nome <input name="name" required maxlength="100" /></label>
    <label class="f">Prazo de entrega (dias) <input name="leadTimeDays" type="number" min="0" max="365" required value="3" style="width: 120px" /></label>
    <label class="f grow">Contato (opcional) <input name="contact" maxlength="200" placeholder="Telefone, e-mail ou representante" /></label>
    <button class="btn primary">Cadastrar</button>
  </form>
</div>

{#if data.suppliers.length === 0}
  <div class="empty"><h3>Nenhum fornecedor ainda</h3></div>
{:else}
  <div class="table-wrap">
    <table class="tbl">
      <thead><tr><th>Nome</th><th>Prazo (dias)</th><th>Contato</th><th></th></tr></thead>
      <tbody>
        {#each data.suppliers as s (s.id)}
          <tr>
            <td colspan="3">
              <form method="POST" action="?/salvar" use:enhance={() => async ({ update }) => update({ reset: false })} class="row" style="align-items: center">
                <input type="hidden" name="id" value={s.id} />
                <input name="name" value={s.name} required maxlength="100" aria-label="Nome" style="flex: 1 1 200px" />
                <input name="leadTimeDays" type="number" min="0" max="365" value={s.leadTimeDays} aria-label="Prazo em dias" style="width: 90px" />
                <input name="contact" value={s.contact ?? ''} maxlength="200" aria-label="Contato" style="flex: 1 1 200px" />
                <button class="btn sm">Salvar</button>
                {#if s.archived}<span class="badge">Arquivado</span>{/if}
              </form>
            </td>
            <td class="right">
              <form method="POST" action="?/arquivar" use:enhance class="inline-form">
                <input type="hidden" name="id" value={s.id} /><input type="hidden" name="archive" value={s.archived ? '0' : '1'} />
                <button class="btn sm">{s.archived ? 'Reativar' : 'Arquivar'}</button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
