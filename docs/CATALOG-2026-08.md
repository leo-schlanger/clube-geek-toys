# Catálogo — pedidos Laura (14/08/2026)

> Origem: mensagens da Laura em 14/08 enquanto cadastrava as camisetas dos grupos.
> Entregue em 4 fases. Detalhe de variações continua em [`PRODUCT-VARIANTS.md`](PRODUCT-VARIANTS.md).

## Fase 0 — limites de foto e o bug de salvar

**O que ela relatou:** "aumenta o limite de imagens, mais de 6 por vez" e "quando eu coloco várias variações, dá problema".

As duas coisas eram o mesmo bug. A foto de variação era enviada pelo endpoint do
listing (`POST /products/:id/images`), que **anexa em `products.images`**. Cada
variação com foto somava uma imagem na galeria do produto. Passando do teto de 8
do Zod, o `PATCH /products/:id` — que reenvia o array inteiro — passava a ser
rejeitado com 400, e **o produto não podia mais ser salvo de jeito nenhum**.

| Antes                              | Agora                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------- |
| Galeria do listing: 8              | **30** (`MAX_PRODUCT_IMAGES`)                                               |
| Upload por requisição: 6           | **20** (`MAX_IMAGE_UPLOAD_BATCH`), seleções maiores são fatiadas no cliente |
| Fotos por variação: 1              | **10** (`MAX_VARIANT_IMAGES`)                                               |
| `client_max_body_size`: 40m global | **120m** no bloco `api.geeketoys.com.br`                                    |
| Teto só no Zod do PATCH            | Teto também em `addProductImages`                                           |
| Foto de variação ia pra galeria    | Vai por `POST /products/:id/media` (devolve só URLs)                        |

Regressão coberta por `product.service.test.ts` e pelo caso "não anexa foto de
variação na galeria do listing" em `ProductModal.test.tsx`.

## Fase 1 — velocidade de cadastro

### Duplicar produto

`POST /products/:id/duplicate`. Copia descrição, preço, medidas, peso, imagens
(por URL — não copia arquivo), categorias e variações.

- Nome vira `... (cópia)`, slug novo
- Entra **inativo** — não vaza pro catálogo antes de ser revisado
- **SKU não é copiado**: é único por natureza, quem duplica preenche o novo
- **Estoque nasce zerado** (do produto e das variações): é outro produto físico; copiar o número faria a loja anunciar peça que não está na prateleira
- O painel abre o clone já em edição
- **Excluir de vez** (08/12/2026): «Desativar» só tira da loja, o produto continua na lista do painel. Produto inativo (o clone nasce assim) tem o botão **Excluir** (`DELETE /products/:id/permanent`). A API recusa com o motivo (409) se o produto está ativo (`PRODUCT_ACTIVE`), já tem pedido (`PRODUCT_HAS_ORDERS`; `order_items` é `ON DELETE SET NULL` e perderia o vínculo) ou tem avaliação/pergunta de cliente (`PRODUCT_HAS_CUSTOMER_CONTENT`). Os arquivos de imagem não são apagados: o clone aponta para a pasta do original. `DELETE /products/:id` continua a desativar (bundle antigo em cache chama-o com o texto «Desativar»).
- **Foto removida que voltava** (08/12/2026): em edição, enviar foto grava na hora, mas remover só grava no Salvar. O modal trocava a galeria pela resposta do servidor, que ainda tinha a foto removida. Agora acrescenta só as URLs novas (`accepted` no `POST /images`); o mesmo para vídeo MP4. O teto do servidor (30 fotos, 5 vídeos) também contava as removidas não salvas: quando o envio passaria do teto, o modal sobe sem gravar na galeria (`POST /products/:id/media`; vídeo em `POST /products/:id/video?append=0`, que devolve `{ video }`) e o Salvar grava a lista.
- **Ordem das fotos** (14/12/2026): a primeira foto da galeria é a capa da loja; a primeira de cada variação é a que aparece quando o cliente escolhe a opção. No cadastro, setas e «1ª» mudam a ordem (também nas fotos novas, antes de subir). A ordem grava no Salvar. Um envio seguinte acrescenta no fim e não repõe a ordem antiga do servidor.

### Até 5 categorias por produto

