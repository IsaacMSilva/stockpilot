<script lang="ts">
  import { enhance } from '$app/forms';
  import ShelfLabel from '#lib/components/ShelfLabel.svelte';

  let { data, form } = $props();
  let busy = $state(false);
</script>

<svelte:head><title>Convite · stockpilot</title></svelte:head>

<div class="auth">
  <div class="auth-hero"><ShelfLabel /></div>
  <div class="auth-form">
    {#if data.valid}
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
        <h1>Entrar na equipe</h1>
        <p class="lead">Você foi convidado(a) para a loja <strong>{data.storeName}</strong> como operador(a).</p>
        {#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
        <div class="stack">
          <label class="f">Seu nome <input name="name" autocomplete="name" required maxlength="80" value={form?.name ?? ''} /></label>
          <label class="f">E-mail <input name="email" type="email" autocomplete="username" required value={form?.email ?? ''} /></label>
          <label class="f">Senha
            <input name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="128" />
            <span class="hint">Mínimo de 10 caracteres.</span>
          </label>
          <label class="f">Repita a senha <input name="password2" type="password" autocomplete="new-password" required minlength="10" maxlength="128" /></label>
          <button class="btn primary" disabled={busy}>{busy ? 'Criando…' : 'Criar minha conta'}</button>
        </div>
      </form>
    {:else}
      <div class="box">
        <h1>Convite inválido</h1>
        <p class="lead">Este link já foi usado, foi revogado ou passou de 7 dias. Peça um novo link ao dono da loja.</p>
        <a class="btn" href="/entrar">Ir para o login</a>
      </div>
    {/if}
  </div>
</div>
