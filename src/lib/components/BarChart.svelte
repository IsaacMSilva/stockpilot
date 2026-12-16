<script lang="ts">
  import { formatMoney } from '#lib/shared/money';
  import { formatDayMonth } from '#lib/shared/dates';

  let { days }: { days: { day: string; count: number; totalCents: number }[] } = $props();

  const W = 760;
  const H = 220;
  const padL = 8;
  const padB = 24;
  const padT = 10;
  const max = $derived(Math.max(1, ...days.map((d) => d.totalCents)));
  const bw = $derived((W - padL * 2) / Math.max(1, days.length));
  const every = $derived(Math.ceil(days.length / 10));
</script>

<svg class="chart" viewBox="0 0 {W} {H}" role="img" aria-label="Gráfico de vendas por dia. Os valores estão na tabela abaixo.">
  {#each [0.25, 0.5, 0.75, 1] as g (g)}
    <line class="grid-line" x1={padL} x2={W - padL} y1={padT + (H - padB - padT) * (1 - g)} y2={padT + (H - padB - padT) * (1 - g)} />
  {/each}
  {#each days as d, i (d.day)}
    {@const h = ((H - padB - padT) * d.totalCents) / max}
    <rect class="bar" x={padL + i * bw + bw * 0.12} y={H - padB - h} width={Math.max(1, bw * 0.76)} height={h}>
      <title>{formatDayMonth(d.day)}: {formatMoney(d.totalCents)} em {d.count} venda(s)</title>
    </rect>
    {#if i % every === 0}
      <text x={padL + i * bw + bw / 2} y={H - 8} text-anchor="middle">{formatDayMonth(d.day)}</text>
    {/if}
  {/each}
  <text x={padL + 4} y={padT + 12} text-anchor="start">máx. {formatMoney(max)}</text>
</svg>
