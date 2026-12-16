<script lang="ts">
  import { enhance } from '$app/forms';
  import ShelfLabel from '#lib/components/ShelfLabel.svelte';

  let { data, form } = $props();
  let busy = $state(false);
</script>

<svelte:head><title>Entrar · stockpilot</title></svelte:head>

<div class="auth">
  <div class="auth-hero"><ShelfLabel /></div>
  <div class="auth-form">
    <form
      method="POST"
      use:enhance={() => {
        busy = true;
        return async ({ update }) => {
          await update({ reset: false });
          busy = false;
        };
      }}
    >
      <h1>Entrar</h1>
      <p class="lead">Acesse o caixa e o estoque da sua loja.</p>
      {#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
      <div class="stack">
        <input type="hidden" name="voltar" value={data.voltar} />
        <label class="f">E-mail
          <input name="email" type="email" autocomplete="username" required value={form?.email ?? ''} />
        </label>
        <label class="f">Senha
          <input name="password" type="password" autocomplete="current-password" required />
        </label>
        <button class="btn primary" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </div>
      <p class="muted" style="margin-top: 18px">Ainda não tem conta? <a href="/cadastro">Cadastre sua loja</a>.</p>
      <p class="note-fiscal" style="margin-top: 14px">Os pagamentos no stockpilot são apenas registrados: nenhum valor é cobrado, e o comprovante não é documento fiscal.</p>
    </form>
  </div>
</div>
