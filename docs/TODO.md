# TODO - Plano de Melhorias do Projeto

> **Ultima atualizacao:** 08 de Dezembro de 2026

## Entregue em 01/09/2026

- [x] **Pagamentos migrados para a Pagar.me** (pedido Norberto) — ver
      [`PAGARME.md`](PAGARME.md). Cartão, PIX e assinatura recorrente saíram do
      Stripe. O que mais muda o dia a dia da loja: **o PIX confirma sozinho**.
      O código antigo era um BR Code estático que provedor nenhum vigiava — o
      cliente pagava e o pedido ficava `pending` até alguém conferir o extrato
      e clicar em confirmar, o que em fim de semana significava horas. A
      Pagar.me emite um PIX dinâmico, concilia e dispara `charge.paid`.
      Três decisões que valem registro:
      (1) o cartão da loja é cobrado em **duas etapas** (`POST /orders` cria e
      segura o estoque, `POST /orders/:id/pay-card` autoriza) — é isso que faz
      "cartão recusado, tenta outro" ser retentativa no mesmo pedido, e não um
      pedido novo com uma segunda reserva;
      (2) o webhook da Pagar.me **não é assinado** (a v5 não assina o corpo),
      então o processador confere Basic auth **e** relê a cobrança na API antes
      de liquidar — um `charge.paid` forjado não vale nada;
      (3) o Stripe fica como legado: o `provider` guardado em cada linha decide
      o ramo, e `NULL` significa Stripe, que é como está tudo o que veio antes.
      De quebra: **trocar o cartão da assinatura** passou a funcionar sem perder
      o ciclo (antes o painel mandava cancelar e assinar de novo, custando ao
      membro os dias já pagos), e o checkout passou a pedir **CPF**, que a
      operadora exige.
- [x] **Avisos de pagamento para a equipe** (pedido Norberto) — sino no
      cabeçalho do admin (`AdminNotificationBell`, atualiza a cada 60s) e e-mail
      a cada pagamento recebido, recusado, estornado ou contestado. Piso de
      valor e liga/desliga do e-mail ficam na aba **Configurações**; estorno e
      chargeback ignoram as duas chaves e sempre avisam, porque é dinheiro
      saindo. Nada disso pode derrubar um pagamento: cada canal engole o próprio
      erro e loga.
- [x] **Site institucional** — `geek-toys-home` ganhou a régua de formas de
      pagamento no rodapé ("posso pagar no PIX?" é a pergunta semanal do
      WhatsApp) e a política de privacidade passou a **nomear a operadora**, que
      é o que a LGPD pede.

## Entregue em 22/08/2026

- [x] **Subcategorias e "Os clientes também compram"** (pedido Laura) —
      `categories.parent_id` (migration 033), **um nível só**: a vitrine desenha
      pai → filho e nada desenha um terceiro, então um neto ficaria invisível em
      vez de errado; o serviço recusa a profundidade extra com erro em vez de
      deixar produto sumir. Filtrar pelo pai traz também o que está nos filhos,
      senão "Photocards" ficaria vazia assim que os produtos migrassem para
      "Photocards > BTS". A aba **Categorias** ganhou o seletor de pai, e a
      vitrine, uma segunda fileira de pílulas.
      O bloco de recomendação novo é **co-compra** (`order_items` do mesmo
      pedido, só pedidos liquidados — PIX abandonado não vota), não semelhança:
      o "Você também pode gostar" que já existia responde outra pergunta. Os
      dois aparecem juntos, na ordem de intenção, e o de semelhança perde os
      produtos que o de co-compra já mostrou — as mesmas oito cartas sob dois
      títulos leem como bug. Sem dado de venda o bloco some, em vez de virar uma
      segunda cópia da fileira de relacionados.
- [x] **Favicon virou a marca de verdade** — a aba mostrava um "G" rosa genérico
      que não é asset nenhum da GeekPop & Toys. Agora é o logotipo, em `.ico`
      multi-tamanho. De quebra: o manifest PWA declarava `logo-vip.png` como
      512x512 e `logo.jpg` como 192x192 — os dois são 1080x1080.
- [x] **Sitemap da loja apontava para o domínio errado** — listava
      `shop.geeketoys.com.br` enquanto o `robots.txt` publica o arquivo em
      `shop.geekpoptoys.com.br` (o canônico). Sitemap cross-domain o Google
      descarta. As páginas de categoria não estavam em sitemap nenhum.
- [x] **Clube voltou a ser anual (R$ 159,90)** — 02/10/2026. Cadastro, renovação
      e pagamento retomado compram 12 meses (`addClubPeriod`, nos dois lados), só
      à vista: o servidor fixa 1 parcela no cartão do clube, mesmo que o pedido
      peça mais. Quem pagou um mês mantém a janela e paga o anual no vencimento
      (migration 040). Reembolso integral em 7 dias; depois disso, cancelar só
      desliga a renovação e os benefícios seguem até o fim do ano pago. O preço
      saiu das Configurações: era um campo editável que nada cobrava, a mesma
      armadilha do desconto. `/assinar` virou página de venda (calculadora de
      economia, garantia, FAQ) e a loja ganhou o bloco "vale a pena ser membro"
      na home, no checkout e na página de produto (`lib/club-value.ts`).
- [x] **Clube passou a ser mensal (R$ 12,50)** — o plano era anual de R$ 149,99.
      Toda cobrança nova é mensal: cadastro, renovação e pagamento pendente
      retomado. Membro que já pagou um ano mantém a janela dele e só volta a ser
      cobrado no vencimento — `payment_type = 'annual'` sobrevive **só** nessas
      linhas (migration 032). O intervalo do Stripe passou a ser travado no
      servidor junto com o valor: antes o cliente escolhia `frequency_type` e
      dava para comprar um ano por R$ 12,50.
- [x] **Evento deixou de ser deploy** — data, local, textos, preço e **banner**
      viviam hardcoded em três arquivos e dois repos (`src/data/event.ts`,
      `geek-toys-home/src/data/event.ts`, `server/api/src/config/events.ts`), e o
      `docs/EVENTS.md` mandava a Laura editar os três. Ao acabar um evento não
      havia caminho para o próximo. Agora a tabela `events` (migration 029) é a
      fonte de verdade, a aba **Eventos** do admin faz CRUD (criar, duplicar,
      publicar, encerrar, subir flyer) e `GET /events/active` serve **loja e
      site institucional**. Os `event.ts` viraram fallback de primeira carga.
      Conteúdo atualizado junto: 20/09/2026, Mar Palace Copacabana Hotel — o id
      do evento foi mantido para não invalidar ingresso já emitido.
- [x] **Toda categoria com nota musical no site institucional** —
      `geek-toys-home/src/components/ProductsSection.tsx` renderizava
      `<Music size={32}>` **fixo** para cada categoria vinda da API: a mesma arte
      catorze vezes, sem relação com o que a categoria vende. O `icon` já existia
      no schema (migration 018) mas 12 das 14 categorias estavam com `null` e
      ninguém tinha por onde preencher — o gerenciador morava dentro do
      `ProductModal`, num `<select>` de rótulos sem preview. Agora: aba
      **Categorias** no admin (CRUD, seletor visual de ícone, ordem, ocultar,
      contagem de produtos), migration 030 preenchendo as existentes, e o site
      institucional lendo o mesmo `icon`.

## Revisão de negócio — 18/08/2026

Revisão dos fluxos já implementados na ótica de quem **opera a loja no dia a dia**
(não de quem mantém o código). A pergunta guia foi: abrindo o painel de manhã,
o sistema me diz o que fazer?

### Entregue em 18/08/2026

