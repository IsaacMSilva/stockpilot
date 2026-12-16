<script lang="ts">
  import { tick, onMount } from 'svelte';
  import { formatMoney, formatMoneyPlain, lineTotal, parseMoney } from '#lib/shared/money';
  import { formatQty, isFractional, parseQty } from '#lib/shared/qty';
  import { formatDateTime } from '#lib/shared/dates';
  import type { SaleView } from '#lib/server/sales';

  let { data } = $props();

  type Hit = { id: string; sku: string; barcode: string | null; name: string; unit: string; priceCents: number; onHand: number };
  type Line = { uid: number; productId: string; sku: string; name: string; unit: string; priceCents: number; qty: number; onHand: number };
  type Method = 'dinheiro' | 'pix' | 'debito' | 'credito';

  const METHODS: { id: Method; label: string }[] = [
    { id: 'dinheiro', label: 'Dinheiro' },
    { id: 'pix', label: 'Pix' },
    { id: 'debito', label: 'Débito' },
    { id: 'credito', label: 'Crédito' },
  ];

  const newKey = () => (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '').slice(0, 40);

  let lines = $state<Line[]>([]);
  let reader = $state('');
  let hits = $state<Hit[]>([]);
  let hitSel = $state(-1);
  let hitsOpen = $state(false);
  let msg = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
  let selected = $state<number | null>(null);
  let freshUid = $state<number | null>(null);
  let phase = $state<'cart' | 'pay' | 'done'>('cart');
  let discountText = $state('');
  let method = $state<Method>('dinheiro');
  let cashText = $state('');
  let saleKey = $state(newKey());
  let submitting = $state(false);
  let sale = $state<SaleView | null>(null);
  let torn = $state(false);
  let sound = $state(false);
  let todayCount = $state(0);
  let todayTotal = $state(0);
  let uidSeq = 0;
  let readerEl: HTMLInputElement | undefined = $state();
  let cashEl: HTMLInputElement | undefined = $state();
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  onMount(() => {
    todayCount = data.today.count;
    todayTotal = data.today.totalCents;
    readerEl?.focus();
  });

  const subtotal = $derived(lines.reduce((a, l) => a + lineTotal(l.priceCents, l.qty), 0));
  const discount = $derived.by(() => {
    const t = discountText.trim();
    if (!t) return 0;
    if (t.endsWith('%')) {
      const p = Number(t.slice(0, -1).replace(',', '.'));
      return Number.isFinite(p) && p >= 0 && p <= 100 ? Math.round((subtotal * Math.round(p * 100)) / 10_000) : null;
    }
    return parseMoney(t);
  });
  const discountError = $derived.by(() => {
    if (discount === null) return 'Desconto inválido. Use 5,00 ou 5%.';
    if (discount > subtotal) return 'O desconto não pode passar do valor da venda.';
    if (data.maxDiscountBp !== null && discount * 10_000 > subtotal * data.maxDiscountBp) return `Seu limite de desconto é ${(data.maxDiscountBp / 100).toLocaleString('pt-BR')}%. Peça ao dono.`;
    return null;
  });
  const total = $derived(subtotal - (discount && !discountError ? discount : 0));
  const cash = $derived(cashText.trim() ? parseMoney(cashText) : null);
  const change = $derived(method === 'dinheiro' && cash !== null ? cash - total : null);
  const itemCount = $derived(lines.length);

  const steps = $derived([
    { done: data.onboarding.products > 0, text: 'Cadastre ou importe produtos', href: '/estoque/novo', link: 'Cadastrar' },
    { done: data.onboarding.entries > 0, text: 'Registre a primeira entrada de estoque', href: '/estoque/contagem?modo=entrada', link: 'Dar entrada' },
    { done: data.onboarding.sales > 0, text: 'Faça a primeira venda', href: '#leitura', link: 'Ler um produto' },
  ]);
  const showFirstUse = $derived(data.onboarding.sales === 0 && todayCount === 0 && lines.length === 0 && phase === 'cart');

  function beep() {
    if (!sound) return;
    try {
      const ctx = new AudioContext();
      const o = ctx.createOscillator();
      o.frequency.value = 1760;
      o.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.07);
    } catch {
      /* sem áudio: segue sem bipe */
    }
  }

  async function search(code: string): Promise<{ hits: Hit[]; exact: boolean }> {
    const res = await fetch(`/api/pdv/buscar?q=${encodeURIComponent(code)}`);
    if (!res.ok) throw new Error(res.status === 401 ? 'Sua sessão expirou. Entre de novo.' : 'Não foi possível buscar agora.');
    return res.json();
  }

  function parseReader(text: string): { qtyText: string | null; code: string } {
    const m = /^(\d+(?:[.,]\d{1,3})?)\*(.+)$/.exec(text.trim());
    return m ? { qtyText: m[1]!, code: m[2]!.trim() } : { qtyText: null, code: text.trim() };
  }

  function onReaderInput() {
    if (phase === 'done') startNew(false);
    clearTimeout(timer);
    hitSel = -1;
    const { code } = parseReader(reader);
    if (!code) {
      hits = [];
      hitsOpen = false;
      return;
    }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const r = await search(code);
        if (mine !== seq) return;
        hits = r.hits;
        hitsOpen = true;
      } catch {
        /* a leitura por Enter mostra o erro */
      }
    }, 160);
  }

  async function addHit(h: Hit, qtyText: string | null) {
    const qty = qtyText ? parseQty(qtyText, h.unit) : 1000;
    if (!qty) {
      msg = { kind: 'error', text: isFractional(h.unit) ? `Quantidade inválida para ${h.name}.` : `${h.name} é vendido por ${h.unit}: use número inteiro.` };
      return false;
    }
    const existing = lines.find((l) => l.productId === h.id);
    const wanted = (existing?.qty ?? 0) + qty;
    if (wanted > h.onHand) {
      msg = { kind: 'error', text: `Estoque insuficiente de ${h.name}: disponível ${formatQty(h.onHand, h.unit)} ${h.unit}.` };
      return false;
    }
    if (existing) {
      existing.qty = wanted;
      existing.priceCents = h.priceCents;
      existing.onHand = h.onHand;
      freshUid = null;
      await tick();
      freshUid = existing.uid;
      selected = lines.indexOf(existing);
    } else {
      const l: Line = { uid: ++uidSeq, productId: h.id, sku: h.sku, name: h.name, unit: h.unit, priceCents: h.priceCents, qty, onHand: h.onHand };
      lines.push(l);
      freshUid = l.uid;
      selected = lines.length - 1;
    }
    msg = null;
    beep();
    await tick();
    document.querySelector('.receipt')?.scrollTo({ top: 1e6 });
    return true;
  }

  // Leituras em fila: um leitor de código de barras pode mandar o próximo item antes do servidor responder.
  let queue: Promise<unknown> = Promise.resolve();

  function submitReader() {
    if (phase === 'done') startNew(false);
    const raw = reader;
    const picked = hitsOpen && hitSel >= 0 ? hits[hitSel] : undefined;
    if (!parseReader(raw).code) return;
    // Limpa o campo já: o que for digitado/lido durante a busca vai para o próximo item.
    reader = '';
    hits = [];
    hitsOpen = false;
    hitSel = -1;
    queue = queue.then(() => processReading(raw, picked));
  }

  async function processReading(raw: string, picked: Hit | undefined) {
    const { qtyText, code } = parseReader(raw);
    let hit = picked;
    const restore = () => {
      if (!reader) reader = raw;
    };
    try {
      if (!hit) {
        const r = await search(code);
        if (r.exact || r.hits.length === 1) hit = r.hits[0];
        else if (r.hits.length > 1) {
          restore();
          hits = r.hits;
          hitsOpen = true;
          hitSel = 0;
          msg = { kind: 'info', text: 'Vários produtos encontrados: use as setas e Enter.' };
          return;
        } else {
          msg = { kind: 'error', text: `Produto não encontrado: "${code}".` };
          return;
        }
      }
      if (hit && !(await addHit(hit, qtyText))) restore();
    } catch (e) {
      restore();
      msg = { kind: 'error', text: e instanceof Error ? e.message : 'Erro ao buscar o produto.' };
    }
  }

  function removeLine(i: number) {
    lines.splice(i, 1);
    selected = lines.length ? Math.min(i, lines.length - 1) : null;
    readerEl?.focus();
  }

  function readerKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      // Cancela a busca de sugestões pendente: senão ela termina depois da leitura e reabre a lista.
      clearTimeout(timer);
      seq++;
      submitReader();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      if (hitsOpen && hits.length) {
        e.preventDefault();
        hitSel = (hitSel + dir + hits.length) % hits.length;
      } else if (!reader && lines.length) {
        e.preventDefault();
        selected = selected === null ? lines.length - 1 : Math.max(0, Math.min(lines.length - 1, selected + dir));
      }
    }
  }

  function openPay() {
    if (!lines.length) {
      msg = { kind: 'info', text: 'Leia ao menos um produto antes de finalizar.' };
      return;
    }
    phase = 'pay';
    hitsOpen = false;
    tick().then(() => (method === 'dinheiro' ? cashEl : document.querySelector<HTMLInputElement>('.methods input:checked'))?.focus());
  }

  function backToCart() {
    phase = 'cart';
    readerEl?.focus();
  }

  function startNew(focus = true) {
    lines = [];
    sale = null;
    torn = false;
    phase = 'cart';
    discountText = '';
    cashText = '';
    method = 'dinheiro';
    saleKey = newKey();
    msg = null;
    selected = null;
    if (focus) {
      reader = '';
      readerEl?.focus();
    }
  }

  async function confirmSale(e?: Event) {
    e?.preventDefault();
    if (submitting || !lines.length) return;
    if (discountError) return;
    if (method === 'dinheiro' && cashText.trim() && (cash === null || cash < total)) {
      msg = { kind: 'error', text: 'O valor recebido é menor que o total.' };
      return;
    }
    submitting = true;
    msg = null;
    try {
      const res = await fetch('/api/pdv/venda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: saleKey,
          items: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
          discountCents: discount && !discountError ? discount : 0,
          paymentMethod: method,
          cashReceivedCents: method === 'dinheiro' ? (cash ?? total) : null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        msg = { kind: 'error', text: body?.error?.message ?? 'Não foi possível registrar a venda.' };
        if (res.status === 401) msg = { kind: 'error', text: 'Sua sessão expirou. Entre de novo (a venda não foi registrada).' };
        phase = 'cart';
        return;
      }
      sale = body.sale as SaleView;
      if (!sale.replayed) {
        todayCount += 1;
        todayTotal += sale.totalCents;
        data.onboarding.sales += 1;
      }
      torn = false;
      phase = 'done';
      // O "corte" do cupom: a serrilha aparece quando a venda termina.
    } catch {
      msg = { kind: 'error', text: 'Sem conexão. A venda ainda NÃO foi registrada. Tente de novo: a mesma chave evita venda duplicada.' };
    } finally {
      submitting = false;
    }
  }

  function printReceipt() {
    document.body.classList.add('print-receipt');
    window.print();
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'F4') {
      e.preventDefault();
      if (phase === 'cart') openPay();
      else if (phase === 'pay') void confirmSale();
    } else if (e.key === 'Escape') {
      if (phase === 'pay') backToCart();
      else if (phase === 'done') startNew();
      else if (hitsOpen) {
        hitsOpen = false;
        hitSel = -1;
      } else if (reader) {
        reader = '';
      } else if (selected !== null && lines[selected]) removeLine(selected);
    }
  }

  function afterPrint() {
    document.body.classList.remove('print-receipt');
  }

  const last = $derived(lines.length ? lines[lines.length - 1]! : null);
  const lastShown = $derived(selected !== null && lines[selected] ? lines[selected]! : last);
