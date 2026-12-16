import { describe, it, expect } from 'vitest'
import {
  resolveShopDiscount,
  formatPercent,
  applyShopPromo,
  shelfBadgeText,
  shelfOffer,
  describeDiscountReason,
} from './shop-discount'

const PROMO_5 = { enabled: true, percent: 5 }
const PROMO_OFF = { enabled: false, percent: 5 }

describe('resolveShopDiscount', () => {
  it('takes nothing off when nothing applies', () => {
    expect(resolveShopDiscount({ subtotal: 100 })).toMatchObject({
      percent: 0,
      amount: 0,
      total: 100,
      label: null,
      reason: null,
    })
  })

  it('gives a non-member the online promotion', () => {
    expect(resolveShopDiscount({ subtotal: 100, promo: PROMO_5 })).toMatchObject({
      percent: 5,
      amount: 5,
      total: 95,
      reason: 'online',
    })
  })

  // The decision taken with the client: the site discount is a floor for people
  // who are not members, not a bonus on top of the club.
  it('does not stack the promotion on the member discount', () => {
    expect(
      resolveShopDiscount({ subtotal: 100, isMember: true, promo: PROMO_5 })
    ).toMatchObject({ percent: 10, amount: 10, total: 90, reason: 'member_10' })
  })

  it('lets the promotion win when it is the better offer', () => {
    expect(
      resolveShopDiscount({ subtotal: 100, isMember: true, promo: { enabled: true, percent: 20 } })
    ).toMatchObject({ percent: 20, amount: 20, reason: 'online' })
  })

  it('lets a coupon beat both', () => {
    expect(
      resolveShopDiscount({
        subtotal: 100,
        isMember: true,
        promo: PROMO_5,
        coupon: { code: 'verao30', percent: 30 },
      })
    ).toMatchObject({ percent: 30, amount: 30, total: 70, reason: 'coupon' })
  })

  it('names the coupon in upper case on the line', () => {
    const result = resolveShopDiscount({
      subtotal: 100,
      coupon: { code: 'verao30', percent: 30 },
    })
    expect(result.label).toBe('Cupom VERAO30 (30%)')
  })

  it('adds a summing coupon on top of the site discount', () => {
    expect(
      resolveShopDiscount({
        subtotal: 100,
        promo: PROMO_5,
        coupon: { code: 'diana5%off', percent: 5, stacks: true },
      })
    ).toMatchObject({
      percent: 10,
      amount: 10,
      total: 90,
      reason: 'stacked',
      label: 'Desconto do site (5%) + cupom DIANA5%OFF (5%)',
    })
  })

  it('adds a summing coupon on top of the member discount', () => {
    expect(
      resolveShopDiscount({
        subtotal: 100,
        isMember: true,
        promo: PROMO_5,
        coupon: { code: 'DIANA5%OFF', percent: 5, stacks: true },
      })
    ).toMatchObject({ percent: 15, amount: 15, total: 85, reason: 'stacked' })
  })

  it('ignores a coupon worth nothing', () => {
    expect(
      resolveShopDiscount({ subtotal: 100, promo: PROMO_5, coupon: { code: 'X', percent: 0 } })
    ).toMatchObject({ reason: 'online' })
  })

  it('ignores a promotion that is switched off', () => {
    expect(resolveShopDiscount({ subtotal: 100, promo: PROMO_OFF })).toMatchObject({
      percent: 0,
      reason: null,
    })
  })

  describe('wholesale', () => {
    it('applies 25% to an approved account', () => {
      expect(
        resolveShopDiscount({ subtotal: 100, isWholesale: true, isWholesaleApproved: true })
      ).toMatchObject({ percent: 25, amount: 25, total: 75, reason: 'wholesale_25' })
    })

    it('gives an unapproved account nothing', () => {
      expect(
        resolveShopDiscount({ subtotal: 100, isWholesale: true, isWholesaleApproved: false })
      ).toMatchObject({ percent: 0, total: 100, reason: null })
    })

    // B2B pricing is its own thing: a retail coupon must not reach it, which is
    // also what the server does.
    it('never sees the promotion or a coupon', () => {
      expect(
        resolveShopDiscount({
          subtotal: 100,
          isWholesale: true,
          isWholesaleApproved: true,
          isMember: true,
          promo: { enabled: true, percent: 80 },
          coupon: { code: 'BIG', percent: 80 },
        })
      ).toMatchObject({ percent: 25, reason: 'wholesale_25' })
    })
  })

  describe('money', () => {
    it('rounds to cents', () => {
      // 33.33 * 5% = 1.6665
      expect(resolveShopDiscount({ subtotal: 33.33, promo: PROMO_5 }).amount).toBe(1.67)
    })

    it('never takes a discount off a negative or broken subtotal', () => {
      expect(resolveShopDiscount({ subtotal: -50, promo: PROMO_5 }).total).toBe(0)
      expect(resolveShopDiscount({ subtotal: Number.NaN, promo: PROMO_5 }).total).toBe(0)
    })
  })
})

