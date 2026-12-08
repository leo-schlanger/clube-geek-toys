import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  VariantPicker,
  matchVariant,
  resolveVariantImages,
  variantPurchaseState,
  initialVariantSelection,
} from './VariantPicker'
import type { Product } from '../../types'

const product: Product = {
  id: 'p1',
  name: 'Bolsa',
  slug: 'bolsa',
  description: null,
  price: 80,
  compareAtPrice: null,
  categoryId: null,
  images: ['https://example.com/listing.jpg'],
  stock: 5,
  sku: null,
  active: true,
  featured: false,
  hasVariants: true,
  variantAxes: [
    { name: 'Cor', options: ['Rosa', 'Preto'] },
    { name: 'Tamanho', options: ['P', 'M'] },
  ],
  variants: [
    {
      id: 'v1',
      productId: 'p1',
      name: 'Rosa / P',
      options: { Cor: 'Rosa', Tamanho: 'P' },
      sku: 'BP',
      price: 80,
      compareAtPrice: null,
      stock: 2,
      images: ['https://example.com/rosa.jpg'],
      active: true,
      sortOrder: 0,
    },
    {
      id: 'v2',
      productId: 'p1',
      name: 'Preto / M',
      options: { Cor: 'Preto', Tamanho: 'M' },
      sku: 'BM',
      price: 90,
      compareAtPrice: null,
      stock: 0,
      images: ['https://example.com/preto.jpg'],
      active: true,
      sortOrder: 1,
    },
  ],
  createdAt: '',
  updatedAt: '',
}

describe('VariantPicker / matchVariant', () => {
  it('matchVariant resolves combination', () => {
    expect(matchVariant(product, { Cor: 'Rosa', Tamanho: 'P' })?.id).toBe('v1')
    expect(matchVariant(product, { Cor: 'Preto', Tamanho: 'M' })?.stock).toBe(0)
    expect(matchVariant(product, { Cor: 'Rosa' })).toBeNull()
  })

  it('renders axes and selects option', () => {
    const onChange = vi.fn()
    render(
      <VariantPicker
        product={product}
        selected={{ Cor: 'Rosa', Tamanho: 'P' }}
        onChange={onChange}
        matched={product.variants![0]}
      />
    )
    expect(screen.getByText('Variações')).toBeInTheDocument()
    expect(screen.getByText('Rosa')).toBeInTheDocument()
    // Preto is unavailable (stock 0 / no valid combo with Tamanho P) — toggle selected Rosa instead
    fireEvent.click(screen.getByRole('button', { name: /Rosa/i }))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ Cor: '', Tamanho: 'P' })
    )
  })

  it('shows image swatches when variants have photos', () => {
    render(
      <VariantPicker
        product={product}
        selected={{ Cor: 'Rosa', Tamanho: 'P' }}
        onChange={vi.fn()}
        matched={product.variants![0]}
      />
    )
    const imgs = screen.getAllByRole('img')
    expect(imgs.length).toBeGreaterThan(0)
  })

  it('resolveVariantImages prefers matched, then partial, then listing', () => {
    expect(resolveVariantImages(product, { Cor: 'Rosa', Tamanho: 'P' }, product.variants![0])).toEqual([
      'https://example.com/rosa.jpg',
    ])
    expect(resolveVariantImages(product, { Cor: 'Preto' }, null)).toEqual([
      'https://example.com/preto.jpg',
    ])
    expect(resolveVariantImages(product, {}, null)).toEqual(['https://example.com/listing.jpg'])
  })
})

describe('variantPurchaseState (family)', () => {
  const axes = [
    { name: 'Cor', options: ['Rosa', 'Preto'] },
    { name: 'Tamanho', options: ['P', 'M'] },
  ]
  const combos = axes[0].options.flatMap((c) => axes[1].options.map((t) => ({ Cor: c, Tamanho: t })))
  // Each combo: absent, inactive, 0 stock, in stock (4^4 = 256 catalogues).
  const states = ['absent', 'inactive', 'zero', 'stock'] as const
  const catalogues: (typeof states)[number][][] = []
  for (let n = 0; n < 4 ** combos.length; n++) {
    catalogues.push(combos.map((_, i) => states[Math.floor(n / 4 ** i) % 4]))
  }
  // Each axis: unset or any option (3 × 3 = 9 selections).
  const selections = ['', ...axes[0].options].flatMap((c) =>
    ['', ...axes[1].options].map((t) => ({ Cor: c, Tamanho: t }))
  )

  function build(cat: (typeof states)[number][]): Product {
    return {
      ...product,
      variantAxes: axes,
      variants: combos.flatMap((opts, i) =>
        cat[i] === 'absent'
          ? []
          : [
              {
                id: `v${i}`,
                productId: 'p1',
                name: `${opts.Cor} / ${opts.Tamanho}`,
                options: opts,
                sku: null,
                price: 80,
                compareAtPrice: null,
                stock: cat[i] === 'stock' ? 7 : 0,
                images: [],
                active: cat[i] !== 'inactive',
                sortOrder: i,
              },
            ]
      ),
    }
  }

  it('is "sold-out" only when no active variant has stock, for every catalogue × selection', () => {
    let checked = 0
    for (const cat of catalogues) {
      const p = build(cat)
      const anyStock = cat.includes('stock')
      for (const sel of selections) {
        const state = variantPurchaseState(p, sel)
        const complete = Boolean(sel.Cor && sel.Tamanho)
        const own = complete
          ? cat[combos.findIndex((c) => c.Cor === sel.Cor && c.Tamanho === sel.Tamanho)]
          : null
        const expected = !anyStock
          ? 'sold-out'
          : !complete
            ? 'choose'
            : own === 'stock'
              ? 'ok'
              : 'unavailable'
        expect(state.kind, JSON.stringify({ cat, sel })).toBe(expected)
        checked++
      }
    }
    expect(checked).toBe(256 * 9)
  })

  it('initialVariantSelection lands on the first in-stock combination', () => {
    for (const cat of catalogues) {
      const p = build(cat)
      const sel = initialVariantSelection(p)
      const firstInStock = cat.indexOf('stock')
      if (firstInStock < 0) expect(sel).toEqual({ Cor: 'Rosa', Tamanho: 'P' })
      else {
        expect(sel, JSON.stringify(cat)).toEqual(combos[firstInStock])
        expect(variantPurchaseState(p, sel).kind).toBe('ok')
      }
    }
  })
})