- [x] **Reserva de estoque entre `create` e `paid`** — o estoque só baixava na
      confirmação e, como o PIX é confirmado à mão, a última unidade ficava à
      venda por horas: dois clientes compravam a mesma peça e os dois pagavam.
      Agora `products.reserved` / `product_variants.reserved` (migration 021)
      seguram as unidades na **mesma transação** do pedido, a vitrine vende
      contra `stock - reserved`, o pagamento converte reserva em baixa, e os
      quatro caminhos de cancelamento (cliente, admin, falha ao criar cobrança,
      TTL) devolvem. A flag `orders.stock_reserved` garante liberação única.
      TTL de 24h (`STOCK_RESERVATION_TTL_HOURS`) varrido pelo cron diário —
      o pedido continua `pending`, porque soltar a reserva não é decidir que a
      venda morreu. 8 testes.
- [x] **Venda a descoberto deixou de ser invisível** — `stock` tem
      `CHECK (stock >= 0)`, então a baixa é obrigada a truncar em zero; o
      problema era truncar **em silêncio**. O `decrementStockForOrder` agora
      mede o rombo antes do UPDATE e grava um `stock_movements` de ajuste
      ("Venda a descoberto: N unidade(s)") no mesmo histórico que o admin já
      lê, mais `auditLog('order.oversold')` com as linhas afetadas.
- [x] **Custo de produto → margem, CMV e valor imobilizado** — o relatório
      mostrava quanto entrou, nunca quanto sobrou. `cost_price` em produto e
      variação, e `order_items.unit_cost` como **fotografia** no momento da
      venda (migration 022), para um reajuste de fornecedor não reescrever a
      margem de meses passados. Campo no modal do admin com margem por unidade
      ao vivo; bloco "Resultado" no PDF com lucro bruto, CMV, margem % e valor
      imobilizado. `cost_price` NULL é "não cadastrado" e **fica de fora** do
      cálculo — o PDF diz sobre quanto da receita a margem foi calculada e
      quanto ficou de fora, para o número não se passar por completo.
- [x] **Painel do dia (`ActionCenter`)** — o dashboard respondia "quanto vendi"
      e nada respondia "o que está me esperando". Agora a primeira coisa da tela
      é a lista de filas com pendência: PIX a confirmar, pedidos a separar, a
      postar, enviados há +10 dias sem entrega, perguntas sem resposta,
      avaliações a moderar, CNPJ de atacado a aprovar, SKUs esgotados/no mínimo,
      assinaturas vencendo em 7 dias e membros que não pagaram. Cada card leva
      pra aba que resolve, mostra há quantos dias o item mais antigo espera, e
      fila zerada não aparece. `GET /reports/action-items` + 9 testes.
- [x] **Digest diário por e-mail (`admin-daily-digest`)** — o painel só avisa
      quem abre o painel. O cron das 6h UTC passou a mandar as mesmas filas pro
      `ADMIN_EMAIL`, e **só quando há pendência**, pra o e-mail não virar ruído.
      Dedup por `email_logs` no mesmo dia (restart de container não duplica).
- [x] **Fechamento em PDF por dia/mês/ano** — `GET /reports/overview` +
      `report-pdf.ts` (pdf-lib, já era dependência do contrato). Um arquivo com
      receita da loja e do clube, ticket médio, varejo × atacado, PIX × cartão,
      descontos e frete, novos membros e expirados, **top 10 produtos por
      receita**, unidades vendidas e a foto do estoque — tudo comparado com o
      mesmo período anterior. Os limites do período são cortados no Postgres
      (`date_trunc`), pra "hoje" não depender do fuso do container. Nomes de
      produto com Hangul/emoji são saneados antes de ir pro PDF: as fontes
      padrão do pdf-lib são WinAnsi e **lançam exceção** no primeiro caractere
      que não encodam — num catálogo de K-pop isso quebraria o download.
      17 testes.
- [x] **Financeiro por mês e por intervalo, com PDF e Excel** (16/10/2026) —
      o Norberto não tinha como ver as vendas de um mês escolhido nem de um
      intervalo dele: a aba só tinha gráficos de 3/6/12 meses e um PDF por
      dia/mês/ano. O bloco **Financeiro** no topo de Relatórios escolhe Hoje,
      Este mês, Mês passado, um mês qualquer, Este ano ou **Intervalo** (De/Até,
      até 1.100 dias) e mostra receita das três fontes comparada com o período
      anterior, gráfico por dia (ou por mês acima de 62 dias), formas de
      pagamento, loja por categoria, top produtos, o que **ficou fora da
      receita** (pendente, cancelado, estornado — com valor) e a **lista de
      vendas** (loja, ingressos e clube; cartões no celular). PDF e **Excel**
      (`exceljs`, carregado só no clique; abas Resumo, Vendas, Por dia/mês,
      Produtos, Categorias, Pagamentos) saem do mesmo `GET /reports/overview`,
      então tela e arquivos nunca discordam. A tabela **Vendas por mês** (até
      24 meses) também exporta Excel. Datas no Excel são gravadas no relógio do
      Rio: o Excel não tem fuso e venda às 22h cairia no dia seguinte.
- [x] **`countUnanswered()` deixa de ser código morto** — existia no
      `question.service.ts` com o comentário "for the admin tab badge", sem rota
      e sem uso desde que foi escrito. O contador de perguntas sem resposta
      agora sai pelo painel.

### Em aberto — por impacto no caixa

- [x] **ALTO — PIX continua sem confirmação automática.** Não há webhook: cada _(Resolvido — desde 01/09/2026 o PIX da loja é da Pagar.me e confirma sozinho pelo webhook; conferido em 27/09. Reserva de ingresso ainda usa PIX estático, confirmado pela equipe.)_
      pedido PIX exige alguém comparar o TX ID com o extrato. É a fila mais cara
      do painel (o cliente já pagou e não é atendido). Gateway PIX com webhook
      resolveria de vez; enquanto não vier, o painel + digest ao menos tornam a
      fila visível.
- [x] **MEDIO — Não existe cupom / código promocional.** Os únicos descontos são _(Resolvido — aba **Cupons** e `lib/promo.ts`; conferido em 27/09.)_
      automáticos por perfil (`member_15`, `wholesale_25`). Não dá pra rodar
      campanha (Black Friday, comeback, cupom de influencer, primeira compra),
      que é a alavanca de marketing mais básica de uma loja. Precisaria de
      tabela `coupons` (código, tipo, valor, validade, uso máximo, mínimo de
      compra) e aplicação server-side no `createOrder`, sem empilhar com os
      descontos de perfil.
- [ ] **MEDIO — Faltam os produtos parados no relatório.** O PDF já traz os
      **mais vendidos** e, desde 18/08, o **valor imobilizado em estoque**.
      Falta o outro lado: o que **não** vende há N dias, que é o que fecha a
      decisão de queima. Precisa de `MAX(paid_at)` por SKU cruzado com o
      catálogo ativo — dá pra tirar de `order_items` sem coluna nova.
- [ ] **MEDIO — Carrinho abandonado não é recuperado.** O carrinho vive no
      `CartContext` (client-side) e um pedido `pending` que nunca é pago só
      envelhece. Não há e-mail de recuperação nem visibilidade de quanto se
      perde aí.
- [ ] **BAIXO — Sem nota fiscal.** Nenhuma emissão de NF-e/NFC-e nem campo pra
      anexar. Com CNPJ ativo (69.629.548/0001-00, desde 15/10/2026) e venda a atacado, em algum
      momento isso deixa de ser opcional.
- [x] **BAIXO — `shipped` → `delivered` é 100% manual e sem data.** Não existe _(Resolvido — `syncShipments()` a cada 15 min desde 18/09/2026.)_
      `shipped_at`/`delivered_at`; o card "enviados sem entrega" usa `updated_at`
      como aproximação da data de postagem. Rastreio automático pelos Correios /
      Melhor Envio fecharia o ciclo e daria prazo médio de entrega real.
- [x] **BAIXO — Etiqueta Melhor Envio + token em produção** — já rastreado na _(Resolvido — OAuth guardado no banco, `canBuyLabel: true` em 27/09; o `MELHOR_ENVIO_TOKEN` vazio no `.env` é o esperado (é só override manual) e o token se renova sozinho.)_
      seção da loja; segue bloqueado no `MELHOR_ENVIO_TOKEN` vazio.

