<script lang="ts">
  import { code128B } from '#lib/shared/barcode';
  import Barcode from './Barcode.svelte';

  const bars = code128B('STOCKPILOT');
</script>

<div class="shelf-label" aria-hidden="false">
  <div class="band"><span>Etiqueta de gôndola</span><span>Estoque · Caixa · Compras</span></div>
  <div class="body">
    <div class="nm">stockpilot</div>
    <p class="desc">Estoque e vendas para a loja do bairro.</p>
    <div class="price">
      <span class="cur">R$</span><span class="big">0</span><span class="cents">,00</span>
      <span class="per">código aberto · licença MIT</span>
    </div>
  </div>
  <div class="code">
    <Barcode {bars} label="Código de barras Code 128 com o texto STOCKPILOT" height={50} />
    <div class="mono" style="letter-spacing: 0.3em; font-size: 0.8rem">STOCKPILOT</div>
  </div>
</div>
