# Variações de produto (modelo Shopee)

> Pedido Laura (10/08/2026): produtos iguais com pequenas diferenças (ex.: bolsa em 4 cores) — um card na vitrine; no detalhe, escolher a variação.

## Como funciona (Shopee-like)

| Conceito                           | Implementação                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| **Listing**                        | Tabela `products` (nome, descrição, fotos gerais)                                  |
| **Tipos de variação** (ilimitados) | `products.variant_axes` JSONB — ex. `[{ name: "Cor", options: ["Rosa","Preto"] }]` |
| **SKU / combinação**               | Tabela `product_variants` — preço, estoque, SKU, **imagens por SKU**               |
| **Vitrine**                        | 1 card; preço “a partir de” = min das variantes ativas                             |
| **PDP**                            | `VariantPicker` com swatches; `resolveVariantImages` troca a galeria               |
| **Admin foto**                     | Por linha de SKU: **várias** fotos (upload, URL ou imagem da galeria do listing)   |
| **Busca loja**                     | Header Shopee-like (`ShopHeader`) → `/?search=`                                    |
| **Carrinho**                       | `variantId` + rótulo no item                                                       |
| **Pedido**                         | `order_items.variant_id` + `variant_label` (snapshot)                              |

## Admin

1. Produtos → editar/criar
2. Ativar **Variações**
3. **Tipo** = o eixo (ex. `Cor`). **Opções** = cada valor (Rosa, Preto, Azul…) — use **+ Opção** ou cole com vírgulas. **Sem limite** de opções nem de tipos.
4. Opcional: **Outro tipo** (ex. Tamanho) se precisar de matriz 2D+
5. **Gerar combinações** → preencher **fotos / preço / estoque / SKU** de cada linha
6. Em cada SKU: clique no quadrado da foto (upload, aceita seleção múltipla), cole URL, ou escolha uma imagem da **galeria do produto**. As fotos se **acumulam** — o botão vira `Add fotos (n/10)`; remova uma a uma no X da miniatura, ou use **Limpar**.
7. Salvar

> **Foto por variação (Shopee):** a PDP troca a galeria ao escolher a opção; o seletor mostra miniatura quando a variante tem imagem. Sem foto na variante, cai nas fotos gerais do listing.

> Erro comum: colocar o nome da cor no campo **Tipo** (ex. "Cor vermelha") e só 1 opção. O certo é Tipo=`Cor` e Opções=`Vermelha, Azul, Preto`.

## API

| Método | Path                     | Uso                                                        |
| ------ | ------------------------ | ---------------------------------------------------------- |
| GET    | `/products/:slug`        | Inclui `variants` + `variantAxes` se `hasVariants`         |
| PUT    | `/products/:id/variants` | Body `{ axes, variants[] }` (admin)                        |
| POST   | `/products/:id/media`    | Sobe arquivos e devolve **só as URLs** (admin)             |
| POST   | `/orders`                | Item pode enviar `variantId` (obrigatório se has_variants) |

