# stockpilot

Sistema de gerenciamento de estoque e vendas para lojas pequenas: caixa com leitor de código de barras, estoque como livro-razão, compras com reposição sugerida, etiquetas de gôndola e relatórios.

Projeto de portfólio de **Isaac Mangelli Silva**.

**Ver online:** https://stockpilot-xi-plum.vercel.app (cadastre a sua loja; ela começa vazia)

> **Aviso:** os pagamentos são **apenas registrados** (a forma de pagamento é anotada na venda). O stockpilot não cobra ninguém, e o comprovante **não é documento fiscal**.

![Caixa com o cupom ao vivo](docs/caixa.jpg)

## Funcionalidades

- **Contas e loja:** cadastro cria a pessoa e a loja; login, logout e "sair de todos os aparelhos". Papéis `dono` e `operador`; o dono convida por **link de uso único** (7 dias, sem e-mail).
- **Produtos:** SKU único por loja, EAN-13 com dígito verificador, categoria, unidade (`un`, `kg`, `cx`), preço, custo médio e estoque mínimo. Produto com movimentação é arquivado, nunca excluído. **Importar CSV** (modelo vazio, prévia com erros por linha, tudo ou nada) e **exportar CSV** (com proteção contra injeção de fórmula).
- **Estoque como livro-razão:** tabela só de inserção (`compra`, `venda`, `ajuste`, `perda`, `cancelamento`), contagem de inventário que gera o ajuste da diferença e histórico filtrável.
- **Compras:** fornecedores com prazo, pedidos `rascunho → enviado → recebido` (recebimento parcial), custo médio ponderado e **sugestão de reposição** com a fórmula na tela.
- **Caixa (PDV):** leitura sempre focada (leitor, SKU ou nome), `3*código` para quantidade, `F2`/`F4`/`Esc`, desconto limitado para operadores, cupom ao vivo, comprovante de 80 mm, cancelamento (só dono).
- **Etiquetas A4** com código de barras gerado no próprio código (EAN-13 ou Code 128 B, SVG).
- **Relatórios:** vendas por dia (gráfico SVG próprio), mais vendidos, curva ABC, margem, valor do estoque, parados e abaixo do mínimo; export CSV; dia no fuso `America/Sao_Paulo`.

| Estoque | Etiquetas | Relatórios |
| --- | --- | --- |
| ![Estoque](docs/estoque.jpg) | ![Etiquetas](docs/etiquetas.jpg) | ![Relatórios](docs/relatorios.jpg) |

| Entrar |
| --- |
| ![Tela de entrada com a etiqueta de gôndola](docs/entrar.jpg) |

As capturas foram feitas numa loja de teste local, com produtos cadastrados à mão para mostrar as telas; o app não vem com dados prontos.

## Como funciona por dentro

- **Dinheiro em centavos inteiros** e quantidades em milésimos inteiros (1000 = 1 un; `un`/`cx` só aceitam múltiplos de 1000; `kg` até 3 casas). Nunca float.
- **Livro-razão:** `products.on_hand` só muda em `postMovement`, junto com o lançamento, na mesma transação. Um gatilho no Postgres recusa `UPDATE`/`DELETE` em `stock_movements`.
- **Saída atômica:** `UPDATE ... SET on_hand = on_hand - q WHERE id = $1 AND store_id = $2 AND on_hand >= q RETURNING ...`. Duas vendas do último item: só uma passa. A venda inteira falha dizendo qual item faltou. Preço e custo vêm desse mesmo `UPDATE`, nunca do navegador.
- **Idempotência da venda:** o navegador gera uma chave; a loja é travada (`FOR UPDATE`) e a chave é conferida (`unique (store_id, idempotency_key)`): repetir o envio devolve a mesma venda.
- **Custo médio ponderado:** calculado no SQL ao receber compras: `(saldo × custo + q × custo novo) / (saldo + q)`.
- **Recebimento sem duplicar:** `qty_received = qty_received + q ... WHERE qty_received + q <= qty_ordered`; receber duas vezes estoura o pedido e é recusado.
- **Reposição:** `⌈ média diária (30 d) × prazo + mínimo − estoque − pedido em aberto ⌉`, mostrada só se > 0.
- **Tudo filtrado por `store_id`**; recurso de outra loja devolve 404. Papéis checados no servidor.

