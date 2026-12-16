<script lang="ts">
  import { enhance } from '$app/forms';
  import ShelfLabel from '#lib/components/ShelfLabel.svelte';

  let { form } = $props();
  let busy = $state(false);
</script>

<svelte:head><title>Cadastrar loja · stockpilot</title></svelte:head>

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
      <h1>Cadastrar loja</h1>
      <p class="lead">Você será o dono da loja e poderá convidar operadores depois.</p>
      {#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
      <div class="stack">
        <label class="f">Seu nome
          <input name="name" autocomplete="name" required maxlength="80" value={form?.name ?? ''} />
        </label>
        <label class="f">Nome da loja
          <input name="storeName" autocomplete="organization" required maxlength="80" value={form?.storeName ?? ''} />
        </label>
        <label class="f">E-mail
          <input name="email" type="email" autocomplete="username" required value={form?.email ?? ''} />
        </label>
        <label class="f">Senha
          <input name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="128" />
          <span class="hint">Mínimo de 10 caracteres.</span>
        </label>
        <label class="f">Repita a senha
          <input name="password2" type="password" autocomplete="new-password" required minlength="10" maxlength="128" />
        </label>
        <!-- Campo-armadilha para robôs: pessoas não veem nem preenchem. -->
        <div class="hp" aria-hidden="true"><label>Site <input name="website" tabindex="-1" autocomplete="off" /></label></div>
        <button class="btn primary" disabled={busy}>{busy ? 'Criando…' : 'Criar conta'}</button>
      </div>
      <p class="muted" style="margin-top: 18px">Já tem conta? <a href="/entrar">Entrar</a>.</p>
    </form>
  </div>
</div>