> **Por que `/media` e não `/images`:** `/products/:id/images` anexa em `products.images` (galeria do listing). Foto de variação pertence ao SKU (`product_variants.images`, gravado no `PUT /variants`), então usa `/media`, que só devolve as URLs sem anexar em lugar nenhum. Reaproveitar `/images` para isso inflava a galeria do listing a cada variação — ver [Tetos de imagem](#tetos-de-imagem).

## Schema (migration 013)

- `products.has_variants`, `products.variant_axes`
- `product_variants` (FK product)
- `order_items.variant_id`, `order_items.variant_label`

Aplicado via `ensureSchema()` no boot da API.

## Regras

- Máx. **2 eixos** (igual Shopee seller center).
- Sem variação selecionada no checkout de produto com variantes → erro `VARIANT_REQUIRED`.
- Estoque: baixa na **variante**; parent atualiza soma para vitrine.

## Tetos de imagem

Fonte da verdade: `server/api/src/services/product.service.ts` (espelhado em `src/lib/products.ts`).

| Constante                 | Valor | O que limita                           |
| ------------------------- | ----- | -------------------------------------- |
| `MAX_PRODUCT_IMAGES`      | 30    | Galeria do listing (`products.images`) |
| `MAX_VARIANT_IMAGES`      | 10    | Fotos de uma variação                  |
| `MAX_IMAGE_UPLOAD_BATCH`  | 20    | Arquivos por requisição (multer)       |
| `PRODUCT_IMAGE_MAX_BYTES` | 40 MB | Tamanho de um arquivo                  |

Seleções maiores que `MAX_IMAGE_UPLOAD_BATCH` são fatiadas em várias requisições pelo `uploadProductImages`. O nginx precisa acompanhar: `client_max_body_size 120m` no bloco `api.geeketoys.com.br`.

### Miniaturas da vitrine (12/11/2026)

Todo upload de foto (`POST /products/:id/images` e `/media`) grava, ao lado do original, `<arquivo>.thumb.webp` com o lado menor em 600 px (`utils/product-thumbnail.ts`, sharp). A miniatura **não entra** em `products.images` nem em `product_variants.images`, então não conta para nenhum teto acima e não muda URL nenhuma. O cartão da loja (`ProductCard`) pede a miniatura por `srcset`/`sizes` (`src/lib/product-thumb.ts`) e, se ela não existir (URL colada, upload antigo), volta para o original no `onError`. Falha ao gerar a miniatura não derruba o upload.

Antes disso a grelha baixava o original de até 2560 px: mediana de 308 kB por foto e até 4 MB (medido de 08 a 12/11/2026). As fotos antigas ganham miniatura com o script idempotente, que também recomprime os JPEG acima de 1 MB e guarda o original em `uploads/.originals/products/`:

```bash
docker exec -u node clube-geek-api node dist/scripts/backfill-product-thumbnails.js --dry-run
docker exec -u node clube-geek-api node dist/scripts/backfill-product-thumbnails.js
```

`-u node` é obrigatório: o volume é do usuário `node`, e um arquivo criado como root a API não consegue mais substituir.

Os originais guardados não são servidos: o nginx responde 404 em `/uploads/.originals/` (como em `/uploads/contracts/`). Eles vão para a cópia off-site com o resto do volume.

> **Regressão de 14/08/2026 (não repetir):** o teto da galeria valia só no Zod do `PATCH /products/:id`, mas o upload anexava sem limite — e a foto de variação passava por ele. Cada variação com foto somava uma imagem em `products.images`; ao passar do teto, **o produto não podia mais ser salvo** (o PATCH reenvia o array inteiro e era rejeitado com 400). Correção: `/media` para variação + teto aplicado também em `addProductImages`. Coberto por `product.service.test.ts` e pelo caso "não anexa foto de variação na galeria do listing" em `ProductModal.test.tsx`.

> **Regressão de 15/08/2026 (não repetir):** o admin preenchia tipo + opções, clicava em **Salvar** e o produto era gravado **sem variação nenhuma**, com o toast de sucesso normal. Causa: a matriz de SKUs só existia depois de clicar em "Gerar combinações" — o `handleSubmit` lia `variantRows`, que continuava vazio, e o `PUT /variants` nem chegava a ser chamado. O mesmo padrão derrubava o **vídeo** (link colado e não confirmado no "+" era descartado), a **URL de foto do listing** e a **URL de foto por variação**. Correção: `handleSubmit` resolve todo rascunho pendente antes do primeiro write (`resolvePendingVideos`, `resolvePendingImages`, `resolvePendingVariantImages`) e monta a matriz que faltava com `mergeVariantMatrix`. Rascunho inválido agora **bloqueia** o save com mensagem em vez de sumir. Coberto por "ProductModal — rascunho pendente no Salvar" em `ProductModal.test.tsx`.

### `mergeVariantMatrix` vs "Gerar combinações"

| Caminho                                                | O que faz                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Botão **Gerar combinações**                            | Refaz a matriz a partir dos eixos: combinação que não existe mais **some**. Preserva preço/estoque/foto das linhas de mesmo nome; linha nova começa com estoque 0 (nunca o do produto).                                                                                                                                                                                      |
| **Salvar** (merge automático)                          | **Acrescenta** os SKUs que os eixos pedem e ainda não existem. Linha nova começa com estoque 0. Desde 14/12/2026, opção tirada do eixo (a cor saiu da lista) **sai no Salvar**, com confirmação — antes a linha ficava e o aviso mandava usar «Gerar combinações». Linha que não corresponde a nenhum eixo (nome antigo, tipo renomeado) continua na lista e o painel avisa. |
| **X da opção** ou **Remover** na variação (14/12/2026) | Tira essa cor, tamanho ou combinação da lista na hora. Se a cor ainda está noutra combinação, o chip fica. Zerar o estoque não apaga a variação. Pede confirmação (diz estoque e fotos). Só grava no Salvar.                                                                                                                                                                 |
| **Mesmo estoque ou preço em várias variações**         | Preenche o mesmo estoque ou o mesmo preço de venda em todas as linhas, ou só nas de uma opção (ex.: «Só Cor: Rosa»). Estoque: mostra quantas mudam e o total depois. Preço: mostra quantas e o valor em reais. Pede Confirmar e **não grava** — o Salvar é que grava. Só um aviso de cada vez (10/12/2026).                                                                  |

Desde 10/12/2026 o preço usa «Preço de cada» e «Preencher preço», no mesmo seletor «Aplicar em» (não há segundo combobox). Confirmar copia o texto digitado para as linhas (ex.: `19.90` continua `19.90`). Vazio, inválido, negativo ou acima de R$ 999.999,99 não abre o aviso. R$ 0,00 pode ser preenchido; no Salvar, produto ativo continua a exigir pelo menos uma variação acima de zero. A aba Estoque do painel não tem este atalho: lá cada campo grava na hora.

**Preço da ficha com variações (11/12/2026)**: o Salvar regrava `products.price` com o menor preço das variações ativas (`replaceVariants`). Por isso, com variações, a aba Básico já não tem campo de preço: mostra «A partir de R$ X, o menor preço das variações» e o botão «Editar preço nas variações» (em vermelho quando todas estão a R$ 0,00). Antes de gerar as combinações o campo continua editável e semeia as linhas novas. Preço «de» e custo seguem na ficha (a variação sem valor próprio usa o do produto). Texto digitado em «Preço de cada» ou «Estoque de cada» que não foi aplicado (sem Preencher + Confirmar) bloqueia o Salvar com aviso. Sem variação, preço vazio também não salva (antes virava R$ 0,00).

## Editar produto no admin

`GET /products/:id/edit` (admin) — **não** use o detalhe público por slug. Aquele filtra `active = TRUE` no produto e nas variações, então produto inativo abria sem variação alguma e o save seguinte apagava as variações inativas que não vieram no payload.