## Aberto pelo checkup de 07/12/2026

Detalhes em [`CHECKUP-2026-12-07.md`](CHECKUP-2026-12-07.md). Correções no ar
(`49fc52c`, `201bf4e`, `680a386`, `7c8e096`, `16f4916`, `5d4cc73`); ficou:

- [ ] **MEDIO** — Equipe: contar e corrigir o estoque de 6 produtos ativos
      inflados pelo bug da SKU nova (Bonés diversos 23 850, Camisetas kpop
      diversos 3 800 e mais 4; lista no checkup). Não há como reconstruir os
      valores pretendidos.
- [ ] **MEDIO** — Reboot da VPS (kernel novo e libc6 pendentes desde 26/11),
      com o AzuraCast de pé antes do nginx do clube. Decisão do Leo.
- [ ] **BAIXO** — Ordem dos nomes no aviso do «Mesmo estoque em várias
      variações».
- [ ] **BAIXO** — 7 alertas moderados do npm via `exceljs` (sem correção que
      não quebre); 6 PRs do Dependabot (#64–#69).
- [ ] **BAIXO** — 294 produtos sem descrição (SEO da loja).

## Aberto pelo checkup de 06/10/2026

Dependências: as atualizações que pedem mudança de código ficaram de fora de
propósito, e o `dependabot.yml` diz a cada uma quando voltar.

- [ ] **BAIXO** — `eslint-plugin-react-hooks` 7.1 (e, por tabela, ESLint 10, que
      exige o 7.1). As regras novas (`set-state-in-effect`, `immutability`,
      `preserve-manual-memoization`, `purity`) acusam 26 efeitos em 18 arquivos —
      checkout, pagamento, cadastro, contrato. Nenhum é bug: o custo é uma
      renderização a mais. Refatorar um por vez, com teste de comportamento antes e
      depois, longe de semana de evento; depois tirar o `~7.0.1` do
      `package.json` e as duas regras do `dependabot.yml`.
- [ ] **BAIXO** — Vite 8 + `@vitejs/plugin-react` 6: o plugin exige o Vite 8
      (Rolldown) e puxa o Babel 8, e o `vite-plugin-pwa` (workbox) ainda está no
      Babel 7 — o `npm install` recusa. Forçar com `--legacy-peer-deps` esconderia
      o conflito justamente no service worker. Quando o `vite-plugin-pwa` suportar
      o Vite 8, subir os três juntos, conferir o `manualChunks` (vira opção do
      Rolldown) e as telas, e tirar as regras do `dependabot.yml`.
- [ ] **BAIXO** — Stripe 23: o SDK novo muda a versão da API de toda chamada, e
      o Stripe aqui só estorna cobrança anterior a 01/09/2026 — não há como testar
      sem estornar dinheiro de verdade. Fica no 22 até o Stripe sair do código.
- [ ] **BAIXO** — TypeScript 7: o `typescript-eslint` só aceita `<6.1`. Quando ele
      aceitar o 7, subir raiz e `server/api` juntos e tirar a regra do
      `dependabot.yml`.

## Aberto pelo checkup de 27/09/2026

Detalhes em [`CHECKUP-2026-09-27.md`](CHECKUP-2026-09-27.md). Quase tudo foi
resolvido no mesmo dia; ficou:

- [x] **BAIXO** — Site institucional: Vite 5 → 7 (e Vitest junto). _(Resolvido em 27/09/2026 — Vite 7.3, plugin-react-swc 4, Vitest 4; 0 vulnerabilidades; diff de pixels zero.)_ Fecha os
      alertas restantes, todos de ferramenta de desenvolvimento — nada disso vai
      para produção.
- [x] **MEDIO** — Cobertura abaixo da **meta** de 70% nos dois lados. _(Resolvido em 27/09/2026 — front 70,89%, backend 71,04% de linhas; o piso de linhas passou a ser 70% nos dois lados.)_ Os pisos
      voltaram a valer e agora rodam toda segunda no CI; suba o piso junto quando
      a cobertura subir.
- [ ] **MEDIO** — `e2e-admin@geeketoys.com.br` continua admin de produção (foi
      usado neste checkup para operar o evento pela API). Ver o item de 15/08.

## Aberto pelo checkup de 16/08/2026

Detalhes e evidências em [`CHECKUP-2026-08-16.md`](CHECKUP-2026-08-16.md).
Foco: base de dados, estrutura e layout.

### Resolvido em 16/08/2026

- [x] **Schema deixa de falhar em silêncio** — o `ensureSchema()` era um `try`
      único sobre 460 linhas de DDL: a etapa 12 quebrando abortava as 13–18, com
      a API servindo tráfego e o `/health` respondendo `ok`. Agora são 18 etapas
      nomeadas com falha isolada, `schema.status` no `/health`, `GET /logs/schema`
      no admin e o deploy falhando em `degraded`. Os 113 statements SQL foram
      conferidos idênticos antes/depois. 5 testes.
- [x] **Cobertura passa a medir o backend** — o `include` do vitest era
      `src/**` + `server/api/src/utils/**`, então os "74%" eram do front. Medido
      com o backend: **7,15%** antes dos testes novos (`order.service` 840 l,
      `webhook.service` 569, `payment.service` 521 e `stock.service` 409 todos
      em **0%**), **11,80%** depois. Thresholds agora são dois, por área.
- [x] **Cobertura do front estava desatualizada** — os 74% eram de 10/08; hoje
      são **67,55%**. O catálogo (variações, estoque, vídeos, perguntas,
      galeria, atacado) entrou mais rápido que os testes. O threshold global de
      70% **já falhava** e ninguém tinha notado, porque a run completa leva
      ~26 min e não está no CI. Piso passou a ser o valor medido, como catraca.
- [x] **Checkout ganha teste** — 25 casos em `order.service.test.ts`: preço do
      banco, membro × atacado sem empilhar, frete fora do desconto, agregação de
      linhas contra oversell, crédito sem total negativo, variações e atacado.
      Validados por mutação (3 regressões plantadas, 3 pegas).
- [x] **`npm run build` volta a proteger** — falhava com 154 erros de tipo e o CI
      usava `vite build`, que não checa tipo: erro de tipo em produção nunca
      barrou um deploy. Os 40 erros de produção corrigidos, incluindo 2 bugs
      reais no `ImageCropDialog` (tamanho padrão como string e `panX/panY`
      virando `NaN`) e o tipo `Member` desalinhado do schema do backend.
      Deploy ganhou passo `npx tsc -b`.
- [x] **`npm run lint` volta a valer** — 99 erros, todos de `server/api/dist`
      (pasta de build gitignorada que o `globalIgnores(['dist'])` não pegava).
      **0 erros** agora.
- [x] **PWA parou de baixar 11 MB** — `globPatterns` incluía `jpg` e as 35 fotos
      do evento entravam no precache do service worker, na primeira visita de
      todo mundo. **11.205 KiB → 2.335 KiB**; fotos foram para `runtimeCaching`.
- [x] **`ProductModal` em abas** — a dívida de UX nº 1 (2297 linhas em rolagem
      única; foi o que fez a Laura não achar o campo de vídeo). 4 abas com
      contador, painéis montados (rascunho sobrevive à troca) e erro de validação
      levando à aba certa. 6 testes novos; os 15 antigos passaram sem alteração.
      E2E atualizados.

- [x] **Varredura do padrão "altura chutada"** — dois bloqueios reais achados e
      corrigidos: na **loja**, o banner de evento (`sticky top-0 z-50`) cobria o
      `ShopHeader` (`sticky top-0 z-40`) inteiro ao rolar, travando carrinho,
      login, busca e tema em **todas** as larguras, desktop incluído; e o
      **aviso de offline** (`fixed top-0 z-[9999]`) cobria a primeira linha do
      header nas três SPAs enquanto a conexão estivesse caída. Junto saiu a
      `--shop-event-banner-h`, calculada com números fixos e lida por ninguém.

### Em aberto

- [x] **MEDIO** — ~99 erros de tipo em arquivos de teste (mocks do `apiRequest` _(Resolvido — 27/09/2026: `npm run typecheck` com **0 erros** (eram 60) e no CI.)_
      sem o campo `status`). Não bloqueiam deploy desde a separação
      build × typecheck; medir com `npm run typecheck`.
- [x] **MEDIO** — Cobertura do backend em **11,80%** (meta 70%). _(Resolvido — 71,04% em 27/09/2026.)_ Próximos por
      prejuízo se quebrarem: `webhook.service` (confirma pagamento e baixa
      estoque), `payment.service`, `stock.service`.
- [x] **MEDIO** — Cobertura do front em **67,55%** (meta 70%). _(Resolvido — 70,89% em 27/09/2026.)_ _27/09/2026: tinha caído para abaixo do próprio piso (funções 62,4% < 64%) e voltou para cima com testes de clientes de API, do cache do evento e das telas do painel no celular._ Recuperar os
      ~2,5 pontos perdidos desde 10/08 — as telas de catálogo que entraram sem
      teste são o buraco.
- [x] **BAIXO** — Rodar cobertura no CI. Hoje a única forma de saber que ela _(Resolvido — 27/09/2026: `.github/workflows/coverage.yml`, semanal e sob demanda, fora do deploy.)_
      caiu é rodar 26 min na mão, que é por isso que a queda de 74% → 67,55%
      passou despercebida por seis dias.
- [ ] **BAIXO** — Tipos duplicados: front (466 linhas) × backend (257). Duas
      fontes de verdade para o mesmo contrato — foi o que deixou `Member`
      desalinhado do `updateMemberSchema` sem ninguém perceber.
- [ ] **BAIXO** — 45 `<img>` sem `loading="lazy"`. Vários estão acima da dobra,
      onde lazy é errado; vale caso a caso.

## Aberto pelo checkup de 15/08/2026

Detalhes e evidências em [`CHECKUP-2026-08-15.md`](CHECKUP-2026-08-15.md).

### Em aberto

- [x] **ALTO** — Conferir a renovação do certificado por volta de **17/09/2026**. O _(Resolvido — renovado; válido até 15/12/2026, conferido em 27/09.)_
      certbot ficou 3 semanas parado; foi religado, o webroot ACME está validado
      nos 5 domínios testados e o deploy agora garante o container de pé — mas o
      primeiro ciclo real de renovação merece um olhar.
- [x] **ALTO** — Preencher `MELHOR_ENVIO_TOKEN` na VPS. Sem ele toda cotação é _(Resolvido — substituído pelo OAuth; ver o item de etiqueta acima.)_
      PAC R$ 24 / SEDEX R$ 42 fixo, sem variar por distância: prejuízo na primeira
      venda para fora do Sudeste.
- [ ] **MEDIO** — Rotacionar/isolar `e2e-admin@geeketoys.com.br`: é admin de
      produção com senha fixa documentada. Ideal seria E2E contra staging.
- [x] **MEDIO** — SSH: `PasswordAuthentication no` do `sshd_config` está sendo _(Resolvido — desde 08/09/2026; `sshd -T` e fail2ban ativos conferidos em 27/09.)_
      sobrescrito por `sshd_config.d/50-cloud-init.conf` (`yes`). Hoje ninguém
      entra por senha (root barrado por `PermitRootLogin without-password`,
      `ubuntu` com senha travada), mas o efetivo contraria a intenção. Corrigir o
      drop-in e instalar fail2ban.
- [ ] **BAIXO** — Revisar os 4 admins (de 9 usuários) e remover a conta residual
      `stripe-smoke-…` de abril.

### Resolvido em 15/08/2026 (mesmo dia)

- [x] **E2E de variação e vídeo** — `admin-shop-flows.spec.ts` passo `3b`. Preenche
      os eixos e cola o link **sem** clicar em "Gerar combinações"/"Adicionar",
      salva, reabre e confere que os 2 SKUs e o vídeo ficaram gravados. É esse
      caminho que reproduzia o bug; clicar nos botões faria o teste passar mesmo
      com a regressão de volta. Fica depois do funil de compra porque produto com
      variação exige escolher SKU no carrinho.
- [x] **CSP nas SPAs** — em `server/nginx/shared-headers.conf`, aplicado a
      club/shop/adm. Sem `unsafe-inline` nem `unsafe-eval` em `script-src`: o boot
      saiu do `index.html` para [`public/boot.js`](../public/boot.js) e o zod já cai
      sozinho no caminho sem `eval`. Cada host da lista veio do código. Validado no
      navegador contra a produção com [`scripts/qa/csp-probe.mjs`](../scripts/qa/csp-probe.mjs)
      — **rode essa sonda antes de subir integração externa nova**.
- [x] **Cache de build** — `docker builder prune -af --filter until=24h` no fim do
      deploy. Rodado na hora: 34 GB → 24 GB em disco (36% → 25%).
- [x] **IP fora do repo público** — `server/azuracast/README.md` agora usa
      `$VPS_HOST`, com nota apontando para o `CLAUDE.local.md`. `git grep` do IP
      não retorna mais nada.
- [x] **Suíte de testes** — `maxWorkers` 2 → 6 (medido: 14 arquivos em 126s → 85s;
      10 workers só chega a 78s, não compensa) e os testes do servidor saíram do
      jsdom para um projeto `node`. Para o dia a dia o que resolve é
      `npm run test:changed`, que roda só o que o diff afeta (25 arquivos em ~3 min
      em vez de 165 em ~23 min). Também há `test:api` e `test:web`.

## Legenda

- **CRITICO** - Deve ser feito imediatamente
- **ALTO** - Proximo sprint
- **MEDIO** - Planejado
- **BAIXO** - Nice to have
- **FUTURO** - Backlog

---

## Concluido

### Plano Unico + Loja E-commerce (branch `feat/single-plan-and-store`) — preco/frequencia superseded em 22/08/2026

- [x] **Plano unico anual** - Descontinuados os tiers Silver/Gold/Black e a opcao mensal; agora um unico plano "Clube GeekPop & Toys" (R$ 149,99/ano)
- [x] **Beneficio simplificado** - 15% de desconto em qualquer produto + brinde especial + entrada gratuita em eventos participantes
- [x] **Remocao do sistema de pontos** - Removidos `point_transactions`, `members.points`, `points.service`/`points.routes`, PointsTab/PointsSection/PointsChart, resgate, expiracao e multiplicadores
- [x] **PDV simplificado** - Agora e apenas verificacao de membro (CPF/QR) exibindo status + 15%; nao registra mais compras nem pontos
- [x] **Migration 008** - Colapsa `plan` para `'club'`, forca `payment_type = 'annual'` e dropa a estrutura de pontos
- [x] **Loja e-commerce propria** - `shop.geeketoys.com.br` no mesmo bundle Vite (subdominio detectado por `getAppMode()`)
- [x] **Migration 009** - Tabelas `categories`, `products`, `orders`, `order_items`
- [x] **Checkout da loja** - Catalogo publico -> carrinho (`CartContext`, localStorage) -> Stripe/PIX -> webhook confirma e baixa estoque
- [x] **Desconto server-side** - 15% aplicado no backend no checkout (`discount_reason = 'member_15'`), nunca confiando no cliente
- [x] **Backend da loja** - `product.service`/`order.service`, `product.routes`/`order.routes`, `webhook.service` estendido para `metadata.kind = 'shop_order'`
- [x] **Admin da loja** - Novas abas Produtos e Pedidos; imagens de produto no volume `/uploads`
- [x] **Email `order-confirmed`** - Confirmacao de pedido de loja (substitui `points-expiring` na lista de templates)

### Auditoria de Cadastro (Abril 2026)

- [x] **Fix PIX polling** - Corrigido polling que chamava Stripe API com UUID local, nunca detectava confirmacao de pagamento
- [x] **Email de boas-vindas na ativacao** - Template existia mas nunca era disparado; agora envia na primeira ativacao do membro
- [x] **Fix URLs nos emails** - CTA corrigido de /minha-conta para /membro
- [x] **Fix label PIX enganoso** - Removido "aprovacao instantanea" (PIX requer confirmacao manual admin)
- [x] **Notificacao admin novo membro** - Template admin-new-member enviado automaticamente no cadastro
- [x] **Copia do contrato para admin** - Email de contrato enviado automaticamente para admin (fallback env.ADMIN_EMAIL)
- [x] **Mascara de CPF no contrato** - CPF formatado com mascara (XXX.XXX.XXX-XX) na revisao do contrato
- [x] **Nome real no Stripe** - Pagamentos agora enviam nome real do membro (antes era hardcoded 'Membro')

### Auditoria de Pontos (Abril 2026) — superseded

> O sistema de pontos foi removido na reforma de plano unico (migration 008). Os itens abaixo ficam apenas como registro historico.

- [x] **Fix redeemPoints com pontos expirados** - Corrigido resgate permitindo pontos expirados mas nao processados pelo cron
- [x] **Fix newBalance com drift** - Corrigido calculo usando members.points (drifted) em vez do saldo real calculado
- [x] **Fix getBalance retornando valor stale** - Agora calcula a partir das transacoes excluindo expiradas
- [x] **Fix getExpiringPoints** - Corrigido retorno de TODAS as transacoes earn; agora filtra pela janela de 30 dias
- [x] **Reconciliacao diaria no cron** - Adicionado reconcilePointsBalances ao cron diario
- [x] **Estilo bonus no historico** - Icone amarelo para transacoes do tipo bonus no historico de pontos
- [x] **Fix export CSV** - Corrigido escaping para nomes com virgulas

### Auditoria de Planos (Abril 2026) — superseded

> Os multiplos planos e o upgrade de tier foram descontinuados na reforma de plano unico. Itens abaixo como registro historico.

- [x] **Fix RenewModal/UpgradeModal** - Corrigido memberId nao passado ao PaymentModal (era 'temp_member', resultava em 403)
- [x] **Remover override de expiry no frontend** - Renovacao agora deixa webhook calcular corretamente, preservando dias restantes
- [x] **Fix assinaturas pausadas nao expirando** - Cron agora inclui subscription_status='paused'
- [x] **Fix mensagem de pausa** - Corrigido de "beneficios suspensos" para "validos ate vencimento"

### Auditoria de Emails (Abril 2026)

- [x] **Redesign de 17 templates** - Todos os templates com logo, CNPJ real, links sociais e branding
- [x] **Template member-expired** - Email enviado quando cron expira um membro
- [x] **Template subscription-resumed** - Email enviado ao retomar assinatura
- [x] **Welcome email com nome do plano** - Email de boas-vindas agora inclui o nome do plano
- [x] **Fix admin-pix-pending** - Corrigido member_id ausente para rastreamento de log de email

### Carteirinha Digital (Abril 2026)

- [x] **Redesign carteirinha digital** - Estetica de cartao fisico com visual premium
- [x] **Gradiente metalico da carteirinha** - Visual metalico premium do Clube GeekPop & Toys
- [x] **Smart chip e icone contactless** - Elementos visuais de cartao moderno
- [x] **Shimmer holografico** - Efeito de brilho holografico animado
- [x] **Numero do membro formato cartao** - Formatado no padrao de cartao de credito
- [x] **Textura circuit board** - Textura geek no fundo do cartao
- [x] **Flip 3D com animacao** - Animacao cubic-bezier para virar o cartao
- [x] **Verso com tarja magnetica e QR code** - QR code com glow do tier correspondente

### Documentacao (Abril 2026)

- [x] **Reescrita completa da documentacao** - README.md, ARCHITECTURE.md, PROJECT.md, SECURITY.md, DEPLOY.md
- [x] **Remocao de referencias PagBank** - Todas as referencias substituidas por Stripe
- [x] **Fluxos documentados end-to-end** - Todos os fluxos do sistema documentados

### Infraestrutura (Abril 2026)

- [x] **Migracao para VPS self-hosted** - Docker + PostgreSQL + Express + Nginx
- [x] **CI/CD com GitHub Actions** - Deploy automatico no push para master
- [x] **SSL com Let's Encrypt** - Certbot com renovacao automatica
- [x] **Analytics com Umami** - Self-hosted em analytics.geeketoys.com.br
- [x] **Docker Compose** - Todos os servicos containerizados com resource limits
- [x] **Nginx reverse proxy** - SSL termination + security headers + SPA serving
- [x] **Backup automatico PostgreSQL** - Script pg_dump + cron diario (7 dias) + semanal domingo (12 semanas)
- [x] **Log rotation** - Docker json-file driver com max-size 10m em todos os servicos
- [x] **Health check + alertas** - Script cron 5min + alerta via Resend
- [x] **Cron health monitoring** - Timestamp last_cron_run salvo em config table

### Backend (Abril 2026)

- [x] **API Express** - Migrado de Cloudflare Workers para Node.js + Express
- [x] **PostgreSQL** - Migrado de Firestore para PostgreSQL 16
- [x] **Autenticacao JWT** - JWT customizado (bcrypt 12 rounds + refresh tokens)
- [x] **Stripe** - Cartao de credito via Stripe Elements + PIX local com QR code
- [x] **Audit logging** - Registro de acoes criticas (auth, pagamentos, contratos, email)
- [x] **Cron jobs** - Expiracao de membros e lembretes de renovacao
- [x] **Rate limiting** - Em todos endpoints criticos incluindo refresh, webhooks e LGPD delete
- [x] **RBAC + Ownership** - Middleware centralizado de verificacao de propriedade
- [x] **Error tracking local** - error_logs no PostgreSQL + captura global frontend
- [x] **13 email templates** - Todos conectados (webhook, cron, frontend, backend auto)
- [x] **LGPD endpoints** - Export dados + delete account + revogacao de contrato

### Seguranca (Marco-Abril 2026)

- [x] **Validacao Zod** - Schemas rigorosos em todos endpoints (incluindo contratos e email templates)
- [x] **Sanitizacao HTML** - Prevencao XSS em emails
- [x] **Webhook verification** - Assinatura criptografica Stripe (STRIPE_WEBHOOK_SECRET obrigatorio em prod)
- [x] **Idempotencia** - Key baseada em eventId Stripe
- [x] **IDOR protection** - Middleware ownership em pagamentos, contratos, pedidos
- [x] **Amount validation** - Rejeicao estrita de valores invalidos
- [x] **CSP habilitado** - Content Security Policy via Helmet
- [x] **CPF checksum** - Validacao Modulo 11 server-side
- [x] **Senha forte** - Min 8 chars + 1 maiuscula + 1 numero
- [x] **Transacoes atomicas** - BEGIN/COMMIT em subscriptions e email change
- [x] **Contrato IP server-side** - IP capturado no backend (nao client)
- [x] **Contrato timestamp server** - Gerado no server (nao client)
- [x] **Contract hash verify** - Endpoint GET /contracts/:id/verify
- [x] **PDF hash** - SHA-256 do PDF armazenado para verificacao de integridade
- [x] **Cookie consent** - Banner com opcoes essencial/analytics
- [x] **LGPD block active sub** - Impede exclusao com assinatura ativa
- [x] **PIX key via env** - Removido fallback hardcoded, PIX_KEY obrigatorio via env schema
- [x] **CORS configuravel** - Dominios de producao via env var ALLOWED_ORIGINS
- [x] **Dockerfile non-root** - Container API roda como user `node`, nao root
- [x] **Umami secrets obrigatorios** - Removidos defaults inseguros do docker-compose
- [x] **Indices otimizados** - subscriptions(status,created_at), audit_logs(user_id)
- [x] **Health check HTTPS** - CI/CD health check migrado de HTTP para HTTPS
- [x] **.env.production limpo** - Secrets via GitHub Secrets, nao commitados

### Assinatura Digital (Abril 2026)

- [x] **Lei 14.063/2020** - Assinatura eletronica simples com validade juridica
- [x] **SHA-256 hash** - memberId|nome|cpf|email|plano|timestamp|IP
- [x] **PDF gerado** - pdf-lib com logo, clausulas, dados, assinatura, hash de validacao
- [x] **IP server-side** - Capturado via req.ip (nao client-side)
- [x] **Timestamp server** - Gerado no backend
- [x] **PDF hash armazenado** - SHA-256 do binario do PDF para integridade
- [x] **Endpoint de verificacao** - Recalcula hash e compara com armazenado
- [x] **Contratos versionados** - Status active/superseded/revoked
- [x] **Audit trail** - Assinatura e revogacao logadas

### Frontend (Marco-Abril 2026)

- [x] **Landing page redesign** - Logo VIP, animacoes CSS, shimmer text, glow
- [x] **SEO completo** - OG image 1200x630, Schema.org Product + FAQ, meta tags VIP
- [x] **PWA** - Manifest com logo VIP, categories, icons
- [x] **Email verification auto-polling** - Detecta verificacao a cada 5s
- [x] **Registration flow recovery** - Detecta user existente e resume do passo correto
- [x] **Contract scroll UX** - Indicador "role ate o final", scroll-to-checkbox
- [x] **Privacy checkbox** - Checkbox separado para Politica de Privacidade
- [x] **Admin member detail** - Pagamentos, assinatura e contrato no modal
- [x] **Font Outfit** - Tipografia moderna para headings

### Pagamentos (Marco-Abril 2026)

- [x] **Stripe Elements** - Pagamento com cartao via Stripe
- [x] **PIX local** - QR code gerado localmente com confirmacao manual admin
- [x] **Webhooks Stripe** - Assinatura verificada + idempotencia
- [x] **Cancelamento automatico** - Apos 3 falhas consecutivas com email
- [x] **Expiracao automatica** - Cron marca membros expirados diariamente
- [x] **Calculo correto de expiry** - Plano anual: +1 ano a partir da data de expiracao vigente

### Pontuacao (Abril 2026) — superseded

> Sistema de pontos removido na migration 008. Itens abaixo como registro historico.

- [x] **Promocao corrigida** - Backend da 0 pontos (nao 2x)
- [x] **Resgate validado** - Server-side contra REDEMPTION_RULES
- [x] **Status check** - Apenas membros ativos podem ganhar/resgatar
- [x] **CHECK constraint** - points >= 0 no banco
- [x] **Audit completo** - Expiracao logada no audit_logs
- [x] **Reconciliacao** - Funcao para recalcular saldo

---

## Pendente

### Eventos — loja + site institucional (pedido Laura — Ago/2026)

> **Loja (`shop.*`):** este repo — `docs/EVENTS.md`, `src/data/event.ts`, rota `/evento`  
> **Home (`geeketoys.com.br`):** repo `geek-toys-home` — `docs/EVENTS.md`

- [x] **Planejamento** - Banner + infos + reserva de ingresso + galeria geral
- [x] **Site institucional** - Banner, seções, reserva, fotos (geek-toys-home)
- [x] **Loja (shop)** - Banner em todas as páginas, card na home, `/evento`, reserva, fotos
- [x] **Galeria geral** - fotos no home `#galeria` (sem download)
- [x] **Reserva online de ingresso** - Formulário → WhatsApp da loja
- [x] **Conteúdo real GeekPop Night** - 6/set/2026 14h–18h, R$ 20, colo/PCD isentos (07/08/2026)
- [x] **35 fotos do evento** - `public/eventos/kpop-night/` nos dois repos (sem duplicatas)
- [x] **WhatsApp loja principal** - (11) 91466-2881 + secundário (21) 98546-4666
- [x] **E2E users** - e2e-admin@ / e2e-member@ (CLAUDE.local.md)
- [x] **ALTO** Laura: enviar fotos reais dos 14 produtos ativos (vitrine mostra "Sem foto") _(Resolvido — 27/09/2026: 0 produto ativo sem foto.)_
- [x] **Filtro seed Checkup** - não listar na API pública / categorias
- [x] **Admin highlight** - badge "Sem foto" + contagem no catálogo
- [ ] **FUTURO** Validar membro do Clube na reserva / pagamento Stripe de ingresso

### Loja / pedidos (pedido Laura — Ago/2026)

- [x] **Estudo + plano** - frete Correios, minhas compras, reviews, SEO K-pop
- [x] **SEO/bio K-pop** - geek-toys-home title/OG/Hero/About; e-mail footer; shop hero/sitemap
- [x] **Deploy home em produção** - `www.geeketoys.com.br` já serve título/copy "Loja de K-pop" (Vercel auto a partir de `main`)
- [x] **Frete no checkout** - CEP ViaCEP + cotação Melhor Envio (fallback tabela) + frete no total
- [x] **Endereço de entrega** - formulário checkout + `shipping_address` tipado
- [x] **Minhas compras** - abas Tudo / A pagar / Preparando / A caminho / Finalizado / Cancelado
- [x] **Rastreio** - admin salva código Correios; cliente vê link em Minhas compras
- [x] **Você também pode gostar** - related por categoria no PDP
- [x] **Formas de pagamento (trust)** - badges PIX/cartão no checkout, PDP e footer
- [x] **ALTO** Conta Melhor Envio + `MELHOR_ENVIO_TOKEN` em produção — **token ainda vazio** na VPS (cotação = fallback PAC/SEDEX). Código OK; falta o Bearer da conta ME (ver SHOP-ORDERS.md) _(Resolvido — ver o item de etiqueta na seção de caixa.)_
- [x] **Avaliações + crédito fixo** - review pós-entrega, R$1 default, checkout com crédito, admin moderação
- [ ] **MEDIO** Etiqueta automática Melhor Envio
- [x] **Sitemap dinâmico de produtos** + OG title shop via nginx sub_filter
- [x] **E-mails** order-shipped + order-confirmed no PIX confirm
- [ ] **BAIXO** Google Meu Negócio / Instagram bio (manual Laura)

### MEDIO - Planejado

- [x] **Aumentar cobertura de testes** - Meta 70% atingida em 10/08 noite: stmts 74.0% · lines 76.2% · funcs 70.1% · branches 68.0% (2192 testes ✓).
      **Não vale mais**: remedido em 16/08 com 2278 testes, o front caiu para
      **67,55% stmts / 69,31% lines** — o catálogo (variações, estoque, vídeos,
      perguntas, galeria, atacado) entrou mais rápido que os testes. Ver a
      tabela de métricas no fim deste documento.
- [ ] **Testes E2E** - Playwright (cadastro, login, pagamento)
- [ ] **Settings/preferencias do membro** - Permitir editar preferencias pessoais e notificacoes
- [ ] **Structured logging** - Substituir console.log por logger com niveis (Pino/Winston)
- [x] **Backup off-site** - Upload automatico de backups para S3/GCS/Backblaze (local: diario 7d + semanal 12 sem. na VPS) _(Resolvido — desde 08/09/2026, R2 cifrado, verificado todo dia.)_
- [ ] **Fluxo de atualizar metodo de pagamento** - Atualmente requer cancelar e re-assinar
- [x] **Calculo de frete na loja** - ViaCEP + Melhor Envio / fallback (migration 010)
- [x] **Gateway PIX automatico na loja** - Confirmacao de PIX de pedido ainda e manual pelo admin _(Resolvido — Pagar.me desde 01/09/2026.)_

### Dados / LGPD / integridade loja (Ago/2026)

- [x] **LGPD export** inclui pedidos, itens, reviews e crédito de loja
- [x] **LGPD delete** anonimiza pedidos/endereço, oculta reviews, zera crédito
- [x] **Fix email_logs** no export (member_id / recipient, não user_id inexistente)
- [x] **Restaurar store credit** em cancel, payment_failed e refund
- [x] **Race review_reward** — unique index + crédito na mesma TX
- [x] **orders.user_id** para ownership de Minhas compras
- [x] **Agregar qty** no checkout (anti oversell por linhas duplicadas)
- [x] **Docs** PROJECT / DOC-STATUS / SHOP-ORDERS / SECURITY alinhados ao schema 010–011
- [ ] **FUTURO** Reserva de estoque (hold) entre create e paid

### Atacado B2B (pedido Norberto 10/08/2026)

- [x] **Schema 012** - `wholesale_accounts`, flags de produto, `orders.channel` / CNPJ
- [x] **API** - register/login CNPJ, admin approve, checkout `wholesale_25`
- [x] **Shop** - aba `/atacado`, cadastro, login, carrinho separado, checkout
- [x] **Admin** - aba Atacadistas + flag "Disponível no atacado" no produto
- [x] **LGPD** - export/delete cobrem conta atacado e `customer_cnpj`
- [x] **Docs** - WHOLESALE, PROJECT, ARCH, SHOP-ORDERS, SECURITY, DOC-STATUS, README
- [x] **Testes unitários Atacado** - cnpj, wholesale API client, pages, store components
- [ ] **Cobertura global 70%** - meta de projeto (baseline ~11%); expandir gradualmente
- [x] **Deploy** - Atacado + variações em prod (master CI)
- [x] **Operação** - 55 SKUs com `wholesale_enabled` em prod (10/08; min 2/3/6 por faixa de preço; exclui Checkup)
- [ ] **Operação** - Laura/Norberto: aprovar CNPJs de clientes B2B quando se cadastrarem

### Variações de produto estilo Shopee (pedido Laura 10/08/2026)

- [x] **Schema 013** - `has_variants`, `variant_axes`, `product_variants`, snapshot no pedido
- [x] **API** - PUT `/products/:id/variants`, checkout com `variantId`
- [x] **Admin** - eixos + gerar combinações + preço/estoque por SKU
- [x] **PDP** - seletor de variações abaixo do produto (como Shopee)
- [x] **Docs** - `PRODUCT-VARIANTS.md`
- [x] **Ilimitado** - removido max 2 eixos; UI com chips de opção + textos claros (10/08)
- [x] **Dados prod** - eixos da Bolsa/BT21 normalizados (Cor / Personagem)
- [x] **Foto por variação** - admin: upload/URL/galeria por SKU; PDP: galeria + swatches (12/08)
- [x] **Busca loja estilo Shopee** - barra sempre visível + borda brand + botão Buscar (12/08)
- [x] **Testes** - VariantPicker (swatches/`resolveVariantImages`), ShopHeader busca, PDP troca de foto

### Filtros do catálogo + recorte de foto (pedido Laura 13/08/2026)

- [x] **Ordenação na loja/atacado** - A–Z, Z–A, postagem (mais recentes/antigos), menor/maior preço (`?sort=`, `ORDER BY` no Postgres + `LIMIT/OFFSET`)
- [x] **Paginação** - loja/atacado `?page=` (24/página); admin 10/25/50/100; troca de sort/busca volta à página 1
- [x] **Ordenação no admin** - mesma grade na aba Produtos via API (padrão A–Z para agrupar photocards)
- [x] **Recorte no post** - diálogo ao enviar imagem (proporção Quadrado/Photocard/Retrato/Paisagem/Livre + tamanho 800/1200/1600/personalizado)
- [x] **Rotação no post (18/08/2026)** - girar à esquerda/direita no mesmo diálogo; o recorte segue a imagem girada e "Girar sem cortar" grava só a rotação
- [x] **Testes** - product-sort, ProductSortSelect, ImageCropDialog, crop math, ShopHome/Wholesale/CategoryNav/ShopHeader

### Catálogo: limites de foto e variações (pedido Laura 14/08/2026)

- [x] **Fase 0 — mais fotos** - galeria do listing 8 → **30**; upload 6 → **20** por lote (seleções maiores são fatiadas no cliente); `client_max_body_size` 120m no bloco da API
- [x] **Fase 0 — fix "dá problema nas variações"** - foto de variação anexava em `products.images` e, passando do teto, o `PATCH /products/:id` passava a ser rejeitado: **o produto não podia mais ser salvo**. Agora vai por `POST /products/:id/media` (devolve só as URLs) e o teto vale também no upload, não só no Zod
- [x] **Fase 0 — várias fotos por variação** - até 10 por SKU, com miniaturas, remoção individual e contador `n/10`
- [x] **Fase 0 — descoberta** - bloco Variações explica que cada opção ganha foto própria após _Gerar combinações_
- [x] **Fase 0 — testes** - `product.service.test.ts` (teto: cabe / corta excedente / cheio / 404) + 3 casos em `ProductModal.test.tsx`, um deles travando a regressão da galeria
- [x] **Fase 1 — duplicar produto** - `POST /products/:id/duplicate`; copia medidas, peso, imagens (por URL), categorias e variações; entra inativo, sem SKU, e o painel abre o clone em edição
- [x] **Fase 1 — até 5 categorias** - migration 014 `product_categories`; `products.category_id` segue como principal (position 0), então sitemap/relacionados/cards não mudam; filtro e busca passam a olhar todas
- [x] **Fase 2 — controle de estoque** - migration 015 `stock_movements` + `low_stock_threshold`; aba Estoque com edição inline por SKU, filtro acabando/esgotado e histórico; venda e cancelamento gravam movimento na mesma transação da baixa
- [x] **Fase 2 — vídeos** - migration 016 `products.videos`; link YouTube/Instagram embedado + upload de MP4 (100 MB) no volume /uploads; exibidos abaixo da galeria na PDP
- [x] **Fase 3 — perguntas e respostas** - migration 017 `product_questions`; pergunta visível na hora (modelo Mercado Livre), login obrigatório, máx. 10 em aberto por usuário, aba Perguntas no admin com esconder/responder
- [x] **Fase 3 — notificações** - migration 017 `notifications`; sininho no header da loja (sem polling) + e-mail `question-answered` via Resend ao responder
- [x] **Docs** - `CATALOG-2026-08.md`, PRODUCT-VARIANTS (tetos de imagem), PROJECT (endpoints)
- [x] **Testes** - `product.service.test.ts` (tetos de imagem e vídeo), `product-video.test.ts` (parse/embed de link), 3 casos novos em `ProductModal.test.tsx`
- [x] **Fix 15/08 — variação** - "Gerar combinações" descartava a opção digitada quando faltava clicar no "+"; reproduzido no painel de produção com Playwright e corrigido
- [x] **Fix 15/08 — galeria da PDP** - arrastar para o lado troca a foto, setas no desktop, indicadores, e moldura branca em foto de outro formato
- [x] **Fix 15/08 — scroll** - produto abre no topo (`ScrollToTop`); voltar mantém a posição da listagem
- [x] **15/08 — ícone por categoria** (schema 018) + K-pop, Pokémon, Beleza, Moda, Jogos e Anime criadas em produção
- [x] **15/08 — galeria com pastas** (schema 019) + aba Galeria no admin + página `/galeria` no home; 41 fotos importadas
- [x] **15/08 — bandeiras de pagamento** - vetores reais no lugar dos badges de texto
- [x] **15/08 — home** - busca de produtos no Navbar e tema claro/escuro
- [x] **15/08 — privacidade** - política dos dois sites cobre foto de evento e pergunta pública
- [x] **Dívida de UX** - modal de produto em 4 abas com contador (16/08); painéis ficam montados, então rascunho digitado numa aba entra no save disparado de outra
- [x] **Dívida** - `npm run build` verde (16/08). Os 40 erros em código de produção foram corrigidos — 2 eram bugs reais no `ImageCropDialog`. Os erros restantes são de `*.test.tsx` e saíram do build para o `npm run typecheck`; o CI agora roda `tsc -b` antes do `vite build`
- [ ] **Operação** - Laura: revisar os produtos que já passaram de 8 fotos antes do fix (nenhum dado foi perdido; só o save estava travado)

### Hardening (10/08/2026 — validação de fluxos)

- [x] **Admin criar membro** - cria user do e-mail (não amarra no JWT do admin)
- [x] **Assinatura Stripe** - valor sempre `CLUB_PLAN_PRICE` no server
- [x] **Restock** - cancel/refund após pago devolve estoque
- [x] **Ativar membro manual** - preenche start/expiry +1 ano se faltar
- [x] **Categorias** - "Assessório"→"Acessório", "Vestuario"→"Vestuário"

### BAIXO - Nice to Have

- [ ] **Storybook** - Documentar componentes UI
- [ ] **Otimizar bundle** - Tree-shaking mais agressivo
- [ ] **Image optimization** - Logo VIP 2.3MB PNG → WebP, lazy load
- [ ] **Notificacoes push** - Lembretes de vencimento da assinatura
- [ ] **ARIA labels** - Melhorar acessibilidade em botoes com apenas icone
- [ ] **httpOnly cookies** - Migrar JWT tokens de localStorage para cookies seguros

---

## FUTURO v2.0+

### Novos Produtos

- [ ] **App Mobile (React Native)** - App nativo para iOS/Android
- [ ] **Multi-tenancy** - Suportar multiplas lojas
- [ ] ~~**Integracao com marketplaces (Shopee/ML)**~~ — **cancelado** (Laura: não usam mais; loja própria)
- [ ] **Sistema de indicacao** - Tracking + rewards

### Infraestrutura

- [ ] **Redis** - Cache para consultas frequentes + rate limiting cross-instance
- [ ] **Replica PostgreSQL** - Read replica para relatorios
- [ ] **Monitoring stack** - Prometheus + Grafana. Desde 02/10/2026 os logs já
      saem em JSON (pino) para o journald, então o passo natural é Loki +
      Grafana lendo o journald — busca por campo e painel, sem mudar o código.

### Segurança

- [ ] **Código no celular (TOTP) para entrar no painel admin** — decidido em
      02/10/2026 deixar para depois. Desenho combinado: `otplib`, segredo
      cifrado na tabela `users`, QR na primeira entrada depois de ligado,
      10 códigos de recuperação de uso único, obrigatório para `role=admin` e
      opcional para vendedor. O fluxo inteiro precisa funcionar **no celular**
      (a Laura opera o admin por ele — o app autenticador fica no mesmo
      aparelho), com "lembrar este aparelho por 30 dias" para não pedir o
      código a cada login. Já entregue no lugar, enquanto isso: bloqueio por
      conta após senhas erradas e e-mail ao admin quando entra de aparelho novo.

---

## Domínios / Admin (Agosto 2026)

- [x] **Diagnóstico admin.geekpoptoys.com.br** - DNS/cert/CORS/HTML OK nos quatro hosts (admin/adm × geeketoys/geekpoptoys)
- [x] **Canônico adm.\*** - nginx 301 `admin.geeketoys.com.br` e `admin.geekpoptoys.com.br` → `adm.*` correspondente
- [x] **Links internos** - `getSubdomainUrl('admin')` gera `adm.*` (não `admin.*`)
- [x] **Deploy nginx** - `admin.*` → 301 `adm.*` ok em produção

## Design System / Branding (Agosto 2026)

Fonte de verdade: [`docs/DESIGN.md`](DESIGN.md) | Referencia: [`docs/assets/brand-reference.jpg`](assets/brand-reference.jpg)

Paleta oficial: **Hot Pink** `#F04080` + **Pop Yellow** `#FCBE04` | UI dark-first | Outfit + Inter.

### Documentacao

- [x] **DESIGN.md** - Paleta, tokens, inventário de componentes, gaps e regras de uso
- [x] **Referencia visual versionada** - `docs/assets/brand-reference.jpg`
- [x] **ARCHITECTURE / PROJECT** - Carteirinha, e-mails e secao de branding atualizados

### Alinhamento de codigo

- [x] **Tokens CSS** primary/accent HSL da peça (`340 85% 59%` / `45 97% 50%`) + glows em `index.css`
- [x] **Carteirinha digital** (`MembershipCard`) — gradiente rosa/amarelo metalico (sem roxo residual no shimmer)
- [x] **`CLUB_PLAN.color`** → `#F04080`
- [x] **Badge `club`** → `bg-primary` (não violet)
- [x] **E-mails** — Hot Pink/Pop Yellow + wordmark "GeekPop & Toys" (footer loja K-pop RJ)
- [x] **Residual purple** removido em Subscribe, SubscriptionManagement, RealtimeMetrics (08/08/2026)
- [x] **`tailwind.config.js`** `fontFamily.heading` → Outfit
- [ ] **BAIXO** Revisar OG image / favicon se precisar de borda pink comic da peça

---

## Debitos Tecnicos

1. MapperUtils usa `any` (necessario para flexibilidade)
2. Soft-delete de usuarios (role → `disabled`, nao deleta)
3. vendor-charts bundle (435KB) - Lazy loaded via ReportsTab
4. ~~Erros TypeScript pre-existentes~~ — código de produção zerado em 16/08; restam ~99 em arquivos de teste (mocks do `apiRequest` sem `status`), fora do build
5. ~~Residuos de cor roxo/dourado fora da marca~~ — limpos 08/08/2026 (Subscribe/SubscriptionManagement/RealtimeMetrics/MembershipCard)

---

## Metricas

### Qualidade

| Metrica                     | Medido em 16/08/2026                  | Meta  |
| --------------------------- | ------------------------------------- | ----- |
| Cobertura — front (`src/`)  | **67,55% stmts** / 69,31% lines       | 70%   |
| Cobertura — API (`server/`) | **11,80% stmts** / 11,78% lines       | 70%   |
| Cobertura — total           | 49,23% stmts                          | —     |
| Suíte                       | **2278 testes, 165 arquivos, verdes** | verde |
| TypeScript strict           | Sim                                   | Sim   |
| `npm run build` (tsc+vite)  | ✅ verde                              | verde |
| `npm run typecheck` (test)  | ⚠️ ~99 erros de mock                  | 0     |
| ESLint errors               | **0**                                 | 0     |

> Duas coisas foram acertadas em 16/08:
>
> 1. **O número não cobria o backend.** O `include` do vitest era `src/**` mais
>    3 arquivos de util, então checkout, webhook, pagamento e estoque não
>    entravam na conta. Agora entram — e mostram 11,80%.
> 2. **O número do front estava velho.** Os "74%" eram de 10/08. Com variações,
>    estoque, vídeos, perguntas, galeria e atacado entrando mais rápido que os
>    testes, caiu para 67,55% — ou seja, o threshold global de 70%
>    **já estava falhando** e ninguém tinha visto, porque a run completa leva
>    ~26 min e não está no CI.
>
> Os thresholds agora são o valor medido, por área: **catraca contra regressão**,
> não meta. A meta segue 70% nos dois lados.

### Infraestrutura

| Servico        | Tipo         | Custo              |
| -------------- | ------------ | ------------------ |
| VPS            | Self-hosted  | Custo fixo/mes     |
| PostgreSQL     | Docker (VPS) | Incluido           |
| Nginx          | Docker (VPS) | Incluido           |
| Umami          | Docker (VPS) | Incluido           |
| Resend (Email) | SaaS         | Free: 3k/mes       |
| Stripe         | SaaS         | Taxa por transacao |
| GitHub Actions | SaaS         | Free tier          |

---

_Documento atualizado em 16 de Agosto de 2026_