## Stack

SvelteKit 3 + Svelte 5 (runes), TypeScript estrito, Drizzle ORM, Postgres (`pg`/Neon) com PGlite em dev e testes, zod 4, pino, CSS próprio, Vitest. Fontes Archivo (largura variável) e IBM Plex Mono, servidas localmente. Adapter: Vercel quando `VERCEL` existe, Node (Docker) caso contrário.

> O briefing previa SvelteKit 2; a 2.x (última: 2.70) tem avisos de segurança altos no `npm audit` corrigidos só na 3.x, então o projeto usa a 3.5.

## Pastas

```
src/lib/shared   dinheiro, quantidades, códigos de barras, CSV, datas, ABC, reposição (usado no servidor e no navegador)
src/lib/server   banco, schema, serviços (estoque, vendas, compras, relatórios, pessoas, auth)
src/routes       páginas, form actions e endpoints
drizzle          migrações SQL versionadas
tests            Vitest (PGlite em memória)
```

## Como rodar

```
npm.cmd install
npm.cmd run dev        # http://localhost:5173 (PGlite em ./data/pg)
```

Nenhum dado de exemplo é carregado: o primeiro uso parte do zero (cadastre produtos ou importe um CSV).

### Docker

```
cp .env.example .env   # defina POSTGRES_PASSWORD, ORIGIN, COOKIE_SECURE
docker compose up --build
```

### Vercel + Neon

Crie o banco no Neon, defina `DATABASE_URL` nas variáveis do projeto da Vercel e faça o deploy. Sem `DATABASE_URL` na Vercel a aplicação falha com mensagem clara. As migrações rodam na primeira requisição, com `pg_advisory_xact_lock`.

## Variáveis

Veja `.env.example` (`DATABASE_URL`, `DATABASE_PATH`, `APP_ORIGINS`, `ORIGIN`, `COOKIE_SECURE`, `SESSION_DAYS`, limites de abuso, `LOG_LEVEL`).

## Scripts

`dev`, `build`, `start`, `check` (svelte-check), `test`, `db:generate`.

## Rotas

Páginas: `/entrar`, `/cadastro`, `/convite/:token`, `/caixa`, `/caixa/vendas`, `/caixa/venda/:id`, `/estoque` (`/novo`, `/:id`, `/importar`, `/movimentos`, `/contagem`, `/etiquetas`), `/compras` (`/novo`, `/:id`, `/fornecedores`, `/reposicao`), `/relatorios`, `/configuracoes`.
Endpoints: `GET /api/health`, `GET /api/busca`, `GET /api/pdv/buscar`, `POST /api/pdv/venda`, CSVs em `/estoque/exportar.csv`, `/estoque/modelo.csv` e `/relatorios/exportar`.

## Segurança

Resumo: sessão opaca (SHA-256 no banco), scrypt N=2^17, limites por IP e conta no Postgres, CSP com nonce, CSRF por Origin, papéis no servidor, isolamento por loja. Detalhes em [SECURITY.md](SECURITY.md).

## Testes

`npm.cmd test` roda **107 testes** (Vitest, PGlite em memória, ~1,5 min por causa do scrypt): lógica compartilhada, livro-razão, concorrência, idempotência, recebimento, reposição, importação CSV, isolamento entre lojas e papéis, autenticação, convites, cabeçalhos e endpoints.

## Limitações

- Sem recuperação de senha por e-mail e sem MFA.
- Sem emissão fiscal nem cobrança.
- O caixa é para telas ≥ 1024 px; estoque, compras e relatórios funcionam no celular.
- PGlite é de processo único (use `DATABASE_URL` com várias instâncias).
- Imagem Docker não foi construída neste ambiente.

## Licença

MIT, Isaac Mangelli Silva.
