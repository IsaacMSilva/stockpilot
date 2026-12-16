<script lang="ts">
  import type { Bars } from '#lib/shared/barcode';

  let { bars, label = 'Código de barras', quiet = 10, height = 60 }: { bars: Bars; label?: string; quiet?: number; height?: number } = $props();
  const w = $derived(bars.width + quiet * 2);
</script>

<svg viewBox="0 0 {w} {height}" role="img" aria-label={label} preserveAspectRatio="none" shape-rendering="crispEdges">
  <rect width={w} height={height} fill="#fff" />
  {#each bars.bars as b (b.x)}
    <rect x={b.x + quiet} y="0" width={b.w} {height} fill="#000" />
  {/each}
</svg>
