import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const addItem = vi.fn()

vi.mock('../../contexts/CartContext', () => ({
  useCart: () => ({ addItem, items: [], count: 0, subtotal: 0, channel: 'retail', removeItem: vi.fn(), setQuantity: vi.fn(), clear: vi.fn() }),
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

// The card prices itself with the online promotion, which is admin-configurable.
// Mutable so a test can turn it on without a QueryClientProvider.
const promoState = {
  promo: { enabled: false, percent: 0, bannerEnabled: false, bannerText: '' },
  loading: false,
}
vi.mock('../../hooks/useShopPromo', () => ({
  useShopPromo: () => promoState,
}))

// The card carries the save button, which reads the account and fetches saved
// ids. The focus here is the storefront, so it renders as a visitor; its own
// behaviour is covered in SaveProductButton.test.tsx.
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../../lib/profile', () => ({
  saveProduct: vi.fn(),
  unsaveProduct: vi.fn(),
  loadSavedIds: vi.fn(async () => new Set<string>()),
  markSavedInCache: vi.fn(),
}))

import { ProductCard } from './ProductCard'
import { toast } from 'sonner'

const product = {
  id: 'p1',
  name: 'Photocard X',
  slug: 'photocard-x',
  description: null,
  price: 100,
  compareAtPrice: 120,
  categoryId: null,
  categoryName: 'Música',
  images: ['https://example.com/a.jpg'],
  stock: 10,
  sku: 'SKU1',
  active: true,
  featured: true,
  wholesaleEnabled: true,
  wholesaleMinQty: 3,
  createdAt: '',
  updatedAt: '',
}

