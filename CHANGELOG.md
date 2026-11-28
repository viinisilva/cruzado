# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Cada item resume commits reais do repositório privado, onde o projeto nasceu (histórico no Git desde 17/11/2026); commits só de documentação interna e de registro de deploy ficam de fora. As datas são as dos commits: a de cada versão é a do último commit que ela inclui. Os números de versão foram escolhidos agora, ao montar este arquivo; ainda não há tags nem releases no GitHub.

## [Não lançado]

## [0.2.0] - 2026-11-28

Do segundo commit público até o estado atual do repositório.

### Adicionado

- Página inicial (landing) em `/`: cédula com guilhochê, a fatura que bate com o banco, chat com evidência, convite pelo LinkedIn, "por que eu criei", perguntas frequentes e seção para recrutadores e devs, com modo escuro e imagem de prévia do link, `robots.txt` e ícone. Testes de links, CSP, console, mudança de layout e movimento reduzido.
- Login em etapas: o código de duas etapas só aparece para quem o ativou, e há aviso de senha vazada.
- Navegação única (Início, Transações, Cartões, Perguntar e Mais), Meus avisos e Notificações sem jargão, e Conferir fatura em linguagem simples, com "Como calculamos?" recolhido.
- Pontos de atenção na conferência da fatura (pendente antigo demais, plano de parcelas com número repetido, acima do total ou com linhas demais). Só aviso, sem notificação.
- Relatório da conciliação com a evidência de cada proposta e o efeito nas faturas, sem aplicar nada, e botão para baixá-lo (rota só de leitura, só com sessão).
- Conciliação com autoria: a tela mostra quem propôs e quem aplicou, descartar entra na auditoria, "Aplicar todas" pede confirmação com a contagem e deixa de fora as propostas ambíguas.
- Parcela prevista: a parcela que o banco não enviou entra na fatura fechada, rotulada, e pode ser excluída.
- Proposta de cancelar o plano de parcelas quando o estorno de uma parcela chega ao cartão, fora do "Aplicar todas". Parcelas canceladas aparecem como canceladas em todas as telas e totais.
- Dia de fechamento informado pelo usuário, usado nos ciclos abertos e futuros quando o banco manda faturas.
- Detalhe do lançamento mostra a fatura do banco; a diferença da fatura aponta um lançamento de fora de valor exato ou uma possível parcela anterior que o banco não enviou.
- Verificação de assinatura HMAC no webhook da Pluggy.
- Auditoria de login com o tipo de dispositivo e a rede do IP truncada (/16 e /48), nunca o IP completo nem o user agent.
- Exportação para o repositório público commit a commit (`--update-history`), com plano em `--dry-run`, verificação de cada retrato e o trailer `Exportado-de`.
- README com banner, GIF e telas nos dois temas, arquitetura e histórico do repositório; CI no repositório público (lint, typecheck e testes de unidade e integração).

### Alterado

- Parcelas com a data da compra entram pela numeração; o número colado ao nome da compra passa a ser lido, e a sincronização atualiza o número de lançamentos já gravados.
- Fatura paga antes vale a soma dos lançamentos.
- Aplicar uma proposta de conciliação mantém a origem do lançamento.
- O export público passou a ignorar valores abaixo de R$ 10,00, que são preços comuns e números de versão e não identificam ninguém.

### Corrigido

- Parcela prevista nunca vale como evidência do banco: pendentes reais voltam a somar na fatura fechada.
- Parcela prevista duplicada quando a descrição do pendente vem truncada.
- Testes que dependiam da data de hoje passaram a fixar o relógio.

### Segurança

- O webhook da Pluggy recusa entregas sem origem comprovada (assinatura ou segredo).
- A auditoria de login deixou de guardar o IP completo.

## [0.1.0] - 2026-11-22

Primeira versão pública (data do primeiro commit do repositório público).

### Adicionado

- Calibração de cartão: ciclos de fatura pelas datas reais do banco e regra do dia de fechamento; o fechamento previsto aparece como intervalo, com o motivo das divergências na tela.
- Parcelas futuras guardadas como pendentes e somadas na fatura em que caem.
- Pendentes que o banco nunca cobrou ("fantasmas") saem da soma quando o banco fecha a fatura sem eles, e continuam guardados para conferência.
- Onboarding e sincronização agendada.
- Autoconciliação de cartão: classificação de créditos por evidência, solver de faturas fechadas, relatório de conciliação e saúde por banco.
- Demonstração pública em instância separada, com banco em memória, sem credenciais, página de abertura estática, partida a frio mais curta e IDs iguais em todas as instâncias.
- Exportação para o repositório público (`--check`, cópia nova e `--update`), com trava para valores reais, segredos e arquivos binários.
- README com prints da demonstração, destaques, decisões e resumo em inglês.

### Alterado

- O projeto passou a se chamar Cruzado.
- Cashback abate a fatura em vez de contar como pagamento.

### Corrigido

- Propostas de conciliação nunca passam por cima da escolha do usuário.
- O pareamento por valor deixou de ser evidência forte para valores pequenos e redondos.
- A página inicial da demonstração deixou de passar pelo proxy.
- Correções da revisão de código feita antes da publicação.

### Segurança

- Rotas novas nascem fechadas: sem sessão, só as páginas públicas e as APIs com segredo próprio respondem.
- Limite de requisições compartilhado no banco (chat de agentes, exportação e MCP).
- MCP e WhatsApp só para quem administra a instância; cabeçalho Cross-Origin-Opener-Policy, com teste dos cabeçalhos de produção.
