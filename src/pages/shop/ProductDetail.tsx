import { useState, useEffect, useMemo } from 'react'
import { MEMBER_DISCOUNT_PERCENT } from '../../types'
import { useParams, Link, useNavigate } from 'react-router-dom'
import {
  ShoppingCart,
  Minus,
  Plus,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  ShieldCheck,
  Sparkles,
  Check,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Product } from '../../types'
import { WHOLESALE_SHOP_DISCOUNT } from '../../types'
import {
  availableStock,
  getProductBySlug,
  hasSellablePrice,
  listAlsoBoughtProducts,
  listRelatedProducts,
} from '../../lib/products'
import { formatCurrency, cn } from '../../lib/utils'
import {
  resolveShopDiscount,
  shelfBadgeText,
  shelfOffer,
  type ShopPromoLike,
} from '../../lib/shop-discount'
import { useShopPromo } from '../../hooks/useShopPromo'
import { useCart } from '../../contexts/CartContext'
import { useAuth } from '../../contexts/AuthContext'
import { ShopHeader } from '../../components/store/ShopHeader'
import { MemberDiscountBadge } from '../../components/store/MemberDiscountBadge'
import { clubSignupUrl } from '../../lib/club-value'
import { SaveProductButton } from '../../components/store/SaveProductButton'
import { useShopMember } from '../../components/store/useShopMember'
import { useShopChannel } from '../../components/store/useShopChannel'
import { useWholesaleAccount } from '../../components/store/useWholesaleAccount'
import { useWholesaleSalesOpen } from '../../components/store/useWholesaleSalesOpen'
import {
  VariantPicker,
  matchVariant,
  resolveVariantImages,
  variantPurchaseState,
  initialVariantSelection,
} from '../../components/store/VariantPicker'
import { productPhotoAlt } from '../../lib/shop-seo-text'
import { ProductGrid } from '../../components/store/ProductGrid'
import { NonoMascot } from '../../components/store/NonoMascot'
import { PaymentTrustBadges } from '../../components/store/PaymentTrustBadges'
import { ProductReviews } from '../../components/store/ProductReviews'
import { ProductVideoSlide, ProductVideoThumb } from '../../components/store/ProductMedia'
import { buildProductMedia } from '../../lib/product-video'
import { ProductImageViewer, HoverZoom, ZoomHint } from '../../components/store/ProductImageZoom'
import { ProductQuestions } from '../../components/store/ProductQuestions'
import { StarRating } from '../../components/store/StarRating'
import { SeoHead } from '../../components/store/SeoHead'
import { getCanonicalOrigin } from '../../lib/subdomain'
import { breadcrumbJsonLd, productJsonLd } from '../../lib/structured-data'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'

