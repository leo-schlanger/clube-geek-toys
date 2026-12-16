import { MEMBER_SHOP_DISCOUNT, WHOLESALE_SHOP_DISCOUNT } from '../types'

/**
 * What the customer will be charged, worked out on screen.
 *
 * **The server is the authority.** `order.service` prices every order again
 * from the database and never trusts a number sent by the browser; this exists
 * so the cart, the drawer and the checkout can *show* the same figure before
 * the order is placed. It mirrors `promo.service.pickBestDiscount` on purpose —
 * if the two ever disagree, the server is right and this is the bug.
 *
 * It lives in one file because the rule used to be written out three times
 * (cart page, cart drawer, checkout). Adding the online promotion to three
 * copies is how one of them ends up quietly a percent behind.
 *
 * ## The rule
 *
 * Wholesale replaces the whole set with its own 25%. On retail the member
 * discount and the online promotion do not stack: the largest wins. A coupon
 * joins that contest unless `stacks` is set, in which case its percent is
 * added on top of the winner. The default is off.
 */

export interface ShopPromoLike {
  enabled: boolean
  /** Percentage points, 0–90. */
  percent: number
}

export interface AppliedCouponLike {
  code: string
  /** Percentage points, 0–90. */
  percent: number
  /** Added on top of the discount that already applies. Default off. */
  stacks?: boolean
}

export interface ShopDiscountInput {
  subtotal: number
  isWholesale?: boolean
  isWholesaleApproved?: boolean
  isMember?: boolean
  promo?: ShopPromoLike | null
  coupon?: AppliedCouponLike | null
}

export interface ShopDiscountResult {
  /** Percentage points actually applied. 0 when nothing applies. */
  percent: number
  /** Currency amount taken off the goods. Never off the shipping. */
  amount: number
  /** Goods after the discount. Shipping is added later, by the caller. */
  total: number
  /** What to print next to the discount line, or null when there is none. */
  label: string | null
  /** Machine-readable winner, matching the server's `discount_reason`. */
  reason: 'wholesale_25' | 'member_10' | 'online' | 'coupon' | 'stacked' | null
}

