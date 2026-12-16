<script lang="ts">
  import { page } from '$app/state';
</script>

<svelte:head><title>{page.status} · stockpilot</title></svelte:head>

<main class="page" style="max-width: 560px; margin-top: 10vh">
  <div class="card">
    <h1>{page.status === 404 ? 'Não encontrado' : page.status === 403 ? 'Sem permissão' : 'Algo deu errado'}</h1>
    <p style="margin-top: 10px">{page.error?.message ?? 'Tente de novo.'}</p>
    {#if page.error?.id}<p class="muted small">Código para suporte: <span class="mono">{page.error.id.slice(0, 8)}</span></p>{/if}
    <p style="margin-top: 14px"><a class="btn primary" href="/caixa">Voltar ao caixa</a></p>
  </div>
</main>
