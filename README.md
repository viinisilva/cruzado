<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-escuro.png">
  <img src="docs/readme/banner-claro.png" alt="Cruzado: seu dinheiro, com a prova de cada número. Cartão de exemplo em que a soma dos lançamentos é igual ao valor informado pelo banco." width="100%">
</picture>

<p align="center">
  <a href="https://github.com/viinisilva/cruzado/actions/workflows/ci-publico.yml"><img alt="CI" src="https://github.com/viinisilva/cruzado/actions/workflows/ci-publico.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Licença Apache-2.0" src="https://img.shields.io/badge/licen%C3%A7a-Apache--2.0-0f7a52"></a>
  <a href="https://cruzado-demo.vercel.app"><img alt="Ver demonstração" src="https://img.shields.io/badge/demonstra%C3%A7%C3%A3o-ver%20ao%20vivo-0f7a52"></a>
  <a href="https://cruzado.vercel.app"><img alt="Página do projeto" src="https://img.shields.io/badge/p%C3%A1gina-do%20projeto-123524"></a>
</p>

## O que é

Agente de finanças pessoais **somente leitura, open source e self-hosted**, feito para o celular. Ele lê contas e cartões pelo Open Finance ou por extratos, responde em português e mostra de onde vem cada número, até as transações que o sustentam. Não movimenta dinheiro: sem Pix, pagamentos ou transferências.

