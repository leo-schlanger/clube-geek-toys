import { Link } from 'react-router-dom'
import { ShoppingCart, ImageOff } from 'lucide-react'
import { toast } from 'sonner'
import type { Product } from '../../types'
import { Card, CardContent } from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { formatCurrency, cn } from '../../lib/utils'
import { useCart } from '../../contexts/CartContext'
import { WHOLESALE_SHOP_DISCOUNT } from '../../types'
import { resolveShopDiscount, shelfBadgeText, shelfOffer } from '../../lib/shop-discount'
import { useShopPromo } from '../../hooks/useShopPromo'
import { MemberDiscountBadge } from './MemberDiscountBadge'
import { SaveProductButton } from './SaveProductButton'
import { availableStock, hasSellablePrice } from '../../lib/products'
import { PRODUCT_CARD_SIZES, productCardSrcSet } from '../../lib/product-thumb'

interface ProductCardProps {
  product: Product
  /** Active member: shows the price with a discount preview. */
  isMember?: boolean
  /** Wholesale channel: /atacado/produto link, 25% preview, min qty. */
  isWholesale?: boolean
  /** Approved wholesale account: shows the price at -25%. */
  isWholesaleApproved?: boolean
  /** Closed channel (wholesale sales off): catalogue with no buy button. */
  canBuy?: boolean
}

/**
 * Storefront card. Links to the product page and adds straight to the cart.
 * Any discount shown is a preview; the real one is computed server-side.
 */
