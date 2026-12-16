# Segurança do stockpilot

Relatório da auditoria feita em 16/12/2026, antes da primeira publicação. Nenhum sistema é invulnerável; este documento diz o que foi verificado, o que foi corrigido e o que ainda depende de configuração externa.

**Como reportar uma vulnerabilidade:** abra um [alerta privado de segurança](https://github.com/IsaacMSilva/stockpilot/security/advisories/new) no GitHub. Não publique detalhes em issues abertas.

## A. Vulnerabilidades encontradas

Num sistema de estoque e vendas, os riscos principais são um funcionário fazer mais do que deveria, o estoque ou o caixa ficarem errados por uma corrida entre duas operações, e uma loja ver os dados de outra.

| # | Vulnerabilidade | Gravidade | Onde | Impacto possível |
| --- | --- | --- | --- | --- |
| 1 | Dependências do SvelteKit 2 com alertas de severidade alta sem correção na versão 2 | Alta | `package.json` | Falhas conhecidas no framework em produção |
| 2 | Logs de erro com o SQL e os parâmetros da consulta | Média | `server/logger.ts` | Dados de clientes e da loja copiados para os logs da hospedagem |
| 3 | Lista de sugestões do caixa reaberta por uma busca atrasada depois da leitura | Baixa | `routes/(app)/caixa/+page.svelte` | Com leitor rápido, o próximo Enter podia escolher a sugestão errada |
| 4 | Leituras muito rápidas no caixa perdiam itens | Baixa | `routes/(app)/caixa/+page.svelte` | Venda registrada sem um item que passou no leitor |
| 5 | Cadastro revela se um e-mail já tem conta | Baixa | `server/auth.ts` | Descobrir quem usa o sistema (não corrigido: veja a seção E) |

Varredura de segredos: nenhuma chave, senha ou token no código. A senha do banco só existe em variável de ambiente; `.env` e `.env.*` são ignorados pelo Git, menos o `.env.example`.

## B. Correções realizadas

| # | Correção | Arquivos |
| --- | --- | --- |
| 1 | Atualização para o SvelteKit 3 e overrides para `tar` e para o esbuild do drizzle-kit: `npm audit` com 0 vulnerabilidades | `package.json`, `vite.config.ts` |
| 2 | Log de erro só com o tipo do erro e o código do Postgres; pino com campos sensíveis apagados | `server/logger.ts` |
| 3 | O Enter cancela a busca de sugestões pendente antes de registrar a leitura | `routes/(app)/caixa/+page.svelte` |
| 4 | Fila de leituras e campo limpo na hora | `routes/(app)/caixa/+page.svelte` |

Testes executados: 107 testes automáticos com Postgres (PGlite), `svelte-check` sem erros, `npm audit` (0 vulnerabilidades) e build de produção. A versão de produção foi conferida com curl: CSP com nonce, formulário com origem falsa recusado (403) e API sem sessão recusada (401).

## C. Proteções implementadas

- **Estoque:** o saldo só muda por uma função que grava o lançamento no livro-razão na mesma transação. A saída é atômica (`UPDATE … WHERE saldo >= quantidade`): duas vendas do último item ao mesmo tempo, só uma passa, e o saldo nunca fica negativo. Um gatilho no banco recusa `UPDATE` e `DELETE` no livro-razão.
- **Vendas:** preço e custo vêm do banco, nunca do navegador. Cada venda tem uma chave de idempotência: um clique duplo ou um reenvio devolve a mesma venda em vez de cobrar duas vezes. A loja é travada durante a venda, então a numeração não repete nem pula. O desconto do operador respeita o limite definido pelo dono, conferido no servidor. Cancelar a mesma venda duas vezes não devolve o estoque duas vezes.
- **Compras:** receber o mesmo pedido duas vezes não duplica a entrada; o custo médio ponderado é calculado no SQL.
- **Autorização:** dono e operador são conferidos dentro de cada serviço, não só escondendo botões. O operador não vê custo, margem nem valor do estoque, não altera preço, não cancela venda e não gerencia pessoas. Toda consulta filtra pela loja da sessão; recurso de outra loja responde 404. Tudo isso tem teste.
- **Convites:** link aleatório de uso único, guardado como hash, que expira em 7 dias e pode ser revogado.
- **Autenticação:** scrypt (N=2^17), senha mínima de 10 caracteres com lista de senhas comuns, tempo igual para e-mail existente ou não no login. Sessão opaca (o banco guarda só o SHA-256), cookie `__Host-` HttpOnly/Secure/SameSite=Lax, "sair de todos os aparelhos", sessões do operador encerradas quando ele é removido.
- **Força bruta e abuso:** 8 falhas por conta e 20 por IP a cada 15 minutos, 5 cadastros por hora por IP, limite de escritas por pessoa, campo-armadilha no cadastro. Os contadores ficam no Postgres e valem entre instâncias da Vercel.
- **CSRF:** o SvelteKit confere a origem dos formulários; os endpoints JSON fazem a mesma checagem.
- **Frontend:** CSP com nonce (scripts e folhas de estilo só do próprio site), nenhum HTML cru renderizado, `frame-ancestors 'none'`.
- **Planilhas:** CSV de até 1 MB e 5.000 linhas, importado inteiro ou nada. Na exportação, células que começam com `= + - @` recebem um apóstrofo para o Excel não executar fórmulas.
- **Infraestrutura:** HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy (câmera e microfone bloqueados), COOP/CORP, `Cache-Control: no-store` em todas as páginas da loja; função e banco em São Paulo.
- **Dependências:** `npm audit` na CI, Dependabot, CodeQL com `security-extended`, varredura de segredos do GitHub.

## D. O que depende do dono do projeto

| Item | Por quê | Como fazer |
| --- | --- | --- |
| Usuário do banco com privilégio mínimo | O app usa o papel dono do banco | Criar no Neon um papel só com SELECT/INSERT/UPDATE/DELETE |
| Backups | A restauração do Neon depende do plano | Conferir no console; para cópias externas, agendar `pg_dump` |
| WAF e proteção contra robôs | A Vercel mitiga DDoS de rede; regras próprias ficam no painel | Vercel → Firewall: limite para `/entrar`, `/cadastro` e `/api/*`, e Bot Protection |
| MFA | As contas que controlam o app são as mais valiosas | Dois fatores no GitHub, na Vercel e no Neon |
| Recuperação de senha e verificação de e-mail | Exigem um serviço de e-mail | Provedor de e-mail e fluxo com token de uso único |
| Docker atrás de proxy | Sem configuração, o limite por IP enxerga o IP do proxy | Definir `ADDRESS_HEADER` e `XFF_DEPTH` (adapter-node) |

## E. Riscos restantes

- **Cadastro revela se o e-mail já existe.** Resolver exige confirmação por e-mail, que o app ainda não tem.
- **Concorrência testada no PGlite**, que usa uma conexão só: os testes provam a lógica do SQL, não o paralelismo real do Postgres. A proteção vem das instruções atômicas e da trava da loja, que o Postgres garante.
- **Sem token por formulário:** a proteção contra CSRF depende da checagem de origem e do cookie SameSite.
- **Impressão física** (cupom de 80 mm e folha A4) conferida só pelo CSS de impressão, não numa impressora.
- **Sem monitoramento externo e sem alertas.**
- **DDoS de grande volume** depende da Vercel e do plano contratado.
- **Plano Hobby da Vercel:** uso não comercial; para uma loja de verdade, plano Pro.

## F. Classificação por área

| Área | Situação |
| --- | --- |
| Injeção (SQL, comandos, caminhos) | Protegida e testada |
| XSS e clickjacking | Protegida e testada |
| CSRF | Protegida e testada |
| SSRF e RCE | Não aplicável (o servidor não busca URLs nem executa código do usuário) |
| Integridade de estoque e vendas | Protegida e testada (saída atômica, livro-razão imutável, idempotência) |
| Autenticação e sessões | Protegida e testada |
| Força bruta e credential stuffing | Protegida e testada |
| Autorização e controle de acesso | Protegida e testada (papéis e isolamento entre lojas) |
| Uploads (CSV) | Protegida e testada |
| Exportação (injeção de fórmula) | Protegida e testada |
| Cabeçalhos e HTTPS | Protegida e testada |
| Dependências e análise de código | Protegida e testada |
| Segredos | Protegida e testada |
| Banco de dados | Parcialmente protegida (falta o papel com privilégio mínimo) |
| Enumeração de contas no cadastro | Parcialmente protegida (limite por IP; sem verificação por e-mail) |
| Backups | Pendente de configuração externa |
| WAF, robôs e DDoS | Pendente de configuração externa |
| MFA e recuperação de senha | Pendente de configuração externa |
| Monitoramento e alertas | Parcialmente protegida (logs prontos; alertas pendentes) |

## Resposta a incidentes

1. **Senha do banco vazada:** gere uma nova no Neon, atualize `DATABASE_URL` na Vercel e publique de novo.
2. **Funcionário que saiu ou conta suspeita:** em Configurações → Pessoas, remova o operador (as sessões dele terminam na hora). Para derrubar todas as sessões: `DELETE FROM sessions;` no console SQL do Neon.
3. **Venda ou estoque suspeito:** o livro-razão não pode ser alterado; consulte Estoque → Movimentações e o registro de atividades para ver quem fez o quê e quando.
4. **Deploy com problema:** Vercel → Deployments → anterior → **Promote to Production**.
5. **Comunicar:** se dados de clientes ou da loja forem expostos, avise as pessoas afetadas com o que aconteceu, o que foi feito e o que elas devem fazer.

## Manutenção contínua

- **A cada push:** a CI roda `npm audit`, `svelte-check`, testes, build e CodeQL.
- **Toda semana:** PRs do Dependabot e alertas em Security no GitHub.
- **Todo mês:** logs da Vercel e quem tem acesso a GitHub, Vercel e Neon.
- **Ao mudar estoque, vendas, compras, papéis ou autenticação:** acrescente um teste em `tests/`.