[English summary below](#english-summary) · O nome vem do Cruzado, a moeda brasileira de 1986.

## Ver funcionando

A [demonstração](https://cruzado-demo.vercel.app) tem dados inventados, não pede login e não guarda nada. O GIF abaixo é dela: uma fatura fechada do Cartão Ipê (fictício) em que a soma dos lançamentos, já com o crédito descontado, é igual ao valor que o banco informou.

<p align="center">
  <img src="docs/readme/conferir-fatura.gif" width="300" alt="Tela Conferir fatura da demonstração: a fatura fechada diz Bate com o banco, mostra a soma dos lançamentos igual ao valor do banco e rola pela lista de lançamentos.">
</p>

As mesmas telas nos dois temas, também da demonstração:

<table>
  <tr>
    <th></th>
    <th>Início</th>
    <th>Cartões</th>
    <th>Conferir fatura</th>
    <th>Chat</th>
  </tr>
  <tr>
    <th>Claro</th>
    <td><img src="docs/readme/inicio-celular.png" width="170" alt="Início no tema claro: saldo disponível, cartões em aberto e pontos de atenção"></td>
    <td><img src="docs/readme/cartoes-celular.png" width="170" alt="Cartões no tema claro: faturas, parcelas e limite"></td>
    <td><img src="docs/readme/conferir-fatura-celular.png" width="170" alt="Conferir fatura no tema claro: soma dos lançamentos e período da fatura"></td>
    <td><img src="docs/readme/chat-celular.png" width="170" alt="Chat no tema claro respondendo quanto foi gasto com mercado no mês"></td>
  </tr>
  <tr>
    <th>Escuro</th>
    <td><img src="src/components/landing/img/inicio-celular-escuro.png" width="170" alt="Início no tema escuro: saldo disponível, cartões em aberto e pontos de atenção"></td>
    <td><img src="docs/readme/cartoes-celular-escuro.png" width="170" alt="Cartões no tema escuro: faturas, parcelas e limite"></td>
    <td><img src="docs/readme/conferir-fatura-celular-escuro.png" width="170" alt="Conferir fatura no tema escuro: soma dos lançamentos e período da fatura"></td>
    <td><img src="docs/readme/chat-celular-escuro.png" width="170" alt="Chat no tema escuro respondendo quanto foi gasto com mercado no mês"></td>
  </tr>
</table>

<details>
<summary>As telas no computador</summary>

![Início no computador](docs/readme/inicio-computador.png)
![Cartões no computador](docs/readme/cartoes-computador.png)
![Conferir fatura no computador](docs/readme/conferir-fatura-computador.png)
![Chat no computador](docs/readme/chat-computador.png)

</details>

## Destaques

**Conciliação de fatura.** Estornos, parcelas e pendentes são conferidos com o total que o banco informa. O ciclo de cada cartão é calibrado pelas faturas que o banco já fechou, e cada diferença é classificada pela evidência antes de qualquer ajuste. Código em [`src/lib/card-reconciliation.ts`](src/lib/card-reconciliation.ts) e [`src/lib/finance/card-check.ts`](src/lib/finance/card-check.ts).

**IA que não calcula.** O modelo só escolhe uma ferramenta de uma lista fechada, validada com Zod, e redige a resposta. Somas, saldos e datas são funções puras em TypeScript, com valores inteiros em centavos, e cada resposta traz período, filtros e links como evidência. Código em [`src/lib/ai`](src/lib/ai) e [`src/lib/finance`](src/lib/finance).

**Open Finance só leitura.** O webhook da Pluggy só aceita eventos com origem comprovada (assinatura ou segredo), e os dados da conexão ficam cifrados (AES-256-GCM). A permissão é de leitura, sem Pix nem transferência. Código em [`src/app/api/webhooks/pluggy`](src/app/api/webhooks/pluggy) e [`src/lib/auth/crypto.ts`](src/lib/auth/crypto.ts).

**Testes que vigiam o tempo.** Este repositório roda lint, typecheck e testes a cada push. No repositório privado, o CI também roda toda semana com o relógio adiantado, para pegar teste que depende da data de hoje.

## Arquitetura

```mermaid
flowchart LR
  NAV["Navegador<br/>telas Next.js"] --> NEXT
  CLI["Claude Code ou Desktop<br/>(cliente MCP)"] -->|token revogável| NEXT
  PLG["Pluggy<br/>(Open Finance)"] -->|webhook assinado| NEXT
  subgraph NEXT["Next.js 16: Server Actions e rotas /api"]
    CHAT["Chat<br/>loop de ferramentas"] --> TOOLS
    MCP["/api/mcp<br/>só leitura"] --> TOOLS
    TOOLS["Ferramentas<br/>(Zod + evidência)"] --> PURE
    SYNC["Sincronização, calibração<br/>e conciliação"] --> PURE
    AG["Agentes<br/>(regras validadas)"] --> PURE
    PURE["Funções puras<br/>valores em centavos"]
  end
  CHAT --> IA["Provedor de IA<br/>local · Anthropic · Ollama"]
  JOBS["Agendador<br/>fila no PostgreSQL"] --> AG
  NEXT --> DB[("PostgreSQL<br/>ou PGlite")]
```

O banco é PostgreSQL em produção e PGlite (PostgreSQL em WebAssembly) nos testes, no modo local sem Docker e na demonstração pública. Mais detalhes, módulos e fluxos em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Stack:** Next.js 16 (App Router, Server Actions), React 19, TypeScript estrito, Tailwind CSS 4, Motion, PostgreSQL (Neon) e PGlite, Drizzle ORM, Zod 4, Vitest, Playwright, Vercel, Pluggy, Model Context Protocol. Os provedores de IA são trocáveis: local por padrão, Anthropic ou Ollama.

## Como rodar

Requisito: Node.js 22 ou mais novo.

```bash
npm ci
npm run build
npm start
```

Abra http://localhost:3000: a página inicial apresenta o projeto, e o app fica em http://localhost:3000/entrar, onde dá para entrar no modo demonstração. Sem `DATABASE_URL`, o app usa um PGlite em `.data/pglite` e aplica as migrações sozinho. Para desenvolvimento com recarga: `npm run dev`.

**A demonstração pública, localmente,** sem nenhuma credencial e com o banco em memória (precisa do `npm run build` antes):

```bash
node scripts/demo-instance.mjs
```

Ela abre em http://localhost:3300.

**Com Docker Compose:**

```bash
cp .env.example .env
```

Troque pelo menos o `POSTGRES_PASSWORD` (em produção, também `APP_URL=https://...`) e rode `docker compose up -d --build`. Sobe o PostgreSQL 17 e o app na porta 3000.

<details>
<summary>Variáveis principais</summary>

Todas estão comentadas em [.env.example](.env.example). As principais:

| Variável | Para quê |
| --- | --- |
| `DATABASE_URL` | PostgreSQL. Vazia, usa o PGlite local |
| `APP_URL` | Endereço público. Com `https://`, o cookie de sessão fica `Secure` |
| `APP_ENCRYPTION_KEY` | 32 bytes em base64, para criptografar conexões bancárias e segredos de duas etapas |
| `AI_PROVIDER` | `mock` (padrão, nada sai do servidor), `anthropic` ou `ollama` |
| `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_OWNER_USER_ID` | Open Finance ([docs/OPEN_FINANCE.md](docs/OPEN_FINANCE.md)) |
| `ALLOW_SIGNUP`, `ALLOW_DEMO` | `0` fecha o cadastro e o modo demonstração |

O provedor de IA, o MCP e o WhatsApp estão em [docs/PRIVACY.md](docs/PRIVACY.md), [docs/MCP.md](docs/MCP.md) e [docs/WHATSAPP.md](docs/WHATSAPP.md).

</details>

## Testes

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e
```

O selo de CI no topo mostra o resultado de lint, typecheck e testes de unidade e integração (Vitest, com banco real em memória) no último push. O `test:e2e` (Playwright, no celular e no computador) não roda no CI; precisa do `npm run build` antes e do Chromium do Playwright (`npx playwright install chromium`). Os testes escritos a partir de faturas reais do autor ficam só no repositório privado.

## Decisões

- **Dinheiro em centavos inteiros, datas no fuso de São Paulo.** Nenhum `float` toca em valor. Transferências e pagamento de fatura ficam fora de receitas e despesas, para a compra no cartão não contar duas vezes.
- **O app nunca declara uma fatura paga.** Ele mostra o que o banco informou e o que os lançamentos somam. Quando os dois não batem, a diferença aparece e é explicada.
- **Estorno ou pagamento se decide por evidência, não pelo texto do banco.** Um crédito é estorno quando existe a compra que ele desfaz (mesmo valor, comerciante parecido) e é pagamento quando bate com a fatura ou com os pagamentos que o banco registrou. O texto e o tipo de operação só desempatam, porque já vieram trocados.
- **O pendente fantasma.** Alguns lançamentos ficam pendentes e o banco nunca os cobra. Enquanto a fatura está aberta, eles contam. Depois que o banco fecha a fatura sem eles, saem da soma, continuam guardados e aparecem na tela de conferência.

<details>
<summary>Mais decisões</summary>

- **Consentimento expirado parece lista vazia.** No Open Finance, um consentimento vencido devolve listas vazias, e não um erro. Por isso só uma leitura completa e limpa pode remover lançamentos.
- **Funções da Vercel têm tempo limitado.** A sincronização anda por páginas, guarda um cursor e continua de onde parou na execução seguinte.
- **Uma demo em várias instâncias.** Cada instância da Vercel monta sua própria cópia em memória. Com IDs aleatórios, um link feito por uma instância dava "página não encontrada" em outra. Os IDs da demo agora vêm de uma semente do dia, e um teste de ponta a ponta clica em cada link com ID em duas instâncias diferentes.
- **A página 404 também responde 200.** No Next.js, com streaming, o `notFound()` chega com status 200. Os testes conferem o texto próprio de cada tela, e não o status.
- **Menos dependências, mais controle.** Autenticação própria (sessões no banco, token com hash, `scrypt`), migrações SQL escritas à mão e gráficos em SVG próprios, com tabela alternativa e padrões que não dependem só de cor.
- **Leitor determinístico antes de IA.** O provedor padrão entende as perguntas comuns sem enviar nada para fora. Um modelo externo é opcional e pede consentimento de cada usuário.

</details>

Todas as decisões, com o contexto de cada uma, em [docs/DECISIONS.md](docs/DECISIONS.md).

## Estado

| Parte | Estado |
| --- | --- |
| Painel, cartões, faturas, chat, agentes, importação de extratos e MCP | Funcionando |
| Open Finance (Pluggy) para o dono da instância, com webhook assinado | Funcionando, em uso pessoal |
| Demonstração pública e página do projeto | No ar, sem credenciais |
| **Isolamento por usuário para convidados** (auditoria de cada consulta, testes de que A nunca vê B, RLS no banco) | **Em andamento** ([docs/ROADMAP.md](docs/ROADMAP.md)) |
| WhatsApp pela API oficial | Escrito e testado com simulador; nunca testado na API da Meta |
| Provedores Anthropic e Ollama, Docker Compose | Escritos, não testados contra serviço real |

Segurança e privacidade: [docs/SECURITY.md](docs/SECURITY.md) e [docs/PRIVACY.md](docs/PRIVACY.md). Próximos passos: [docs/ROADMAP.md](docs/ROADMAP.md). Mudanças por versão: [CHANGELOG.md](CHANGELOG.md).

## Histórico do repositório

O projeto nasceu num repositório privado, cujo histórico no Git começa em 17/11/2026. Este repositório público só recebe código por um script de exportação ([`scripts/export-public.ts`](scripts/export-public.ts)), que confere cada arquivo antes de copiá-lo: valores de faturas reais, segredos e dados pessoais ficam de fora. Os primeiros commits públicos (de 22 a 24/11/2026) são exportações em bloco de vários commits privados. Os seguintes são um por um: cada commit privado vira um commit público com a mesma mensagem e a mesma data, e o trailer `Exportado-de` aponta o commit de origem. Nenhum commit é inventado: o que está aqui existe no privado.

## Autor e licença

**Vinicius Silva**, estudante de Sistemas de Informação. [LinkedIn](https://www.linkedin.com/in/viinicius-silva) · [GitHub](https://github.com/viinisilva)

<sub>Desenvolvido com apoio do Claude Code, com testes e revisão em cada etapa.</sub>

Apache-2.0. Veja [LICENSE](LICENSE), [NOTICE.md](NOTICE.md) e [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

<details id="english-summary">
<summary>English summary</summary>

**Cruzado** is a read-only, self-hosted personal finance agent for Brazil, built mobile-first. It reads accounts and credit cards through Open Finance (Pluggy) or bank statements (CSV/OFX), answers questions in Portuguese and raises alerts. Every number links back to the transactions behind it.

**[Try the demo](https://cruzado-demo.vercel.app)**: invented data, no login, nothing is saved. Project page: [cruzado.vercel.app](https://cruzado.vercel.app).

- **The AI model never does math.** It picks a Zod-validated tool and writes the answer; totals come from pure TypeScript functions using integer cents, and each answer carries its evidence (period, filters, links).
- **Card bills that match the bank:** billing cycles are calibrated from the bank's closed bills, and a reconciliation step explains each difference.
- **Agents are data, not code:** validated rules, fixed schedules, idempotent runs, and a job queue inside PostgreSQL (`FOR UPDATE SKIP LOCKED`).
- **Same SQL everywhere:** PostgreSQL in production, PGlite (Postgres in WebAssembly) for integration tests, local runs and the public demo.
- **Tested:** unit and integration tests (Vitest, real in-memory database) run in CI on every push; end-to-end tests use Playwright.
- **Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, Motion, PostgreSQL/Neon, Drizzle, Zod, Vercel, Model Context Protocol.
- **Status:** working for a single owner. Per-user isolation for invited users is in progress.
- **History:** the project started in a private repository (Git history from 2026-11-17). This public repository is written only by an export script; the first public commits (2026-11-22 to 2026-11-24) are block exports, and the following ones are one-to-one: each private commit becomes one public commit with the same message and date.

**Author:** Vinicius Silva, Information Systems student. [LinkedIn](https://www.linkedin.com/in/viinicius-silva) · [GitHub](https://github.com/viinisilva)

Licensed under Apache-2.0.

</details>