Migration 014 — tabela `product_categories (product_id, category_id, position)`.

`products.category_id` continua existindo como **categoria principal**
(`position = 0`): sitemap, "você também pode gostar" e os cards da vitrine
seguem usando ela sem alteração. O filtro do catálogo e a busca passaram a olhar
todas as categorias via `EXISTS`.

No painel, as categorias viram checkboxes com um link "tornar principal".

## Fase 2 — estoque e vídeo

### Controle de estoque (aba Estoque)

Migration 015 — `stock_movements` + `products.low_stock_threshold`.

O número já existia; o que faltava era **por que** ele mudou. Agora toda
alteração grava um movimento:

| `kind`                     | Quando                                            |
| -------------------------- | ------------------------------------------------- |
| `sale`                     | Baixa por pedido pago (webhook ou PIX confirmado) |
| `restock`                  | Devolução por cancelamento/estorno                |
| `manual_in` / `manual_out` | Ajuste no painel                                  |

A aba lista **uma linha por SKU vendável**: produtos sem variação entram
direto, produtos com variação entram pelas variações (é nelas que a baixa
acontece). Edição inline, filtro Acabando/Esgotados, limiar por produto e
histórico por produto.

Os movimentos de pedido nascem **na mesma transação** da baixa — sem baixa não
há histórico, e o rollback leva os dois.

### Vídeos

Migration 016 — `products.videos JSONB`, itens `{ kind, url, title? }`.

- `youtube` / `instagram` — link colado, embedado na PDP (YouTube via domínio _nocookie_)
- `file` — MP4 no volume `/uploads`, `POST /products/:id/video`, até 100 MB

Máx. 5 por produto. Na PDP os vídeos ficam **dentro** da galeria, como itens
depois das fotos: mesma tira de miniaturas, mesmo quadro, mesmas setas
(mudado em 07/09/2026 — antes eram um bloco separado embaixo, que no celular
caía fora da tela e parecia outro produto).

A ordem é o que sustenta isso. Só as fotos mudam por variação — um vídeo é do
produto, não da cor — e mantê-los depois faz o índice da galeria valer também
como índice de foto **enquanto aponta para uma foto**, que é como o
visualizador em tela cheia continua na imagem certa. Quem monta a lista é
`buildProductMedia` (`src/lib/product-video.ts`); o quadro e a miniatura de
vídeo ficam em `src/components/store/ProductMedia.tsx`.

Dois detalhes de comportamento: o quadro é quadrado e o vídeo é centralizado
sem corte (a maioria é reel vertical, e cortar tiraria o produto de cena), e um
toque sobre o vídeo pertence aos controles dele — só a foto abre o zoom.

## Fase 3 — perguntas e notificações

Migration 017 — `product_questions` + `notifications`.

**Modelo Mercado Livre** (decidido em 14/08): a pergunta aparece na loja assim
que é feita, marcada como "Aguardando resposta". Não há aprovação prévia, então
a contenção de spam é:

- Login obrigatório para perguntar
- Máx. **10 perguntas em aberto** por usuário (`MAX_OPEN_QUESTIONS_PER_USER`)
- `status = 'hidden'` como moderação a posteriori, na aba Perguntas

Ao responder, na mesma transação nasce a notificação do cliente; o e-mail
(`question-answered`, via Resend) sai depois, fora da transação e sem bloquear —
a notificação no perfil é o canal garantido, o e-mail é reforço.

O sininho no header da loja busca na montagem e ao abrir, **sem polling**: uma
resposta não é urgente a ponto de justificar tráfego constante.

Só o **primeiro nome** de quem perguntou vai pra vitrine.

## Endpoints novos

| Método | Path                           | Auth    |
| ------ | ------------------------------ | ------- |
| POST   | `/products/:id/media`          | admin   |
| POST   | `/products/:id/video`          | admin   |
| POST   | `/products/:id/duplicate`      | admin   |
| DELETE | `/products/:id/permanent`      | admin   |
| GET    | `/stock`                       | admin   |
| PATCH  | `/stock`                       | admin   |
| PATCH  | `/stock/:productId/threshold`  | admin   |
| GET    | `/stock/:productId/movements`  | admin   |
| GET    | `/questions/product/:slugOrId` | público |
| POST   | `/questions`                   | logado  |
| GET    | `/questions/me`                | logado  |
| GET    | `/questions/admin`             | admin   |
| POST   | `/questions/:id/answer`        | admin   |
| PATCH  | `/questions/:id/status`        | admin   |
| GET    | `/notifications`               | logado  |
| PATCH  | `/notifications/:id/read`      | logado  |
| POST   | `/notifications/read-all`      | logado  |