</script>

<svelte:head><title>Caixa · stockpilot</title></svelte:head>
<svelte:window onkeydown={keys} onafterprint={afterPrint} />

<div class="pdv-warning">
  <div class="card">
    <h1>Caixa em tela maior</h1>
    <p style="margin-top: 10px">O caixa foi feito para telas a partir de 1024 px de largura, com leitor de código de barras e teclado. No celular, use a consulta de estoque.</p>
    <p style="margin-top: 14px"><a class="btn primary" href="/estoque">Consultar estoque</a></p>
  </div>
</div>

<div class="pdv">
  <div class="pdv-left">
    <div class="reader" id="leitura">
      <label for="pdv-reader"><span>Leitura: código de barras, SKU ou nome</span><span>{data.storeName}</span></label>
      <input
        id="pdv-reader"
        bind:this={readerEl}
        bind:value={reader}
        oninput={onReaderInput}
        onkeydown={readerKey}
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        inputmode="text"
        placeholder="Leia ou digite…  (ex.: 3*789… para 3 unidades)"
        role="combobox"
        aria-expanded={hitsOpen}
        aria-controls="pdv-hits"
        aria-describedby="pdv-msg"
      />
      {#if hitsOpen}
        <ul class="hits" id="pdv-hits" role="listbox">
          {#each hits as h, i (h.id)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <li role="option" aria-selected={i === hitSel} onmousedown={() => { hitSel = i; submitReader(); }}>
              <span><span class="name">{h.name}</span> <span class="meta">{h.sku}</span></span>
              <span class="meta">{formatMoney(h.priceCents)} · {formatQty(h.onHand, h.unit)} {h.unit}</span>
            </li>
          {:else}
            <li class="none">Nenhum produto encontrado.</li>
          {/each}
        </ul>
      {/if}
    </div>

    <div id="pdv-msg" aria-live="polite">
      {#if msg}<div class="alert {msg.kind === 'error' ? 'error' : 'info'}" style="margin: 0" role={msg.kind === 'error' ? 'alert' : 'status'}>{msg.text}</div>{/if}
    </div>

    {#if phase !== 'pay'}
      {#if lastShown && phase === 'cart'}
        <div class="last-item" aria-live="polite">
          <div class="muted small">Último item lido · <span class="mono">{lastShown.sku}</span></div>
          <div class="nm">{lastShown.name}</div>
          <div class="pr">{formatQty(lastShown.qty, lastShown.unit)} {lastShown.unit} × {formatMoney(lastShown.priceCents)} = {formatMoney(lineTotal(lastShown.priceCents, lastShown.qty))}</div>
        </div>
      {:else if phase === 'done' && sale}
        <div class="alert ok" style="margin: 0">Venda #{sale.number} registrada{sale.replayed ? ' (envio repetido: nenhuma venda duplicada)' : ''}. O pagamento foi apenas anotado; nenhum valor foi cobrado.</div>
      {:else}
        <div class="last-item empty-state">Aguardando leitura. Passe o leitor num produto ou digite o SKU.</div>
      {/if}

      <div class="actions">
        <button class="btn primary" onclick={openPay} disabled={!lines.length || phase === 'done'}>Finalizar venda <kbd>F4</kbd></button>
        <button class="btn" onclick={() => (phase === 'done' ? startNew() : lines.length && selected !== null && removeLine(selected))} disabled={phase !== 'done' && selected === null}>
          {phase === 'done' ? 'Nova venda' : 'Remover item'} <kbd>Esc</kbd>
        </button>
        <label class="small muted" style="display: flex; gap: 6px; align-items: center; margin-left: auto">
          <input type="checkbox" bind:checked={sound} /> Bipe ao ler
        </label>
      </div>
    {:else}
      <form class="pay-panel" onsubmit={confirmSale} aria-label="Pagamento">
        <h2>Pagamento</h2>
        <div class="alert warn" style="margin: 10px 0 0">O pagamento é apenas registrado. O stockpilot não cobra ninguém e o comprovante não é documento fiscal.</div>
        <fieldset class="methods" style="border: 0; padding: 0; margin: 10px 0 14px">
          <legend class="sr-only">Forma de pagamento</legend>
          {#each METHODS as m (m.id)}
            <label><input type="radio" name="method" value={m.id} bind:group={method} />{m.label}</label>
          {/each}
        </fieldset>
        <div class="grid c2">
          <label class="f">Desconto (R$ ou %)
            <input bind:value={discountText} inputmode="decimal" placeholder="0,00" aria-invalid={discountError ? 'true' : undefined} />
            {#if data.maxDiscountBp !== null}<span class="hint">Seu limite: {(data.maxDiscountBp / 100).toLocaleString('pt-BR')}%</span>{/if}
          </label>
          {#if method === 'dinheiro'}
            <label class="f">Valor recebido (R$)
              <input bind:this={cashEl} bind:value={cashText} inputmode="decimal" placeholder={formatMoneyPlain(total)} />
            </label>
          {/if}
        </div>
        {#if discountError}<p class="field-error" role="alert">{discountError}</p>{/if}
        <div class="change-box">
          Total <strong>{formatMoney(total)}</strong>
          {#if method === 'dinheiro' && change !== null}
            · {change >= 0 ? 'Troco' : 'Falta'} <strong>{formatMoney(Math.abs(change))}</strong>
          {/if}
        </div>
        <div class="actions" style="margin-top: 14px">
          <button class="btn primary" disabled={submitting || !!discountError}>{submitting ? 'Registrando…' : 'Confirmar venda'} <kbd>F4</kbd></button>
          <button class="btn" type="button" onclick={backToCart} disabled={submitting}>Voltar <kbd>Esc</kbd></button>
        </div>
      </form>
    {/if}

    <div class="hotkeys" aria-label="Atalhos">
      <span><kbd>F2</kbd> leitura</span><span><kbd>F4</kbd> finalizar</span><span><kbd>Esc</kbd> remover item / fechar</span><span><kbd>↑</kbd><kbd>↓</kbd> escolher</span><span><kbd>3*</kbd> quantidade</span>
    </div>
    <div class="muted small">Hoje: <strong>{todayCount}</strong> venda(s) · <strong>{formatMoney(todayTotal)}</strong> · <a href="/caixa/vendas">ver vendas</a></div>
  </div>

  <div class="receipt-col">
    <div class="receipt" class:cut={phase === 'done'} class:torn aria-label="Cupom da venda" aria-live="polite">
      <div class="r-head">
        <div class="r-store">{data.storeName}</div>
        <div>CUPOM · NÃO É DOCUMENTO FISCAL</div>
        {#if phase === 'done' && sale}<div>Venda #{sale.number} · {formatDateTime(sale.createdAt)}</div>{/if}
      </div>

      {#if phase === 'done' && sale}
        <ul class="r-lines">
          {#each sale.items as it (it.productId)}
            <li class="r-line">
              <span class="nm">{it.name}</span><span>{formatMoney(it.lineTotalCents)}</span>
              <span class="qt">{formatQty(it.qty, it.unit)} {it.unit} × {formatMoney(it.unitPriceCents)}</span>
            </li>
          {/each}
        </ul>
        <div class="r-sum">
          <div><span>Subtotal</span><span>{formatMoney(sale.subtotalCents)}</span></div>
          {#if sale.discountCents > 0}<div><span>Desconto</span><span>-{formatMoney(sale.discountCents)}</span></div>{/if}
          <div class="r-total"><span>TOTAL</span><span>{formatMoney(sale.totalCents)}</span></div>
          <div><span>Pagamento (registrado)</span><span>{METHODS.find((m) => m.id === sale!.paymentMethod)?.label}</span></div>
          {#if sale.cashReceivedCents !== null}
            <div><span>Recebido</span><span>{formatMoney(sale.cashReceivedCents)}</span></div>
            <div><span>Troco</span><span>{formatMoney(sale.changeCents ?? 0)}</span></div>
          {/if}
        </div>
        <div class="r-foot">Operador: {sale.cashier}<br />Pagamento apenas registrado · sem valor fiscal</div>
      {:else if showFirstUse}
        <p class="blank">Cupom em branco. Para começar:</p>
        <ul class="steps">
          {#each steps as s (s.text)}
            <li class:done={s.done}>{s.done ? '[x]' : '[ ]'} {s.text}{#if !s.done}&nbsp;→ <a href={s.href}>{s.link}</a>{/if}</li>
          {/each}
        </ul>
        {#if data.onboarding.products === 0}
          <p class="small blank" style="margin-top: 10px">Dica: baixe o modelo de planilha em <a href="/estoque/importar">Importar CSV</a>.</p>
        {/if}
      {:else if !lines.length}
        <p class="blank">Aguardando o primeiro item…</p>
      {:else}
        <ul class="r-lines">
          {#each lines as l, i (l.uid)}
            <li class="r-line" class:fresh={l.uid === freshUid} class:sel={i === selected}>
              <span class="nm">{l.name}</span>
              <span>{formatMoney(lineTotal(l.priceCents, l.qty))} <button class="x" onclick={() => removeLine(i)} aria-label="Remover {l.name}">×</button></span>
              <span class="qt">{formatQty(l.qty, l.unit)} {l.unit} × {formatMoney(l.priceCents)} · {l.sku}</span>
            </li>
          {/each}
        </ul>
        <div class="r-sum">
          <div><span>{itemCount} item(ns)</span><span>{formatMoney(subtotal)}</span></div>
          {#if phase === 'pay' && discount && !discountError}<div><span>Desconto</span><span>-{formatMoney(discount)}</span></div>{/if}
          <div class="r-total"><span>TOTAL</span><span>{formatMoney(phase === 'pay' ? total : subtotal)}</span></div>
        </div>
        <div class="r-foot">Pagamento apenas registrado · sem valor fiscal</div>
      {/if}
    </div>
    {#if phase === 'done' && sale}
      <div class="after-sale">
        <button class="btn" onclick={printReceipt}>Imprimir comprovante (80 mm)</button>
        <a class="btn" href="/caixa/venda/{sale.id}">Abrir venda</a>
        <button class="btn primary" onclick={() => startNew()}>Nova venda</button>
      </div>
    {/if}
  </div>
</div>
