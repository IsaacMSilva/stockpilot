<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatDateTime } from '#lib/shared/dates';

  let { data, form } = $props();
  let copied = $state(false);
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }
  const actionLabel: Record<string, string> = {
    'produto.criado': 'Produto criado',
    'produto.preco_alterado': 'Preço ou custo alterado',
    'produto.arquivado': 'Produto arquivado',
    'produto.desarquivado': 'Produto reativado',
    'produtos.importados': 'Importação de produtos',
    'venda.cancelada': 'Venda cancelada',
    'estoque.perda': 'Perda registrada',
    'convite.criado': 'Convite criado',
    'convite.revogado': 'Convite revogado',
    'operador.removido': 'Operador removido',
    'configuracoes.alteradas': 'Configurações alteradas',
    'pedido.enviado': 'Pedido enviado',
  };
</script>

<svelte:head><title>Configurações · stockpilot</title></svelte:head>

<div class="page-head"><div><h1>Configurações</h1><div class="sub">Loja, equipe e registro de atividades.</div></div></div>
{#if form?.error}<div class="alert error" role="alert">{form.error}</div>{/if}
{#if form?.ok}<div class="alert ok" role="status">{form.ok}</div>{/if}

<div class="card">
  <h2>Loja e caixa</h2>
  <form method="POST" action="?/salvar" use:enhance={() => async ({ update }) => update({ reset: false })} class="row" style="margin-top: 12px">
    <label class="f grow">Nome da loja <input name="storeName" required maxlength="80" value={data.settings.name} /></label>
    <label class="f">Desconto máximo do operador (%)
      <input name="maxDiscount" inputmode="decimal" required value={(data.settings.maxDiscountBp / 100).toString().replace('.', ',')} style="width: 160px" />
      <span class="hint">0 = operador não dá desconto</span>
    </label>
    <button class="btn primary">Salvar</button>
  </form>
</div>

<div class="card">
  <h2>Pessoas</h2>
  <div class="table-wrap" style="margin: 12px 0">
    <table class="tbl">
      <thead><tr><th>Nome</th><th>E-mail</th><th>Papel</th><th>Situação</th><th></th></tr></thead>
      <tbody>
        {#each data.people as p (p.id)}
          <tr>
            <td class="cell-name">{p.name}{p.isMe ? ' (você)' : ''}</td><td>{p.email}</td><td><span class="badge info">{p.role}</span></td>
            <td>{p.disabledAt ? 'Removido' : 'Ativo'}</td>
            <td class="right">
              {#if p.role === 'operador' && !p.disabledAt}
                <form method="POST" action="?/remover" use:enhance class="inline-form"><input type="hidden" name="id" value={p.id} /><button class="btn sm danger">Remover</button></form>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <h3>Convidar operador</h3>
  <p class="muted small">Gere um link de uso único que vale por 7 dias e envie à pessoa (o stockpilot não envia e-mails). Operadores vendem, consultam estoque, dão entrada de compras recebidas e fazem contagem; não veem custos nem mudam preços.</p>
  <form method="POST" action="?/convidar" use:enhance style="margin: 10px 0"><button class="btn">Gerar link de convite</button></form>
  {#if form?.inviteUrl}
    <div class="alert info">
      <p style="margin-bottom: 6px">Link do convite (válido até {formatDateTime(form.inviteExpires as string)}):</p>
      <div class="row"><input class="mono grow" readonly value={form.inviteUrl} onfocus={(e) => e.currentTarget.select()} aria-label="Link do convite" /><button class="btn" type="button" onclick={() => copy(form!.inviteUrl as string)}>{copied ? 'Copiado!' : 'Copiar'}</button></div>
    </div>
  {/if}
  {#if data.invites.length}
    <h3 style="margin-top: 14px">Convites ativos</h3>
    <ul style="margin: 8px 0 0; padding: 0; list-style: none">
      {#each data.invites as i (i.id)}
        <li class="row" style="align-items: center; padding: 6px 0; border-bottom: 1px solid var(--line)">
          <span>Criado em {formatDateTime(i.createdAt)} · expira em {formatDateTime(i.expiresAt)}</span>
          <form method="POST" action="?/revogar" use:enhance class="inline-form"><input type="hidden" name="id" value={i.id} /><button class="btn sm danger">Revogar</button></form>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<div class="card">
  <h2>Sessões</h2>
  <p class="muted small">Se perdeu um aparelho ou suspeita de acesso indevido, encerre todas as sessões abertas da sua conta.</p>
  <form method="POST" action="/sair?/todos" use:enhance style="margin-top: 10px"><button class="btn">Sair de todos os aparelhos</button></form>
</div>

<div class="card">
  <h2>Registro de atividades</h2>
  {#if data.audit.length === 0}<p class="muted" style="margin-top: 8px">Nada registrado ainda.</p>{:else}
    <div class="table-wrap" style="margin-top: 10px"><table class="tbl"><thead><tr><th>Quando</th><th>O que</th><th>Detalhe</th></tr></thead><tbody>
      {#each data.audit as a (a.id)}<tr><td class="nowrap">{formatDateTime(a.createdAt)}</td><td>{actionLabel[a.action] ?? a.action}</td><td class="small mono">{a.detail ?? ''}</td></tr>{/each}
    </tbody></table></div>
  {/if}
</div>