describe('ProductCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    promoState.promo = { enabled: false, percent: 0, bannerEnabled: false, bannerText: '' }
  })

  it('renders product and member preview', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} isMember />
      </MemoryRouter>
    )
    expect(screen.getByText('Photocard X')).toBeInTheDocument()
    expect(screen.getByText(/Membro/i)).toBeInTheDocument()
  })

  it('asks for the 600 px thumbnail of an uploaded photo, and falls back to the original', () => {
    const photo = 'https://api.geeketoys.com.br/uploads/products/p1/abc.jpg'
    render(
      <MemoryRouter>
        <ProductCard product={{ ...product, images: [photo] }} />
      </MemoryRouter>
    )
    const img = screen.getByRole('img', { name: 'Photocard X' }) as HTMLImageElement
    expect(img.getAttribute('srcset')).toBe(
      'https://api.geeketoys.com.br/uploads/products/p1/abc.thumb.webp 600w, ' + photo + ' 1600w'
    )
    expect(img.getAttribute('sizes')).toContain('50vw')

    // Thumbnail missing (older upload): the original alone, still visible.
    fireEvent.error(img)
    expect(img.hasAttribute('srcset')).toBe(false)
    expect(img.getAttribute('src')).toBe(photo)
    expect(img.style.display).not.toBe('none')

    const placeholder = screen.getByText('Sem foto').parentElement!
    expect(placeholder.classList).toContain('hidden')

    // The original fails too: the "Sem foto" placeholder, as a centred flex
    // box (qa 30/11/2026: tailwind-merge dropped `flex` next to `hidden`, so
    // removing `hidden` left a block with the icon in the corner).
    fireEvent.error(img)
    expect(img.style.display).toBe('none')
    expect(placeholder.classList).toContain('flex')
    expect(placeholder.classList).not.toContain('hidden')
    expect(placeholder.classList).toContain('items-center')
    expect(placeholder.classList).toContain('justify-center')
  })

  it('shows the "Sem foto" placeholder as a centred flex box when there is no photo', () => {
    render(
      <MemoryRouter>
        <ProductCard product={{ ...product, images: [] }} />
      </MemoryRouter>
    )
    const placeholder = screen.getByText('Sem foto').parentElement!
    expect(placeholder.classList).toContain('flex')
    expect(placeholder.classList).not.toContain('hidden')
    expect(placeholder.classList).not.toContain('absolute')
  })

  it('leaves a pasted external photo without srcset', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    )
    expect(screen.getByRole('img', { name: 'Photocard X' }).hasAttribute('srcset')).toBe(false)
  })

  it('adds to cart on button click', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/i }))
    expect(addItem).toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalled()
  })

  it('wholesale mode uses atacado path and min qty', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} isWholesale isWholesaleApproved />
      </MemoryRouter>
    )
    const link = screen.getAllByRole('link')[0]
    expect(link.getAttribute('href')).toContain('/atacado/produto/')
    fireEvent.click(screen.getByRole('button', { name: /Adicionar/i }))
    expect(addItem).toHaveBeenCalledWith(product, 3)
  })

  it('shows esgotado when stock 0', () => {
    render(
      <MemoryRouter>
        <ProductCard product={{ ...product, stock: 0 }} />
      </MemoryRouter>
    )
    expect(screen.getAllByText(/Esgotado/i).length).toBeGreaterThan(0)
  })

  // A product left at R$ 0,00 used to add to the cart like any other and only
  // fail at the last click of the checkout, with the order already written and
  // cancelled. Six such attempts by one customer on 09/09/2026 is what the shop
  // saw as "o cliente não consegue comprar".
  it('refuses to add a product priced at R$ 0,00', () => {
    render(
      <MemoryRouter>
        <ProductCard product={{ ...product, price: 0, compareAtPrice: null }} />
      </MemoryRouter>
    )
    const button = screen.getByRole('button', { name: /Indispon/i })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(addItem).not.toHaveBeenCalled()
  })

  // The promotion was live and priced orders correctly for two days and still
  // read as "não foi aplicado", because the catalogue went on printing the
  // counter price. The number on the card is the point of the feature.
  it('prices the card with the online promotion', () => {
    promoState.promo = { enabled: true, percent: 5, bannerEnabled: true, bannerText: '' }
    render(
      <MemoryRouter>
        <ProductCard product={{ ...product, compareAtPrice: null }} />
      </MemoryRouter>
    )
    expect(screen.getByText(/95,00/)).toBeInTheDocument()
    expect(screen.getByText(/−5% no site/)).toBeInTheDocument()
    // Member preview stays 10% off the list price: the two never stack.
    expect(screen.getByText(/Membros pagam.*90,00/)).toBeInTheDocument()
  })

  // compare-at R$ 120 and a 5% site promo pay R$ 95. "−5%" beside R$ 120
  // would claim a discount the card does not give (5% of 120 is 114).
  it('keeps the site percent on the selling price when there is an older price', () => {
    promoState.promo = { enabled: true, percent: 5, bannerEnabled: true, bannerText: '' }
    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    )
    expect(screen.getByText(/95,00/)).toBeInTheDocument()
    expect(screen.getByText(/100,00/)).toBeInTheDocument()
    expect(screen.getByText(/−5% no site/)).toBeInTheDocument()
    const older = screen.getByText(/120,00/)
    expect(older.parentElement?.textContent).toMatch(/de/)
    expect(older.parentElement?.textContent).not.toMatch(/no site/)
  })

  // "a partir de R$ 66,40" as one nowrap string is wider than a 2-column
  // phone card, so the cents were clipped (qa 16/12/2026). The label sits
  // on its own line; the amount stays a single unbreakable price.
  it('puts the variant floor label on its own line', () => {
    promoState.promo = { enabled: true, percent: 5, bannerEnabled: false, bannerText: '' }
    render(
      <MemoryRouter>
        <ProductCard
          product={{ ...product, hasVariants: true, priceFrom: 69.9, price: 69.9, compareAtPrice: 99.9 }}
        />
      </MemoryRouter>
    )
    const label = screen.getByText('a partir de')
    expect(label.className).toContain('w-full')
    const pay = screen.getByText(/66,40/)
    expect(pay.textContent).not.toMatch(/a partir/)
    expect(pay.className).toContain('whitespace-nowrap')
  })

  it('leaves the list price alone when there is no promotion', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    )
    expect(screen.getByText(/100,00/)).toBeInTheDocument()
    expect(screen.queryByText(/no site/)).not.toBeInTheDocument()
  })

  // Wholesale is priced by its own channel; announcing a retail promotion there
  // advertises a discount checkout will not give.
  it('never applies the online promotion on the wholesale channel', () => {
    promoState.promo = { enabled: true, percent: 5, bannerEnabled: true, bannerText: '' }
    render(
      <MemoryRouter>
        <ProductCard product={product} isWholesale isWholesaleApproved />
      </MemoryRouter>
    )
    expect(screen.queryByText(/no site/)).not.toBeInTheDocument()
    expect(screen.getByText(/100,00/)).toBeInTheDocument()
  })
})

describe('ProductCard — salvar para depois', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the heart on retail', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    )
    expect(screen.getByRole('button', { name: /Salvar Photocard X/i })).toBeInTheDocument()
  })

  // Wholesale buys through an approved CNPJ; saving makes no sense there.
  it('hides the heart on wholesale', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} isWholesale isWholesaleApproved />
      </MemoryRouter>
    )
    expect(screen.queryByRole('button', { name: /Salvar/i })).not.toBeInTheDocument()
  })

  // A button inside an <a> is invalid HTML and the click would navigate.
  it('is not nested inside the product link', () => {
    const { container } = render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    )
    const save = screen.getByRole('button', { name: /Salvar Photocard X/i })
    expect(save.closest('a')).toBeNull()
    expect(container.querySelector('a button')).toBeNull()
  })
})

// Wholesale closed: the shelf stays up, the cart does not — the API would refuse the order.
describe('ProductCard — canal sem venda liberada', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mostra "Em breve" e não adiciona ao carrinho', () => {
    render(
      <MemoryRouter>
        <ProductCard product={product} isWholesale canBuy={false} />
      </MemoryRouter>
    )
    const button = screen.getByRole('button', { name: /Em breve/i })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(addItem).not.toHaveBeenCalled()
  })
})