## Migrations

`014` categorias múltiplas · `015` estoque · `016` vídeos · `017` perguntas e
notificações. Todas idempotentes e espelhadas em `ensure-schema.ts`, aplicadas
no boot da API — não precisa rodar SQL na mão no deploy.

## Correções de 15/08

Relatos da Laura depois do primeiro deploy, e o que cada um era de fato.

### "Não tô conseguindo fazer a variação" — bug real

Reproduzido dirigindo o painel de produção com Playwright. O caminho natural
— digitar a opção no campo `Ex.: Rosa` e clicar direto em **Gerar combinações** —
descartava o texto, porque a opção só era confirmada ao clicar no `+`. O toast
que aparecia mandava usar o botão, mas o esperado é simplesmente funcionar.

Agora `Gerar combinações` recolhe o que está digitado antes de montar a matriz, e
a mensagem de erro distingue "falta nome do tipo" de "falta opção". Coberto por
dois casos em `ProductModal.test.tsx`.

### "Não tô conseguindo colocar vídeo" — não era bug

API responde 201 nos dois caminhos (link e MP4) e a UI está publicada e
funcional — verificado por Playwright no painel real. O problema era achar: o
modal tinha ~1100 linhas de campo numa rolagem só, e o bloco de vídeo caía no
terço final.

**Resolvido em 16/08** — ver [`CHECKUP-2026-08-16.md`](CHECKUP-2026-08-16.md).
O formulário virou 4 abas: **Básico** · **Categorias e envio** ·
**Fotos e vídeos** · **Variações**.

Três detalhes que separam "resolver" de "trocar de problema":

| Detalhe                                                | Por quê                                                                                                                                                                                 |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Painéis ficam **montados** (`hidden`, não desmontados) | O `handleSubmit` lê estado, não DOM, e nenhum campo usa `required` nativo. Rascunho digitado numa aba entra no save disparado de outra — que é justamente o caminho corrigido em 15/08. |
| **Contador** no rótulo da aba                          | "Fotos e vídeos 4" mostra que há conteúdo sem precisar entrar. Sem isso, a aba só troca um problema de descoberta por outro. Conta o confirmado **e** o rascunho.                       |
| Erro de validação **troca de aba**                     | `fail(aba, msg)`: "Preço inválido na variação X" não ajuda quem está olhando o Básico.                                                                                                  |

Os E2E precisaram acompanhar: painel inativo é `display:none`, então o Playwright
abre a aba antes de tocar no campo — igual à Laura.

### Outros ajustes

- **Galeria da PDP**: arrastar para o lado troca a foto (limiar de 40px separa
  arrasto de toque), setas no desktop, indicadores de posição, e a moldura de
  foto em outro formato passou de cinza para branca
- **Scroll**: `ScrollToTop` leva a janela ao topo ao trocar de rota; voltar (POP)
  continua restaurando a posição da listagem
- **Ícone por categoria** (migration 018): `categories.icon` guarda só a chave; o
  mapa chave → componente vive em `src/lib/category-icons.ts`, e
  `guessCategoryIcon` dá um palpite por nome para as categorias que ainda não
  escolheram
- **Categorias novas** criadas em produção: K-pop (separada de Música), Pokémon,
  Beleza, Moda, Jogos, Anime

## Galeria com pastas (15/08)

Migration 019 — `gallery_albums` + `gallery_photos`. Só cria tabelas novas.

A galeria do site institucional passou a ser editável no painel (aba
**Galeria**), organizada em pastas: "Evento 6/9", "Loja presencial Copacabana".
As fotos ficam no volume `/uploads/gallery/:albumId`, ao lado das de produto.

