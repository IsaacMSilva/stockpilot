<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import BrandMark from '#lib/components/BrandMark.svelte';
  import { formatMoney } from '#lib/shared/money';

  let { data, children } = $props();

  const items = $derived(
    [
      { href: '/caixa', label: 'Caixa' },
      { href: '/estoque', label: 'Estoque' },
      { href: '/compras', label: 'Compras' },
      { href: '/relatorios', label: 'Relatórios' },
      ...(data.user.role === 'dono' ? [{ href: '/configuracoes', label: 'Configurações' }] : []),
    ],
  );
  const current = (href: string) => page.url.pathname === href || page.url.pathname.startsWith(href + '/');

  // ----- campo global "Procurar produto (F2)" -----
  type Hit = { id: string; sku: string; name: string; priceCents: number; unit: string; onHand: number };
  let q = $state('');
  let hits = $state<Hit[]>([]);
  let open = $state(false);
  let sel = $state(-1);
  let input: HTMLInputElement | undefined = $state();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  function onInput() {
    clearTimeout(timer);
    sel = -1;
    if (!q.trim()) {
      hits = [];
      open = false;
      return;
    }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const res = await fetch(`/api/busca?q=${encodeURIComponent(q.trim())}`);
        if (!res.ok || mine !== seq) return;
        hits = (await res.json()).hits;
        open = true;
      } catch {
        /* sem rede: mantém a lista anterior */
      }
    }, 160);
  }
  function choose(h: Hit) {
    open = false;
    q = '';
    hits = [];
    void goto(`/estoque/${h.id}`);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sel = Math.min(hits.length - 1, sel + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(0, sel - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const h = hits[sel >= 0 ? sel : 0];
      if (h) choose(h);
    } else if (e.key === 'Escape') {
      open = false;
      input?.blur();
    }
  }
  function globalKeys(e: KeyboardEvent) {
    if (e.key === 'F2') {
      e.preventDefault();
      // No caixa o F2 volta para o campo de leitura; nas outras telas abre a busca global.
      const reader = document.getElementById('pdv-reader');
      (reader ?? input)?.focus();
      (reader as HTMLInputElement | null)?.select();
    }
  }
</script>

<svelte:window onkeydown={globalKeys} />

<a class="skip" href="#conteudo">Ir para o conteúdo</a>
<header class="topbar no-print">
  <a class="brand" href="/caixa"><BrandMark /> stockpilot</a>
  <nav class="nav" aria-label="Seções">
    {#each items as it (it.href)}
      <a href={it.href} aria-current={current(it.href) ? 'page' : undefined}>{it.label}</a>
    {/each}
  </nav>
  <div class="gsearch">
    <input
      bind:this={input}
      bind:value={q}
      oninput={onInput}
      onkeydown={onKey}
      onblur={() => setTimeout(() => (open = false), 150)}
      onfocus={() => hits.length && (open = true)}
      type="search"
      placeholder="Procurar produto"
      aria-label="Procurar produto por SKU, código de barras ou nome (atalho F2)"
      autocomplete="off"
      role="combobox"
      aria-expanded={open}
      aria-controls="gsearch-list"
    />
    <kbd>F2</kbd>
    {#if open}
      <ul class="hits" id="gsearch-list" role="listbox">
        {#each hits as h, i (h.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li role="option" aria-selected={i === sel} onmousedown={() => choose(h)}>
            <span><span class="name">{h.name}</span> <span class="meta">{h.sku}</span></span>
            <span class="meta">{formatMoney(h.priceCents)}</span>
          </li>
        {:else}
          <li class="none">Nenhum produto encontrado.</li>
        {/each}
      </ul>
    {/if}
  </div>
  <div class="who">
    <span>{data.user.name}</span>
    <span class="role">{data.user.role}</span>
    <form method="POST" action="/sair?/sair" use:enhance><button>Sair</button></form>
  </div>
</header>
<main class="page" id="conteudo">
  {@render children()}
</main>