describe('describeDiscountReason', () => {
  it('names a summing coupon next to the site discount', () => {
    expect(describeDiscountReason('online+coupon_DIANA5%OFF')).toBe(
      'Desconto do site + cupom DIANA5%OFF'
    )
  })

  it('names a summing coupon next to the club discount', () => {
    expect(describeDiscountReason('member_10+coupon_DIANA5%OFF')).toBe(
      'Desconto clube (10%) + cupom DIANA5%OFF'
    )
  })

  it('keeps store credit as its own line when it shares the reason', () => {
    expect(describeDiscountReason('member_10+store_credit', 8)).toBe('Descontos')
    expect(describeDiscountReason('store_credit')).toBe('Crédito de avaliação')
  })
})

describe('formatPercent', () => {
  it.each([
    [5, '5'],
    [10, '10'],
    [7.5, '7,5'],
  ])('%s renders as %s', (input, expected) => {
    expect(formatPercent(input)).toBe(expected)
  })
})

describe('applyShopPromo', () => {
  it('rewrites the list price as the online price', () => {
    expect(applyShopPromo(100, PROMO_5)).toEqual({ price: 95, listPrice: 100, percent: 5 })
  })

  // The page, the card and the Offer must show what the checkout charges for
  // one unit: subtotal minus the rounded discount, as order.service does.
  it.each([
    [199.9, 189.9],
    [99.9, 94.9],
    [69.9, 66.4],
    [119.9, 113.9],
    [349.9, 332.4],
    [89.9, 85.4],
    [19.9, 18.9],
    [599.9, 569.9],
    [9.9, 9.4],
    [125.9, 119.6],
  ])('prices %s at 5%% like the checkout: %s', (list, expected) => {
    expect(applyShopPromo(list, PROMO_5)?.price).toBe(expected)
    expect(applyShopPromo(list, PROMO_5)?.price).toBe(
      resolveShopDiscount({ subtotal: list, promo: PROMO_5 }).total
    )
  })

  it('returns null when there is no promotion, so callers keep their markup', () => {
    expect(applyShopPromo(100, PROMO_OFF)).toBeNull()
    expect(applyShopPromo(100, null)).toBeNull()
    expect(applyShopPromo(100, { enabled: true, percent: 0 })).toBeNull()
  })

  it('refuses a price it cannot discount', () => {
    expect(applyShopPromo(0, PROMO_5)).toBeNull()
    expect(applyShopPromo(Number.NaN, PROMO_5)).toBeNull()
  })

  // Same ceiling as the server: a settings row edited by hand cannot make the
  // storefront quote a negative price.
  it('caps a poisoned percentage at 90', () => {
    expect(applyShopPromo(100, { enabled: true, percent: 500 })).toEqual({
      price: 10,
      listPrice: 100,
      percent: 90,
    })
  })
})

describe('shelfOffer', () => {
  // The site percent is allowed next to the selling price it came off.
  it('names the site percent when that is the whole discount', () => {
    const offer = shelfOffer({ listPrice: 69.9, promo: PROMO_5 })
    expect(offer).toEqual({ kind: 'site', pay: 66.4, strike: 69.9, percent: 5, was: null })
    expect(shelfBadgeText(offer)).toBe('−5% no site')
  })

  // 5% of R$ 99,90 is R$ 94,90. The page charged R$ 66,40 (5% off the R$ 69,90
  // selling price) and still printed "−5%" beside R$ 99,90. The 5% stays on
  // R$ 69,90; R$ 99,90 is only the older price, with no percent of its own.
  it('does not treat the older price as the base of the site percent', () => {
    const offer = shelfOffer({ listPrice: 69.9, compareAt: 99.9, promo: PROMO_5 })
    expect(offer).toEqual({
      kind: 'site',
      pay: 66.4,
      strike: 69.9,
      percent: 5,
      was: 99.9,
    })
    expect(shelfBadgeText(offer)).toBe('−5% no site')
    expect(offer.kind === 'site' && offer.strike).toBe(69.9)
  })

  it('keeps the compare-at cut when the site promo is off', () => {
    const offer = shelfOffer({ listPrice: 69.9, compareAt: 99.9, promo: PROMO_OFF })
    expect(offer).toMatchObject({ kind: 'markdown', pay: 69.9, strike: 99.9 })
    expect(shelfBadgeText(offer)).toBe('−30%')
  })

  it('ignores a compare-at that is not above the selling price', () => {
    expect(shelfOffer({ listPrice: 69.9, compareAt: 50, promo: PROMO_5 })).toEqual({
      kind: 'site',
      pay: 66.4,
      strike: 69.9,
      percent: 5,
      was: null,
    })
  })

  it('has nothing to badge on an unpriced product', () => {
    expect(shelfOffer({ listPrice: 0, compareAt: 99.9, promo: PROMO_5 })).toEqual({
      kind: 'plain',
      pay: 0,
    })
    expect(shelfBadgeText({ kind: 'plain', pay: 0 })).toBeNull()
  })
})
