<script lang="ts">
  import type { StockState } from '#lib/server/products';

  let { onHand, minQty, state }: { onHand: number; minQty: number; state: StockState } = $props();
  // O mínimo fica na metade da barra: cheia = o dobro do mínimo (ou mais). Sem mínimo, qualquer saldo > 0 enche a barra.
  const pct = $derived(onHand <= 0 ? 0 : minQty > 0 ? Math.min(100, Math.round((onHand / (minQty * 2)) * 100)) : 100);
  const text = { ok: 'OK', baixo: 'Baixo', zerado: 'Zerado' } as const;
</script>

<div class="level {state}">
  <div class="track" role="img" aria-label="Nível de estoque: {text[state]}">
    <div class="fill" style="width: {pct}%"></div>
  </div>
  <span class="state">{text[state]}</span>
</div>