export function ProductCard({
  product,
  isMember = false,
  isWholesale = false,
  isWholesaleApproved = false,
  canBuy = true,
}: ProductCardProps) {
  const { addItem } = useCart()
  const { promo } = useShopPromo()

  const image = product.images?.[0] ?? null
  const srcSet = productCardSrcSet(image)
  const outOfStock = availableStock(product) <= 0
  const onSale = product.compareAtPrice != null && product.compareAtPrice > product.price

  // The price the customer actually pays online. Wholesale is priced by its own
  // channel and never sees this. A product with variants is quoted "a partir
  // de" its cheapest SKU, so the promotion comes off that same figure.
  const listPrice =
    product.hasVariants && product.priceFrom != null ? product.priceFrom : product.price
  // A product left at R$ 0,00 has no price to charge, so it cannot be sold —
  // see `hasSellablePrice`. Shown, but not buyable.
  const unpriced = !hasSellablePrice(listPrice)
  // Retail: one price, one strike, one badge that describes that pair.
  // Wholesale keeps its own 25% and does not wear the site percent.
  const retailOffer = isWholesale
    ? null
    : shelfOffer({ listPrice, compareAt: product.compareAtPrice, promo })
  const shownPrice = retailOffer?.pay ?? listPrice
  const strikePrice =
    retailOffer && retailOffer.kind !== 'plain'
      ? retailOffer.strike
      : onSale && !product.hasVariants
        ? product.compareAtPrice
        : null
  const priceBadge = retailOffer ? shelfBadgeText(retailOffer) : null

  // 10% off the selling price, same rounding as checkout. Hidden when that
  // number is not below the price already on the card (a bigger site promo).
  const memberPrice = resolveShopDiscount({ subtotal: listPrice, isMember: true }).total
  const memberSavesMore = listPrice > 0 && memberPrice < shownPrice - 0.001
  const wholesalePrice = product.price * (1 - WHOLESALE_SHOP_DISCOUNT)
  const minQty = isWholesale ? Math.max(1, product.wholesaleMinQty ?? 1) : 1
  const href = isWholesale ? `/atacado/produto/${product.slug}` : `/produto/${product.slug}`

  function handleAdd(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (outOfStock || unpriced || !canBuy) return
    addItem(product, minQty)
    toast.success(
      minQty > 1
        ? `${product.name} adicionado (${minQty} un. mín. atacado)`
        : `${product.name} adicionado ao carrinho`
    )
  }

  return (
    <Card className="group relative flex h-full flex-col overflow-hidden transition-all hover:border-primary/50 hover:shadow-lg">
      <Link to={href} className="relative block aspect-square overflow-hidden bg-muted">
        {image ? (
          <img
            src={image}
            srcSet={srcSet}
            sizes={srcSet ? PRODUCT_CARD_SIZES : undefined}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            onError={(e) => {
              const el = e.currentTarget
              // No thumbnail for this photo yet: retry with the original alone.
              if (el.srcset) {
                el.removeAttribute('srcset')
                el.removeAttribute('sizes')
                el.src = image
                return
              }
              el.style.display = 'none'
              const fallback = el.nextElementSibling as HTMLElement | null
              // Swap, not remove: tailwind-merge drops `flex` next to `hidden`,
              // so removing `hidden` left a block box with the icon off-centre.
              fallback?.classList.replace('hidden', 'flex')
            }}
          />
        ) : null}
        <div
          className={cn(
            'h-full w-full flex-col items-center justify-center gap-1.5 bg-muted text-muted-foreground',
            image ? 'absolute inset-0 hidden' : 'flex'
          )}
        >
          <ImageOff className="h-10 w-10 opacity-60" />
          <span className="text-xs font-medium uppercase tracking-wide">Sem foto</span>
        </div>

        <div className="absolute left-2 top-2 flex flex-col gap-1">
          {product.featured && <Badge variant="club">Destaque</Badge>}
          {onSale && <Badge variant="destructive">Promo</Badge>}
          {priceBadge && (
            <Badge className="bg-accent text-accent-foreground">{priceBadge}</Badge>
          )}
          {isWholesale && (
            <Badge className="bg-primary text-primary-foreground">Atacado</Badge>
          )}
        </div>

        {(outOfStock || unpriced) && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-[1px]">
            <Badge variant="secondary" className="text-sm">
              {outOfStock ? 'Esgotado' : 'Indisponível'}
            </Badge>
          </div>
        )}
      </Link>

      {/* Outside the <Link>: nesting a button in an anchor is invalid HTML and
          the click would navigate. Sits on the image, opposite the badges.
          Wholesale does not save — purchase there is by approved CNPJ. */}
      {!isWholesale && (
        <SaveProductButton
          productId={product.id}
          productName={product.name}
          className="absolute right-2 top-2 z-10 shadow-xs"
        />
      )}

      <CardContent className="flex flex-1 flex-col gap-2 p-4">
        <Link to={href} className="flex-1">
          {product.categoryName && (
            <span className="text-xs uppercase tracking-wide text-muted-foreground">
              {product.categoryName}
            </span>
          )}
          <h3 className="line-clamp-2 font-medium leading-snug text-foreground transition-colors group-hover:text-primary">
            {product.name}
          </h3>
        </Link>

        <div className="mt-1 flex flex-col gap-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
            {product.hasVariants && product.priceFrom != null && (
              <span className="w-full text-xs font-medium text-muted-foreground">a partir de</span>
            )}
            <span className="whitespace-nowrap text-lg font-bold text-foreground">
              {formatCurrency(shownPrice)}
            </span>
            {strikePrice != null && (
              <span className="whitespace-nowrap text-sm text-muted-foreground line-through">
                {formatCurrency(strikePrice)}
              </span>
            )}
            {retailOffer?.kind === 'site' && retailOffer.was != null && (
              <span className="w-full text-xs text-muted-foreground">
                de{' '}
                <span className="line-through">{formatCurrency(retailOffer.was)}</span>
              </span>
            )}
          </div>
          {product.hasVariants && (
            <span className="text-xs text-muted-foreground">Várias opções</span>
          )}

          {isWholesale ? (
            isWholesaleApproved ? (
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs">
                  −25% atacado
                </Badge>
                <span className="text-sm font-semibold text-green-700 dark:text-green-600">
                  {formatCurrency(wholesalePrice)}
                </span>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">
                Atacadistas pagam {formatCurrency(wholesalePrice)}
              </span>
            )
          ) : isMember && memberSavesMore ? (
            <div className="flex items-center gap-2">
              <MemberDiscountBadge />
              <span className="text-sm font-semibold text-green-700 dark:text-green-600">
                {formatCurrency(memberPrice)}
              </span>
            </div>
          ) : !isMember && memberSavesMore ? (
            <span className="text-xs text-muted-foreground">
              Membros pagam {formatCurrency(memberPrice)}
            </span>
          ) : null}

          {isWholesale && minQty > 1 && (
            <span className="text-xs text-muted-foreground">Mín. {minQty} un.</span>
          )}
        </div>

        <Button
          onClick={handleAdd}
          disabled={outOfStock || unpriced || !canBuy}
          className={cn('mt-2 w-full', (outOfStock || unpriced || !canBuy) && 'opacity-60')}
          size="sm"
        >
          <ShoppingCart className="h-4 w-4" />
          {!canBuy
            ? 'Em breve'
            : outOfStock
              ? 'Esgotado'
              : unpriced
                ? 'Indisponível'
                : 'Adicionar'}
        </Button>
      </CardContent>
    </Card>
  )
}

export default ProductCard
