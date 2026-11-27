# Ligar o webhook da Pluggy

Situação em 26/11/2026: **desligado em produção**; a verificação por assinatura está no código, não publicada. O código está pronto e testado; falta só a configuração, que é sua. Nada aqui foi registrado ou alterado por mim.

## Por que ligar

Sem webhook, o Cruzado só fica sabendo de mudanças pelas sincronizações agendadas (`vercel.json`). A Pluggy avisa que ler por polling **perde mudanças de PENDING para POSTED** e não informa lançamentos apagados (pré-autorizações canceladas). Com o webhook:

- `transactions/created` e `transactions/updated` pedem uma sincronização a partir da data mais antiga afetada;
- `transactions/deleted` apaga o lançamento na hora e sincroniza de novo;
- `item/*` atualiza o estado da conexão.

Toda sincronização, venha do webhook, do cron ou do botão, termina com a calibração dos cartões. O caminho principal continua sendo o cron; o webhook só adianta.

## O que já existe no código

| Peça | Onde |
| --- | --- |
| Rota que recebe e só guarda o evento (responde em menos de 10 s) | `src/app/api/webhooks/pluggy/route.ts` |
| Fila durável e processamento | `src/lib/connectors/bank-work.ts` (`storeBankEvent`, `processBankWork`) |
| Script de registro (uma vez) | `scripts/pluggy-webhook.ts` |
| Drenagem da fila pelo cron | `/api/cron/agents` e `/api/cron/banks` |

## Como a rota prova a origem (código novo, 26/11, não publicado)

O formato do `PLUGGY_WEBHOOK_SECRET` escolhe o modo (fonte: docs.pluggy.ai, `developer-tools/webhook-security`):

- **`whsec_…` (recomendado):** o segredo de assinatura gerado no Dashboard da Pluggy. Cada entrega traz `X-Pluggy-Signature: t=<unix>,v1=<hex>`, o HMAC-SHA256 de `<t>.<corpo cru>` com o segredo inteiro. A rota recusa assinatura errada, corpo alterado e `t` a mais de 5 minutos do relógio (401). Repetição: cada reenvio tem `t` novo, então quem impede guardar duas vezes é o `eventId`, que é único no banco.
- **Qualquer outro valor:** o modo antigo, com o cabeçalho `Authorization: Bearer <segredo>` definido no cadastro.
- **Sem segredo:** 503, nunca aceita.
- Depois de provada a origem: evento de outro `clientId` é ignorado (200), há limite de 300 entregas por minuto (429, que a Pluggy reenvia) e corpo acima de 64 KB dá 413.

A API `POST /webhooks` exige "API management" habilitado (senão 403). O plano gratuito pode não ter, então o caminho é o **Dashboard**, sem script e sem segredo no terminal.

## O que você precisa fazer (só depois de o código estar publicado)

1. Na aplicação da Pluggy **cujas credenciais estão na Vercel** (há "Pluggy Demo App" e "Tostão"; qual a produção usa não está confirmado), no Dashboard, como Owner: **Generate signing secret**. O valor aparece uma vez.
2. Copie direto para a Vercel, pela interface: `PLUGGY_WEBHOOK_SECRET`, só em *Production*, como *Sensitive*. Faça redeploy.
3. Só então, no Dashboard › Webhooks, cadastre `https://cruzado.vercel.app/api/webhooks/pluggy` (o domínio novo: o antigo redireciona e a Pluggy conta redirecionamento como falha).
4. Na página Events do Dashboard, reenvie um evento e confira o 200. Um 401 é segredo diferente entre o Dashboard e a Vercel.

A Pluggy não entrega nada antes do passo 3, então a produção nunca fica com webhook quebrado. Os dois crons diários continuam como reserva.

## Como desligar

- Apague o webhook no painel da Pluggy, ou
- remova `PLUGGY_WEBHOOK_SECRET` da Vercel e faça redeploy: a rota passa a responder `503` e a Pluggy desiste depois das tentativas.

Nada se perde ao desligar: o cron continua sincronizando.

## Cota do Open Finance

Cada sincronização de cartão faz duas leituras de transações. A cota é de 240 leituras de transações recentes por mês, por CPF e instituição. Com duas sincronizações agendadas por dia, cada cartão usa cerca de 120 por mês. Os eventos do webhook pedem sincronização, mas o pedido só é atendido pela próxima execução, então eventos em rajada não multiplicam as leituras. As faturas (`/bills`) continuam limitadas a uma leitura a cada 20 horas.