| Método            | Path                                  | Auth                      |
| ----------------- | ------------------------------------- | ------------------------- |
| GET               | `/gallery`                            | público                   |
| GET               | `/gallery/:slug`                      | público                   |
| GET               | `/gallery/admin/albums`               | admin (inclui escondidos) |
| POST/PATCH/DELETE | `/gallery/albums[/:id]`               | admin                     |
| POST              | `/gallery/albums/:id/photos`          | admin                     |
| PATCH/DELETE      | `/gallery/albums/:id/photos/:photoId` | admin                     |
| PUT               | `/gallery/albums/:id/photos/order`    | admin                     |

Apagar álbum ou foto **remove o arquivo do disco**. URLs externas (fora de
`/uploads/`) são ignoradas na limpeza, então um álbum pode apontar para imagem
hospedada em outro lugar sem risco.

A capa é a coluna `cover_url` ou, na falta, a primeira foto — e remover a foto
que era capa devolve o álbum à capa automática.

**Importação:** as 41 fotos que estavam fixas no repo do home foram enviadas
para dois álbuns ("Loja GeekPop & Toys" com 6, "GeekPop Night — K-pop" com 35).
O consumo no site está em `geek-toys-home/docs/GALLERY.md`.

## Privacidade revisada (15/08)

Duas coisas novas expõem dado pessoal e entraram na política dos dois sites:

- **Perguntas de produto** são públicas com o **primeiro nome** de quem
  perguntou; excluir a conta anonimiza o texto
- **Fotos da galeria** podem conter pessoas identificáveis de eventos abertos e
  da loja física; remoção por e-mail, sem exigir justificativa

## Categoria em massa e zoom nas fotos (19/08)

Duas coisas que a operação da loja pediu depois de sentir a falta no uso real.

**Categoria em massa (admin).** Recategorizar o catálogo era um produto por vez:
mover a prateleira de "Música" para "K-pop" significou abrir, editar e salvar
cada item. A tabela de produtos agora tem seleção por linha (e um "marcar
todos" que pega a página visível) e uma barra de ação com três modos:

| Modo      | O que faz                                                   |
| --------- | ----------------------------------------------------------- |
| `replace` | Troca as categorias do produto pela escolhida (é o "mover") |
| `add`     | Acrescenta a categoria, mantendo as que já existiam         |
| `remove`  | Tira só a categoria escolhida                               |

`PATCH /products/bulk/categories` (admin) recebe `{ productIds, categoryIds,
mode }`, no máximo 200 produtos e 5 categorias por chamada. O lote inteiro roda
em **uma transação**: um catálogo meio movido é o estado mais difícil de
consertar, porque não dá para saber de fora onde a operação parou. Categoria
inexistente falha a requisição inteira em vez de ser ignorada em silêncio.

A seleção é descartada quando a lista embaixo muda (busca, ordenação, página) —
marcação que sobrevive à própria linha edita produto fora da tela.

**Zoom nas fotos (loja).** Comprar photocard ou figure é decisão de detalhe, e a
miniatura escondia justamente isso. `ProductImageZoom` traz:

- **Desktop**: lupa no hover — a posição do ponteiro vira a origem do zoom
- **Qualquer aparelho**: clique/toque abre o visor em tela cheia, com pinça,
  duplo toque, arrastar para deslocar, setas do teclado e Esc
- Zoom limitado a 4x, e trocar de foto volta para 1x

No celular o toque curto na foto abre o visor; o arrastar horizontal continua
trocando de imagem (o limiar de 40px separa os dois).

## Mensagem do cliente no pedido (19/08)

Campo livre no checkout ("Mensagem para a loja"), até 500 caracteres, gravado em
`orders.customer_note` (migration 026). Existe porque em colecionável o recado é
parte do pedido — "se tiver mais photocards do mesmo cantor, manda junto" — e
antes ele chegava por Instagram ou WhatsApp, desencontrado do pedido.

Onde aparece:

- **E-mail de PIX pendente para o admin** — é o primeiro aviso que a loja lê
- **Painel do pedido** (`OrderDetailModal`), destacado: muda o que vai na caixa
- **"Minhas compras"** do cliente, para ele conferir o que escreveu

Nada no sistema decide nada a partir do texto. É dado pessoal escrito pelo
cliente: sai no export da LGPD junto com o pedido e vira `NULL` na exclusão.