const NOTHING: ShopDiscountResult = {
  percent: 0,
  amount: 0,
  total: 0,
  label: null,
  reason: null,
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function resolveShopDiscount(input: ShopDiscountInput): ShopDiscountResult {
  const subtotal = Number.isFinite(input.subtotal) ? Math.max(0, input.subtotal) : 0

  if (input.isWholesale) {
    // The wholesale channel never sees a coupon or the site promotion.
    const percent = input.isWholesaleApproved ? WHOLESALE_SHOP_DISCOUNT * 100 : 0
    if (percent <= 0) return { ...NOTHING, total: subtotal }
    const amount = round2(subtotal * (percent / 100))
    return {
      percent,
      amount,
      total: round2(subtotal - amount),
      label: `Desconto atacado (${Math.round(percent)}%)`,
      reason: 'wholesale_25',
    }
  }

  // Order matters on a tie: the member discount is credited first, because it
  // is the one the customer would lose by cancelling the plan.
  const candidates: { percent: number; label: string; reason: ShopDiscountResult['reason'] }[] = []

  if (input.isMember) {
    const percent = MEMBER_SHOP_DISCOUNT * 100
    candidates.push({
      percent,
      label: `Desconto membro (${Math.round(percent)}%)`,
      reason: 'member_10',
    })
  }
  if (input.promo?.enabled && input.promo.percent > 0) {
    candidates.push({
      percent: input.promo.percent,
      label: `Desconto do site (${formatPercent(input.promo.percent)}%)`,
      reason: 'online',
    })
  }
  const coupon =
    input.coupon && input.coupon.percent > 0
      ? {
          code: input.coupon.code.toUpperCase(),
          percent: Math.min(90, input.coupon.percent),
          stacks: input.coupon.stacks === true,
        }
      : null

  if (coupon && !coupon.stacks) {
    candidates.push({
      percent: coupon.percent,
      label: `Cupom ${coupon.code} (${formatPercent(coupon.percent)}%)`,
      reason: 'coupon',
    })
  }

  let best: (typeof candidates)[number] | null = null
  for (const c of candidates) {
    if (!best || c.percent > best.percent) best = c
  }

  if (coupon?.stacks) {
    const basePercent = best?.percent ?? 0
    const combined = Math.min(90, basePercent + coupon.percent)
    if (combined > basePercent) {
      const amount = round2(subtotal * (combined / 100))
      const couponLabel = `cupom ${coupon.code} (${formatPercent(coupon.percent)}%)`
      return {
        percent: combined,
        amount,
        total: round2(subtotal - amount),
        label: best ? `${best.label} + ${couponLabel}` : `Cupom ${coupon.code} (${formatPercent(coupon.percent)}%)`,
        reason: best ? 'stacked' : 'coupon',
      }
    }
  }

  if (!best) return { ...NOTHING, total: subtotal }

  const amount = round2(subtotal * (best.percent / 100))
  return {
    percent: best.percent,
    amount,
    total: round2(subtotal - amount),
    label: best.label,
    reason: best.reason,
  }
}

/** `5` stays `5`, `7.5` becomes `7,5` — no trailing `,0` on whole numbers. */
export function formatPercent(percent: number): string {
  return Number.isInteger(percent) ? String(percent) : String(percent).replace('.', ',')
}

/**
 * Turns a stored `discount_reason` into something a customer can read.
 *
 * The confirmation used to print "Desconto clube 10%" for *any* discount,
 * because the club discount was the only one that existed. It now has to name
 * the online promotion and coupons too, and a wrong label on a receipt is a
 * support message.
 */
export function describeDiscountReason(
  reason: string | null | undefined,
  storeCreditApplied = 0
): string {
  if (!reason) return 'Desconto'

  const tokens = reason.split('+')
  const hasCreditToken = tokens.includes('store_credit')
  const couponToken = tokens.find((token) => token.startsWith('coupon_'))
  const base = tokens.find((token) => token !== 'store_credit' && !token.startsWith('coupon_'))

  // Credit plus anything else is more than one thing on the line. The amount
  // is what the checkout actually applied; a reason that only mentions credit
  // still names it when that amount was not passed.
  if (hasCreditToken && storeCreditApplied > 0 && (base || couponToken)) return 'Descontos'
  if (hasCreditToken && !base && !couponToken) return 'Crédito de avaliação'

  const couponName = couponToken ? couponToken.slice('coupon_'.length) : null
  if (base && couponName) {
    if (base === 'member_10') {
      return `Desconto clube (${Math.round(MEMBER_SHOP_DISCOUNT * 100)}%) + cupom ${couponName}`
    }
    if (base === 'online') return `Desconto do site + cupom ${couponName}`
    return `Desconto + cupom ${couponName}`
  }
  if (base === 'wholesale_25') return 'Desconto atacado (25%)'
  if (base === 'member_10') return `Desconto clube (${Math.round(MEMBER_SHOP_DISCOUNT * 100)}%)`
  if (base === 'online') return 'Desconto do site'
  if (couponName) return `Cupom ${couponName}`
  return 'Desconto'
}

/**
 * The list price rewritten as the online price.
 *
 * The promotion was live and correct for two days and still read as "não foi
 * aplicado", because it only ever appeared in the basket: the catalogue went on
 * printing the counter price, so the one place a customer compares prices never
 * moved. The shop was asked to *be* cheaper online, not to reveal it at
 * checkout.
 *
 * Display only, like every other price on the storefront — `order.service`
 * prices the order again and is the authority. Returns `null` when there is no
 * promotion, so the caller keeps its existing markup untouched.
 *
 * The member discount is deliberately *not* folded in here. It is worked out
 * from the list price by the caller and shown on its own line, because the two
 * do not stack: 10% instead of 5%, never 14.5%.
 */
export function applyShopPromo(
  listPrice: number,
  promo: ShopPromoLike | null | undefined
): { price: number; listPrice: number; percent: number } | null {
  if (!promo?.enabled || !(promo.percent > 0)) return null
  if (!Number.isFinite(listPrice) || listPrice <= 0) return null
  const percent = Math.min(90, promo.percent)
  // One unit priced exactly as the checkout prices it (subtotal minus the
  // rounded discount): 199,90 at 5% is 189,90, not round(189,905) = 189,91.
  const price = resolveShopDiscount({ subtotal: listPrice, promo: { enabled: true, percent } }).total
  return {
    price,
    listPrice: round2(listPrice),
    percent,
  }
}

/**
 * The price, the crossed-out number and the badge, as one claim.
 *
 * A "preço de" is an older price. The site percent comes off the selling
 * price, not off that older number. Printing "−5%" next to R$ 99,90 while
 * charging R$ 66,40 (5% off R$ 69,90) names a 5% discount and gives about
 * 33%. The site percent is printed only beside the selling price it came
 * off. The older price, when it is higher still, is a separate "de" with
 * no percent of its own. The reais stay what the checkout charges.
 */
export type ShelfOffer =
  | { kind: 'plain'; pay: number }
  | { kind: 'site'; pay: number; strike: number; percent: number; was: number | null }
  | { kind: 'markdown'; pay: number; strike: number; percent: number }

export function shelfOffer(input: {
  listPrice: number
  compareAt?: number | null
  promo?: ShopPromoLike | null
}): ShelfOffer {
  const list = Number.isFinite(input.listPrice) && input.listPrice > 0 ? input.listPrice : 0
  if (list <= 0) return { kind: 'plain', pay: 0 }

  const promo = applyShopPromo(list, input.promo)
  const pay = promo?.price ?? round2(list)
  const compare = input.compareAt
  const older =
    compare != null && Number.isFinite(compare) && compare > list && compare > pay
      ? round2(compare)
      : null

  if (promo && promo.listPrice > pay) {
    // The older price stays visible, but not as the base of this percent.
    return {
      kind: 'site',
      pay,
      strike: promo.listPrice,
      percent: promo.percent,
      was: older != null && older > promo.listPrice ? older : null,
    }
  }

  if (older != null) {
    const percent = Math.round((1 - pay / older) * 1000) / 10
    if (percent > 0) return { kind: 'markdown', pay, strike: older, percent }
  }

  return { kind: 'plain', pay }
}

/** Badge copy for `shelfOffer`. Null when there is nothing to explain. */
export function shelfBadgeText(offer: ShelfOffer): string | null {
  if (offer.kind === 'plain') return null
  if (offer.kind === 'site') return `−${formatPercent(offer.percent)}% no site`
  return `−${formatPercent(offer.percent)}%`
}
