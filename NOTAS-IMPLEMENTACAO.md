# Notas de implementação (para o supervisor)

## Decisões
- **SvelteKit 3.5** (não 2): a 2.70 tem advisories altos sem correção na 2.x. Consequências: config no `vite.config.ts` (não há `svelte.config.js`), alias `#lib/*` via `package.json#imports` + `paths` no tsconfig, tipos de hooks em `@sveltejs/kit/hooks`, `handleError` recebe `{kind,error,event}`, TypeScript 6. Adapters 7 (Vercel) e 6 (node).
- Quantidades sempre em milésimos (un/cx múltiplos de 1000). Dinheiro em centavos; contas com BigInt onde pode passar de 2^53.
- Migrações embutidas no bundle (`import.meta.glob`), porque `drizzle/` não existe em runtime na Vercel. Migração 0001 (gatilho append-only) e 0002 (coluna gerada `name_search` para busca sem acento) à mão/gerada.
- Operador: vende, consulta, dá entrada (sem custo; custo médio não muda), recebe pedidos (custo do pedido, que ele não vê) e conta estoque. Não cria/edita produto (envolve preço/custo), nem perda, cancelamento, fornecedores, configurações, pessoas, margem/ABC/valor de estoque.
- Desconto: percentual máximo do operador (padrão 0%); dono sem limite (até o subtotal). Desconto rateado por item (maior resto) para margem/ABC.
- "Em aberto" na reposição inclui rascunhos e enviados.
- Botão "Enviado" só libera o recebimento; o app não envia nada ao fornecedor.
- `/sair` usa actions nomeadas (`sair`, `todos`): o Kit proíbe `default` junto com nomeadas.

## Checklist de segurança verificado
- SQL: tudo parametrizado (Drizzle); únicos SQL brutos com data passam por `isDateStr`. Testes com `'; DROP TABLE`.
- XSS: Svelte escapa; sem `{@html}`; CSP com nonce em produção (`script-src 'self' nonce`, `style-src 'self'`, `style-src-attr 'unsafe-inline'` só para barras/gráficos). Conferido com build real.
- CSRF: form actions pelo Kit (conferido com curl em produção: Origin falsa = 403); endpoints JSON com `checkOrigin` + `APP_ORIGINS`.
- Sessão: token opaco 256 bits, SHA-256 no banco, cookie HttpOnly/SameSite=Lax/Secure, `__Host-` em HTTPS, revogação (sair, sair de todos, operador removido).
- Senha: scrypt N=2^17, mínimo 10, lista de senhas comuns, hash fictício para igualar tempo.
- Força bruta: só falhas contam; 8/conta e 20/IP por 15 min; cadastro 5/h/IP; convites 30/15 min/IP; escritas 240/min/pessoa; honeypot no cadastro.
- Autorização: `assertOwner` dentro de cada serviço (defesa em profundidade) + `getOwnerCtx` nas rotas; testes de operador e de 404 entre lojas.
- Cabeçalhos: nosniff, X-Frame-Options, frame-ancestors none, Referrer-Policy, Permissions-Policy, COOP/CORP, HSTS (HTTPS), `no-store` nas respostas dinâmicas.
- Erros sem detalhes internos; logs sem SQL/params/e-mail (`safeErr`, redact do pino).
- Upload CSV: 1 MB, 5.000 linhas, nome do arquivo não é usado; exportação com proteção de fórmula.
- Dependências: `npm audit` = 0 vulnerabilidades (overrides: `tar ^8.1.9`, esbuild do drizzle-kit). CI com audit, CodeQL security-extended, Dependabot.
- Não verificado: MFA, recuperação de senha, WAF/CDN/DDoS (depende da hospedagem), backups do Neon, Docker build.

## Pendências / avisos
- Sem imagens em `docs/` (capturas a gerar). SECURITY.md não escrito (é seu).
- Cadastro revela se o e-mail já existe (sem verificação por e-mail).
- Logout não invalida CSRF de formulários já abertos (não há token por formulário; protegido por Origin + SameSite).
- Testes de concorrência rodam no PGlite (conexão única): provam a lógica SQL, não paralelismo real do Postgres.