export default function ProductDetail() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const { addItem } = useCart()
  const { user } = useAuth()
  const { isMember } = useShopMember()
  const { promo, loading: promoLoading } = useShopPromo()
  const channel = useShopChannel()
  const isWholesale = channel === 'wholesale'
  const { isApproved: isWholesaleApproved } = useWholesaleAccount()
  const { salesOpen: wholesaleSalesOpen } = useWholesaleSalesOpen(isWholesale)
  // Wholesale closed: catalogue without a cart — the API would reject the order.
  const canBuy = !isWholesale || wholesaleSalesOpen

  const [product, setProduct] = useState<Product | null>(null)
  const [related, setRelated] = useState<Product[]>([])
  const [alsoBought, setAlsoBought] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  // API unreachable or erroring: not the same as a removed product (no noindex).
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  /** Gallery position, valid only for the gallery it was picked in (see `galleryKey`). */
  const [selection, setSelection] = useState({ gallery: '', index: 0 })
  const [quantity, setQuantity] = useState(1)
  const [variantSel, setVariantSel] = useState<Record<string, string>>({})
  /** Initial touch X, to tell a drag from a tap. */
  const [touchStartX, setTouchStartX] = useState<number | null>(null)
  const [viewerOpen, setViewerOpen] = useState(false)

  // Same product under two headings reads as a bug; co-purchase wins the slot.
  const relatedToShow = useMemo(() => {
    if (alsoBought.length === 0) return related
    const shown = new Set(alsoBought.map((p) => p.id))
    return related.filter((p) => !shown.has(p.id))
  }, [related, alsoBought])

  useEffect(() => {
    if (!slug) return
    let active = true

    // Async runner keeps setState off the synchronous effect body
    // (product load below).
    async function loadProduct(productSlug: string) {
      setLoading(true)
      setNotFound(false)
      setLoadFailed(false)
      setSelection({ gallery: '', index: 0 })
      setQuantity(1)
      setVariantSel({})
      setRelated([])
      setAlsoBought([])
      try {
        const p = await getProductBySlug(productSlug)
        if (!active) return
        // Wholesale channel shows only wholesale_enabled SKUs
        if (!p || (isWholesale && p.wholesaleEnabled === false)) {
          setNotFound(true)
          setProduct(null)
        } else {
          setProduct(p)
          if (p.hasVariants && p.variantAxes?.length) {
            setVariantSel(initialVariantSelection(p))
          }
          if (isWholesale && p.wholesaleMinQty && p.wholesaleMinQty > 1) {
            setQuantity(p.wholesaleMinQty)
          }
          const forChannel = (list: Product[]) =>
            isWholesale ? list.filter((x) => x.wholesaleEnabled !== false) : list

          listRelatedProducts(productSlug)
            .then((list) => {
              if (active) setRelated(forChannel(list))
            })
            .catch(() => {
              if (active) setRelated([])
            })
          listAlsoBoughtProducts(productSlug)
            .then((list) => {
              if (active) setAlsoBought(forChannel(list))
            })
            .catch(() => {
              if (active) setAlsoBought([])
            })
        }
      } catch {
        if (active) {
          setProduct(null)
          setLoadFailed(true)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadProduct(slug)

    return () => {
      active = false
    }
  }, [slug, isWholesale, reloadKey])

  const matched = product ? matchVariant(product, variantSel) : null
  const displayPrice = matched?.price ?? product?.price ?? 0
  const displayStock = matched
    ? availableStock(matched)
    : product
      ? availableStock(product)
      : 0
  const displayImages = useMemo(
    () => (product ? resolveVariantImages(product, variantSel, matched) : []),
    [product, variantSel, matched]
  )

  // Photos and videos share one gallery: Laura asked for the video next to the
  // photos instead of in a block of its own below them.
  const media = useMemo(
    () => buildProductMedia(displayImages, product?.videos),
    [displayImages, product?.videos]
  )
  // Switching variant returns to the first photo of that variant's gallery.
  // Derived, not reset in an effect: an effect landing after a tap on a
  // thumbnail undid the tap.
  const galleryKey = displayImages[0] ?? ''
  const activeImage = selection.gallery === galleryKey ? selection.index : 0
  const activeIndex = Math.min(activeImage, Math.max(media.length - 1, 0))
  const current = media[activeIndex]

  function setActiveImage(next: number | ((position: number) => number)) {
    setSelection((prev) => {
      const position = prev.gallery === galleryKey ? prev.index : 0
      return { gallery: galleryKey, index: typeof next === 'function' ? next(position) : next }
    })
  }

  /** Steps through the gallery, wrapping at both ends. */
  function stepMedia(delta: number) {
    const total = media.length
    if (total < 2) return
    setActiveImage((position) => (Math.min(position, total - 1) + delta + total) % total)
  }

  function handleTouchStart(e: React.TouchEvent) {
    setTouchStartX(e.touches[0]?.clientX ?? null)
  }

  /** 40px separates a swipe from an accidental tap during vertical scroll. */
  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartX == null) return
    const endX = e.changedTouches[0]?.clientX ?? touchStartX
    const delta = endX - touchStartX
    setTouchStartX(null)
    // Below the threshold this was a tap, not a swipe: on mobile that is how
    // the enlarged photo opens, since hover does not exist.
    if (Math.abs(delta) < 40) {
      // A tap on a video belongs to its own controls, not to the zoom.
      if (current?.type === 'image') setViewerOpen(true)
      return
    }
    stepMedia(delta < 0 ? 1 : -1)
  }

  const variantState = product?.hasVariants ? variantPurchaseState(product, variantSel) : null
  const outOfStock = product
    ? variantState
      ? variantState.kind === 'sold-out'
      : availableStock(product) <= 0
    : false
  // Variation not (fully) chosen, or a dead-end combination: ask for a choice,
  // never "Esgotado" while other variations have stock.
  const needsChoice = variantState?.kind === 'choose' || variantState?.kind === 'unavailable'
  // A product (or the chosen variation) left at R$ 0,00 has no price to charge.
  // `createOrder` refuses it anyway; refusing here spares the customer the
  // address, the shipping quote and a dead end at the last click.
  const unpriced = !hasSellablePrice(displayPrice)
  const compareAt = matched?.compareAtPrice ?? product?.compareAtPrice ?? null
  const onSale = compareAt != null && compareAt > displayPrice
  // What the customer pays online. The badge names the site percent only when
  // the crossed price is the selling price that percent came off — a "preço de"
  // is a different number, and the badge then states the real cut.
  const retailOffer = isWholesale
    ? null
    : shelfOffer({ listPrice: displayPrice, compareAt, promo })
  const shelfPay = retailOffer?.pay ?? displayPrice
  const priceBadge = retailOffer ? shelfBadgeText(retailOffer) : null
  const strike =
    retailOffer && retailOffer.kind !== 'plain'
      ? retailOffer.strike
      : isWholesale && onSale && compareAt != null
        ? compareAt
        : null
  // 10% off the selling price, same rounding as checkout. Not shown when the
  // price already on screen is lower (the site promo won, and they do not stack).
  const memberPrice = resolveShopDiscount({ subtotal: displayPrice, isMember: true }).total
  const memberSavesMore = displayPrice > 0 && memberPrice < shelfPay - 0.001
  const wholesalePrice = displayPrice * (1 - WHOLESALE_SHOP_DISCOUNT)
  const minQty =
    isWholesale && product ? Math.max(1, product.wholesaleMinQty ?? 1) : 1

  function handleAddToCart() {
    if (!product || outOfStock || needsChoice || unpriced || !canBuy) return
    if (product.hasVariants && !matched) {
      toast.error('Selecione a variação (cor/tamanho) antes de adicionar.')
      return
    }
    const qty = Math.max(quantity, minQty)
    addItem(product, qty, matched)
    const label = matched ? `${product.name} — ${matched.name}` : product.name
    toast.success(
      minQty > 1
        ? `${label} adicionado (mín. ${minQty} un. no atacado)`
        : `${label} adicionado ao carrinho`
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {product && (
        <SeoHead
          title={product.name}
          description={productSeoDescription(product)}
          // The wholesale page is the same product at another price: one
          // canonical keeps Google from splitting it into two thin pages.
          path={`/produto/${product.slug}`}
          image={product.images[0]}
          type="product"
          // Waits for the promotion: a list price in the offer would disagree
          // with the price on the page.
          jsonLd={isWholesale || promoLoading ? undefined : productSeoJsonLd(product, promo)}
        />
      )}
      {/* A missing product answers 200 (SPA): without noindex it is a soft 404. */}
      {notFound && (
        <SeoHead title="Produto não encontrado" path={`/produto/${slug ?? ''}`} noIndex />
      )}
      <ShopHeader isMember={isMember && !isWholesale} isWholesale={isWholesale} />

      <div className="mx-auto max-w-6xl px-4 py-6">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(-1)}
          className="mb-4 -ml-2 text-muted-foreground"
        >
          <ChevronLeft className="h-4 w-4" />
          Voltar
        </Button>

        {loading ? (
          <ProductDetailSkeleton />
        ) : loadFailed ? (
          <div className="flex flex-col items-center gap-4 py-20 text-center">
            <NonoMascot size={112} />
            <div>
              <h1 className="text-xl font-semibold">Não foi possível carregar o produto</h1>
              <p className="text-muted-foreground">Verifique sua conexão e tente de novo.</p>
            </div>
            <Button type="button" onClick={() => setReloadKey((k) => k + 1)}>
              Tentar de novo
            </Button>
          </div>
        ) : notFound || !product ? (
          <div className="flex flex-col items-center gap-4 py-20 text-center">
            <NonoMascot size={112} />
            <div>
              <h1 className="text-xl font-semibold">Produto não encontrado</h1>
              <p className="text-muted-foreground">
                Este produto pode ter saído do catálogo.
              </p>
            </div>
            <Button asChild>
              <Link to={isWholesale ? '/atacado' : '/'}>
                {isWholesale ? 'Voltar ao atacado' : 'Voltar para a loja'}
              </Link>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <div className="space-y-3">
              {/* bg-white: non-square photos leave a frame, and grey stained the
                  product. White blends into the shop card background. */}
              <div
                className={cn(
                  'relative aspect-square touch-pan-y select-none overflow-hidden rounded-xl border',
                  current?.type === 'video' ? 'bg-black' : 'bg-white'
                )}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                {current?.type === 'image' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setViewerOpen(true)}
                      aria-label="Ampliar foto"
                      className="block h-full w-full cursor-zoom-in overflow-hidden"
                    >
                      <HoverZoom
                        src={current.url}
                        alt={productPhotoAlt(
                          product.name,
                          matched?.name,
                          activeIndex,
                          displayImages.length
                        )}
                      />
                    </button>
                    <ZoomHint />
                  </>
                ) : current?.type === 'video' ? (
                  <ProductVideoSlide video={current.video} productName={product.name} />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <ImageOff className="h-16 w-16" />
                  </div>
                )}

                {media.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => stepMedia(-1)}
                      aria-label="Anterior"
                      className="absolute left-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white transition-colors hover:bg-black/60 sm:block"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepMedia(1)}
                      aria-label="Próximo"
                      className="absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white transition-colors hover:bg-black/60 sm:block"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                    <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5">
                      {media.map((item, i) => (
                        <span
                          key={`dot-${item.type === 'image' ? item.url : item.video.url}-${i}`}
                          className={cn(
                            'h-1.5 rounded-full transition-all',
                            i === activeIndex ? 'w-4 bg-primary' : 'w-1.5 bg-black/25'
                          )}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>

              {media.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {media.map((item, i) => (
                    <button
                      key={`${item.type === 'image' ? item.url : item.video.url}-${i}`}
                      type="button"
                      onClick={() => setActiveImage(i)}
                      aria-label={
                        item.type === 'image'
                          ? `Foto ${i + 1}`
                          : `Vídeo ${i - displayImages.length + 1}`
                      }
                      className={cn(
                        'h-16 w-16 shrink-0 overflow-hidden rounded-md border-2 transition-colors',
                        activeIndex === i ? 'border-primary' : 'border-transparent'
                      )}
                    >
                      {item.type === 'image' ? (
                        <img
                          src={item.url}
                          alt={productPhotoAlt(product.name, matched?.name, i, displayImages.length)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ProductVideoThumb video={item.video} />
                      )}
                    </button>
                  ))}
                </div>
              )}

              {viewerOpen && current?.type === 'image' && (
                <ProductImageViewer
                  images={displayImages}
                  index={activeIndex}
                  alt={productPhotoAlt(product.name, matched?.name)}
                  onIndexChange={setActiveImage}
                  onClose={() => setViewerOpen(false)}
                />
              )}
            </div>

            {/* Info */}
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center gap-2">
                {product.categoryName && (
                  <span className="text-xs uppercase tracking-wide text-muted-foreground">
                    {product.categoryName}
                  </span>
                )}
                {product.featured && <Badge variant="club">Destaque</Badge>}
              </div>

              <h1 className="mt-1 text-2xl font-heading font-bold sm:text-3xl">
                {product.name}
              </h1>

              {(product.ratingCount ?? 0) > 0 && (
                <div className="mt-2">
                  <StarRating
                    value={product.ratingAvg ?? 0}
                    size="sm"
                    showValue
                    count={product.ratingCount}
                  />
                </div>
              )}

              {product.sku && (
                <span className="mt-1 text-xs text-muted-foreground">SKU: {product.sku}</span>
              )}

              <div className="mt-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-3xl font-bold">{formatCurrency(shelfPay)}</span>
                  {strike != null && (
                    <span className="text-lg text-muted-foreground line-through">
                      {formatCurrency(strike)}
                    </span>
                  )}
                  {priceBadge && (
                    <Badge className="bg-accent text-accent-foreground">{priceBadge}</Badge>
                  )}
                  {retailOffer?.kind === 'site' && retailOffer.was != null && (
                    <span className="w-full text-sm text-muted-foreground">
                      de <span className="line-through">{formatCurrency(retailOffer.was)}</span>
                    </span>
                  )}
                  {product.hasVariants && product.priceFrom != null && !matched && (
                    <span className="text-sm text-muted-foreground">
                      a partir de{' '}
                      {formatCurrency(
                        isWholesale
                          ? product.priceFrom
                          : shelfOffer({
                              listPrice: product.priceFrom,
                              compareAt: product.compareAtPrice,
                              promo,
                            }).pay
                      )}
                    </span>
                  )}
                </div>

                <VariantPicker
                  product={product}
                  selected={variantSel}
                  onChange={setVariantSel}
                  matched={matched}
                  displayPrice={shelfPay}
                />

                {isWholesale ? (
                  isWholesaleApproved ? (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-green-500/30 bg-green-500/10 px-3 py-2">
                      <Badge className="bg-primary">−25% atacado</Badge>
                      <span className="text-sm">
                        Seu preço atacado:{' '}
                        <strong className="text-green-700 dark:text-green-600">
                          {formatCurrency(wholesalePrice)}
                        </strong>
                      </span>
                    </div>
                  ) : (
                    <Link
                      to="/atacado/entrar"
                      className="mt-3 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm transition-colors hover:bg-primary/10"
                    >
                      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                      <span>
                        Atacadistas aprovados ganham{' '}
                        <strong className="text-primary">25% de desconto</strong> (
                        {formatCurrency(wholesalePrice)})
                      </span>
                    </Link>
                  )
                ) : isMember && memberSavesMore ? (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-green-500/30 bg-green-500/10 px-3 py-2">
                    <MemberDiscountBadge />
                    <span className="text-sm">
                      Seu preço de membro:{' '}
                      <strong className="text-green-700 dark:text-green-600">{formatCurrency(memberPrice)}</strong>
                    </span>
                  </div>
                ) : memberSavesMore ? (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Membros do clube pagam <strong className="text-primary">{formatCurrency(memberPrice)}</strong>{' '}
                      ({MEMBER_DISCOUNT_PERCENT}% de desconto).{' '}
                      <a href={clubSignupUrl()} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
                        Conhecer o clube
                      </a>
                      {' · '}
                      <Link to="/entrar" className="text-muted-foreground hover:text-foreground">
                        Já sou membro: entrar
                      </Link>
                    </span>
                  </div>
                ) : null}
                {(isMember || (isWholesale && isWholesaleApproved)) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Desconto aplicado automaticamente no checkout.
                  </p>
                )}
                {isWholesale && minQty > 1 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Quantidade mínima no atacado: {minQty} un.
                  </p>
                )}
                {!canBuy && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Ainda não vendemos no atacado.{' '}
                    <Link to="/atacado/cadastro" className="font-medium text-primary hover:underline">
                      Cadastre o CNPJ
                    </Link>{' '}
                    e avisamos quando abrir.
                  </p>
                )}
              </div>

              <div className="mt-4 text-sm">
                {outOfStock ? (
                  <Badge variant="secondary">Esgotado</Badge>
                ) : variantState?.kind === 'choose' ? (
                  <span className="text-muted-foreground">
                    Falta escolher: {variantState.missing.join(' e ')}
                  </span>
                ) : variantState?.kind === 'unavailable' ? (
                  <span className="text-muted-foreground">
                    Indisponível nesta variação. Escolha outra.
                  </span>
                ) : unpriced ? (
                  <Badge variant="secondary">Indisponível — sem preço definido</Badge>
                ) : displayStock <= 5 ? (
                  <span className="text-yellow-700 dark:text-yellow-600">
                    Últimas {displayStock} unidades!
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-green-700 dark:text-green-600">
                    <Check className="h-4 w-4" /> Em estoque
                  </span>
                )}
              </div>

              {product.description && (
                <div className="mt-5">
                  <h2 className="mb-1 text-sm font-semibold">Descrição</h2>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                    {product.description}
                  </p>
                </div>
              )}

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex items-center rounded-md border">
                  <button
                    type="button"
                    aria-label="Diminuir quantidade"
                    className="flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={outOfStock || needsChoice || quantity <= 1}
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-12 text-center tabular-nums">{quantity}</span>
                  <button
                    type="button"
                    aria-label="Aumentar quantidade"
                    className="flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                    onClick={() => setQuantity((q) => Math.min(displayStock, q + 1))}
                    disabled={outOfStock || needsChoice || quantity >= displayStock}
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <Button
                  size="lg"
                  className="sm:flex-1"
                  onClick={handleAddToCart}
                  disabled={outOfStock || needsChoice || unpriced || !canBuy}
                >
                  <ShoppingCart className="h-5 w-5" />
                  {!canBuy
                    ? 'Em breve no atacado'
                    : outOfStock
                      ? 'Esgotado'
                      : needsChoice
                        ? 'Escolha a variação'
                        : unpriced
                        ? 'Indisponível'
                        : 'Adicionar ao carrinho'}
                </Button>

                {/* Out of stock is when saving matters most. */}
                <SaveProductButton
                  productId={product.id}
                  productName={product.name}
                  variant="full"
                />
              </div>

              <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 shrink-0 text-green-700 dark:text-green-500" />
                Compra segura. Frete pelos Correios. Pagamento via PIX ou cartão.
              </div>

              <PaymentTrustBadges className="mt-4" compact />

              {!user && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Login é opcional — serve apenas para aplicar seu desconto de membro.
                </p>
              )}
            </div>
          </div>
        )}

        {product && (
          <ProductReviews
            productSlug={product.slug}
            ratingAvg={product.ratingAvg}
            ratingCount={product.ratingCount}
          />
        )}

        {product && <ProductQuestions productSlug={product.slug} productId={product.id} />}

        {/*
          Two rows, in intent order: what other buyers put in the same basket
          comes before what merely looks similar. `related` is filtered against
          `alsoBought` because the same eight cards under two headings reads as
          a bug, and the guidance is 2-3 recommendation blocks per page at most.
        */}
        {product && alsoBought.length > 0 && (
          <section className="mt-12 border-t pt-10">
            <h2 className="mb-1 text-xl font-heading font-bold">Os clientes também compram</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Levados junto com este produto em outros pedidos
            </p>
            <ProductGrid
              products={alsoBought}
              loading={false}
              isMember={isMember && !isWholesale}
              isWholesale={isWholesale}
              isWholesaleApproved={isWholesaleApproved}
              canBuy={canBuy}
            />
          </section>
        )}

        {product && relatedToShow.length > 0 && (
          <section className="mt-12 border-t pt-10">
            <h2 className="mb-4 text-xl font-heading font-bold">Você também pode gostar</h2>
            <ProductGrid
              products={relatedToShow}
              loading={false}
              isMember={isMember && !isWholesale}
              isWholesale={isWholesale}
              isWholesaleApproved={isWholesaleApproved}
              canBuy={canBuy}
            />
          </section>
        )}
      </div>
    </div>
  )
}

/** Plain text, cut at a word: the product form keeps the admin's line breaks. */
function productSeoDescription(product: Product): string {
  const text = product.description?.replace(/\s+/g, ' ').trim()
  if (!text) {
    return `${product.name} na loja GeekPop & Toys — K-pop e colecionáveis com envio pelos Correios para todo o Brasil.`
  }
  if (text.length <= 160) return text
  const cut = text.slice(0, 159)
  const space = cut.lastIndexOf(' ')
  return `${space > 100 ? cut.slice(0, space) : cut}…`
}

function productSeoJsonLd(product: Product, promo: ShopPromoLike) {
  const origin = getCanonicalOrigin()
  const data = productJsonLd(product, origin, promo)
  return [
    ...(data ? [data] : []),
    breadcrumbJsonLd([{ name: product.name, path: `/produto/${product.slug}` }], origin),
  ]
}

function ProductDetailSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <div className="space-y-3">
        <Skeleton className="aspect-square w-full rounded-xl" />
        <div className="flex gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-16 rounded-md" />
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  )
}
