import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const mockAddItem = vi.fn()
const mockNavigate = vi.fn()

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

vi.mock('../../lib/products', () => ({
  getProductBySlug: vi.fn(),
  listRelatedProducts: vi.fn(),
  listAlsoBoughtProducts: vi.fn(),
  // Real, not a stub: availability is exactly what these tests exercise.
  availableStock: (item: { stock: number; available?: number }) =>
    Math.max(0, item.available ?? item.stock),
  hasSellablePrice: (price: number | null | undefined) =>
    typeof price === 'number' && Number.isFinite(price) && price > 0,
}))

vi.mock('../../contexts/CartContext', () => ({
  useCart: () => ({ addItem: mockAddItem }),
}))

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}))

// The page prices itself with the online promotion. Mutable so a test can turn
// it on; the hook itself needs a QueryClientProvider this suite does not set up.
const promoState = {
  promo: { enabled: false, percent: 0, bannerEnabled: false, bannerText: '' },
  loading: false,
}
vi.mock('../../hooks/useShopPromo', () => ({
  useShopPromo: () => promoState,
}))

vi.mock('../../components/store/useShopMember', () => ({
  useShopMember: () => ({ isMember: false }),
}))

// Mutable so the wholesale page (same component) runs the same checks.
const channelState = vi.hoisted(() => ({ channel: 'retail' as 'retail' | 'wholesale' }))
vi.mock('../../components/store/useShopChannel', () => ({
  useShopChannel: () => channelState.channel,
}))

vi.mock('../../components/store/useWholesaleSalesOpen', () => ({
  useWholesaleSalesOpen: () => ({ salesOpen: true }),
}))

vi.mock('../../components/store/useWholesaleAccount', () => ({
  useWholesaleAccount: () => ({ isApproved: false }),
}))

vi.mock('../../components/store/ShopHeader', () => ({
  ShopHeader: () => <header data-testid="shop-header" />,
}))

const seoCalls = vi.hoisted(() => [] as Record<string, unknown>[])

vi.mock('../../components/store/SeoHead', () => ({
  SeoHead: (props: Record<string, unknown>) => {
    seoCalls.push(props)
    return null
  },
}))

vi.mock('../../components/store/MemberDiscountBadge', () => ({
  MemberDiscountBadge: () => null,
}))

vi.mock('../../components/store/PaymentTrustBadges', () => ({
  PaymentTrustBadges: () => null,
}))

vi.mock('../../components/store/ProductReviews', () => ({
  ProductReviews: () => null,
}))

// Renders the names so the recommendation blocks can be asserted; the real
// card is covered by ProductCard.test.tsx.
vi.mock('../../components/store/ProductGrid', () => ({
  ProductGrid: ({ products }: { products: { id: string; name: string }[] }) => (
    <div data-testid="product-grid">
      {products.map((p) => (
        <span key={p.id}>{p.name}</span>
      ))}
    </div>
  ),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

import {
  getProductBySlug,
  listAlsoBoughtProducts,
  listRelatedProducts,
} from '../../lib/products'
import { toast } from 'sonner'
import ProductDetail from './ProductDetail'
import type { Product } from '../../types'

const mockedGet = vi.mocked(getProductBySlug)
const mockedRelated = vi.mocked(listRelatedProducts)
const mockedAlsoBought = vi.mocked(listAlsoBoughtProducts)

const product: Product = {
  id: 'p1',
  name: 'Bolsa jeans',
  slug: 'bolsa-jeans',
  description: 'Y2K bag',
  price: 125.9,
  compareAtPrice: null,
  categoryId: null,
  categoryName: 'Acessório',
  images: ['https://example.com/a.jpg'],
  stock: 10,
  sku: 'BJ-1',
  active: true,
  featured: false,
  hasVariants: false,
  createdAt: '',
  updatedAt: '',
}

const productWithVariants: Product = {
  ...product,
  id: 'p2',
  name: 'Bolsa colorida',
  slug: 'bolsa-colorida',
  images: ['https://example.com/listing.jpg'],
  hasVariants: true,
  variantAxes: [{ name: 'Cor', options: ['Rosa', 'Preto'] }],
  variants: [
    {
      id: 'v-rosa',
      productId: 'p2',
      name: 'Rosa',
      options: { Cor: 'Rosa' },
      sku: 'BR',
      price: 100,
      compareAtPrice: null,
      stock: 5,
      images: ['https://example.com/rosa.jpg'],
      active: true,
      sortOrder: 0,
    },
    {
      id: 'v-preto',
      productId: 'p2',
      name: 'Preto',
      options: { Cor: 'Preto' },
      sku: 'BP',
      price: 110,
      compareAtPrice: null,
      stock: 3,
      images: ['https://example.com/preto.jpg'],
      active: true,
      sortOrder: 1,
    },
  ],
}

const productWithVideo: Product = {
  ...product,
  id: 'p3',
  name: 'Balas azedas',
  slug: 'balas-azedas',
  images: ['https://example.com/1.jpg', 'https://example.com/2.jpg'],
  videos: [{ kind: 'file', url: 'https://example.com/reel.mp4' }],
}

function renderPdp(slug = 'bolsa-jeans') {
  return render(
    <MemoryRouter initialEntries={[`/produto/${slug}`]}>
      <Routes>
        <Route path="/produto/:slug" element={<ProductDetail />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('ProductDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedRelated.mockResolvedValue([])
    mockedAlsoBought.mockResolvedValue([])
    promoState.promo = { enabled: false, percent: 0, bannerEnabled: false, bannerText: '' }
    channelState.channel = 'retail'
  })

  // Same reason as the card: the promotion only ever showed up in the basket,
  // so the page a customer actually reads still quoted the counter price.
  it('quotes the promotional price and strikes the list price', async () => {
    promoState.promo = { enabled: true, percent: 5, bannerEnabled: true, bannerText: '' }
    mockedGet.mockResolvedValue(product)
    renderPdp()
    await waitFor(() => {
      expect(screen.getByText(/119,60/)).toBeInTheDocument()
    })
    expect(screen.getByText(/125,90/)).toBeInTheDocument()
    expect(screen.getByText(/−5% no site/)).toBeInTheDocument()
  })

  // The NewJeans plush: selling price R$ 69,90, "de" R$ 99,90, site promo 5%.
  // Checkout charges R$ 66,40. The page used to strike R$ 99,90 and say −5%,
  // which reads as 5% of 99,90. That would be R$ 94,90.
  it('applies the site percent to the selling price, not to the older price', async () => {
    promoState.promo = { enabled: true, percent: 5, bannerEnabled: true, bannerText: '' }
    mockedGet.mockResolvedValue({ ...product, price: 69.9, compareAtPrice: 99.9 })
    renderPdp()
    await waitFor(() => {
      expect(screen.getByText(/66,40/)).toBeInTheDocument()
    })
    expect(screen.getByText(/69,90/)).toBeInTheDocument()
    expect(screen.getByText(/−5% no site/)).toBeInTheDocument()
    const older = screen.getByText(/99,90/)
    expect(older.parentElement?.textContent).toMatch(/de/)
    expect(older.parentElement?.textContent).not.toMatch(/no site/)
  })

  it('shows not found when product missing', async () => {
    mockedGet.mockResolvedValue(null)
    renderPdp('missing')
    await waitFor(() => {
      expect(screen.getByText(/Produto não encontrado/i)).toBeInTheDocument()
    })
    expect(screen.getByAltText(/Nono.*acenando/)).toBeInTheDocument()
    // Soft 404: the SPA answers 200, so the page itself must say noindex.
    expect(seoCalls.at(-1)).toMatchObject({ noIndex: true, path: '/produto/missing' })
  })

  it('loads product and adds to cart', async () => {
    mockedGet.mockResolvedValue(product)
    renderPdp()
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bolsa jeans' })).toBeInTheDocument()
    })
    expect(screen.getByText(/Acessório/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Adicionar ao carrinho|Adicionar/i }))
    expect(mockAddItem).toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalled()
  })

  // The checkout already refuses a zero total, but only after the address and
  // the shipping quote. One customer spent six attempts finding that out on
  // 09/09/2026; the page has to say so before the cart.
  it('refuses a product priced at R$ 0,00', async () => {
    mockedGet.mockResolvedValue({ ...product, price: 0 })
    renderPdp()
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bolsa jeans' })).toBeInTheDocument()
    })
    const button = screen.getByRole('button', { name: /Indispon/i })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(mockAddItem).not.toHaveBeenCalled()
    expect(screen.getByText(/sem preço definido/i)).toBeInTheDocument()
  })

  // A failed fetch (network, 429, 5xx) is not a removed product: Google's
  // renderer meets these too, and noindex there drops a live product.
  it('tells a load error from not found: no noindex, and a retry', async () => {
    seoCalls.length = 0
    mockedGet.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(product)
    renderPdp()
    await waitFor(() => {
      expect(screen.getByText(/Não foi possível carregar o produto/i)).toBeInTheDocument()
    })
    expect(screen.queryByText(/Produto não encontrado/i)).not.toBeInTheDocument()
    expect(seoCalls.some((c) => c.noIndex)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/i }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bolsa jeans' })).toBeInTheDocument()
    })
    expect(seoCalls.some((c) => c.noIndex)).toBe(false)
  })

  it('swaps main gallery image when selecting a variant with its own photo', async () => {
    mockedGet.mockResolvedValue(productWithVariants)
    renderPdp('bolsa-colorida')
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bolsa colorida' })).toBeInTheDocument()
    })

    // Preselects the first option, showing that variant's gallery
    const main = within(screen.getByRole('button', { name: 'Ampliar foto' })).getByRole('img')
    expect(main.getAttribute('src')).toBe('https://example.com/rosa.jpg')
    // Alt carries the product and the chosen variation, for search and screen readers.
    expect(main).toHaveAttribute('alt', 'Bolsa colorida — Rosa')

    fireEvent.click(screen.getByRole('button', { name: /Preto/i }))
    await waitFor(() => {
      const after = within(screen.getByRole('button', { name: 'Ampliar foto' })).getByRole('img')
      expect(after.getAttribute('src')).toBe('https://example.com/preto.jpg')
      expect(after).toHaveAttribute('alt', 'Bolsa colorida — Preto')
    })
  })

  it('returns to the first photo when the variant changes the gallery', async () => {
    mockedGet.mockResolvedValue({ ...productWithVariants, videos: productWithVideo.videos })
    renderPdp('bolsa-colorida')
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bolsa colorida' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Vídeo 1' }))
    await screen.findByLabelText('Vídeo de Bolsa colorida')

    fireEvent.click(screen.getByRole('button', { name: /Preto/i }))
    await waitFor(() => {
      const main = within(screen.getByRole('button', { name: 'Ampliar foto' })).getByRole('img')
      expect(main).toHaveAttribute('src', 'https://example.com/preto.jpg')
    })
  })

  // /produto/sleeves (07/12/2026): a second tap on the chosen colour cleared
  // it and a 200-unit product read "Esgotado". Every option, both channels.
  describe.each(['retail', 'wholesale'] as const)(
    'cleared variation on the %s page asks for a choice, never "Esgotado"',
    (channel) => {
      it.each(['Rosa', 'Preto'])('second tap on %s', async (opt) => {
        channelState.channel = channel
        mockedGet.mockResolvedValue({ ...productWithVariants, wholesaleEnabled: true })
        render(
          <MemoryRouter initialEntries={['/p/bolsa-colorida']}>
            <Routes>
              <Route path="/p/:slug" element={<ProductDetail />} />
            </Routes>
          </MemoryRouter>
        )
        await screen.findByRole('heading', { name: 'Bolsa colorida' })
        const optBtn = screen.getByTitle(opt)
        if (optBtn.getAttribute('class')?.includes('ring-1')) fireEvent.click(optBtn)
        else {
          fireEvent.click(optBtn)
          fireEvent.click(optBtn)
        }
        expect(screen.queryByText('Esgotado')).not.toBeInTheDocument()
        expect(screen.getByText('Falta escolher: Cor')).toBeInTheDocument()
        const btn = screen.getByRole('button', { name: /Escolha a variação/ })
        expect(btn).toBeDisabled()
        expect(mockAddItem).not.toHaveBeenCalled()

        fireEvent.click(optBtn)
        expect(screen.getByRole('button', { name: /Adicionar ao carrinho/ })).toBeEnabled()
      })
    }
  )

  it('opens on an in-stock variation when the first one is sold out', async () => {
    const [rosa, preto] = productWithVariants.variants!
    mockedGet.mockResolvedValue({
      ...productWithVariants,
      variants: [{ ...rosa, stock: 0 }, preto],
    })
    renderPdp('bolsa-colorida')
    await screen.findByRole('heading', { name: 'Bolsa colorida' })
    expect(screen.queryByText('Esgotado')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Adicionar ao carrinho/ })).toBeEnabled()
  })

  it('still says "Esgotado" when no variation has stock', async () => {
    mockedGet.mockResolvedValue({
      ...productWithVariants,
      variants: productWithVariants.variants!.map((v) => ({ ...v, stock: 0 })),
    })
    renderPdp('bolsa-colorida')
    await screen.findByRole('heading', { name: 'Bolsa colorida' })
    expect(screen.getAllByText('Esgotado').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Esgotado/ })).toBeDisabled()
  })

  it('adds selected variant to cart', async () => {
    mockedGet.mockResolvedValue(productWithVariants)
    renderPdp('bolsa-colorida')
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Bolsa colorida' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /Preto/i }))
    fireEvent.click(screen.getByRole('button', { name: /Adicionar ao carrinho|Adicionar/i }))
    expect(mockAddItem).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'bolsa-colorida' }),
      1,
      expect.objectContaining({ id: 'v-preto', name: 'Preto' })
    )
  })

  describe('recommendation blocks', () => {
    const other = (id: string, name: string): Product => ({
      ...product,
      id,
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-'),
    })

    it('hides "também compram" when there is no co-purchase data', async () => {
      mockedGet.mockResolvedValue(product)
      mockedRelated.mockResolvedValue([other('p9', 'Chaveiro')])
      mockedAlsoBought.mockResolvedValue([])
      renderPdp()

      await waitFor(() => {
        expect(screen.getByText('Você também pode gostar')).toBeInTheDocument()
      })
      expect(screen.queryByText('Os clientes também compram')).not.toBeInTheDocument()
    })

    it('shows both blocks and never repeats a product between them', async () => {
      const shared = other('p9', 'Chaveiro')
      mockedGet.mockResolvedValue(product)
      mockedRelated.mockResolvedValue([shared, other('p10', 'Poster')])
      mockedAlsoBought.mockResolvedValue([shared])
      renderPdp()

      await waitFor(() => {
        expect(screen.getByText('Os clientes também compram')).toBeInTheDocument()
      })
      expect(screen.getByText('Você também pode gostar')).toBeInTheDocument()
      // "Chaveiro" is in both lists; the related row must drop it.
      expect(screen.getAllByText('Chaveiro')).toHaveLength(1)
      expect(screen.getByText('Poster')).toBeInTheDocument()
    })

    it('drops the related row entirely when co-purchase covers all of it', async () => {
      const shared = other('p9', 'Chaveiro')
      mockedGet.mockResolvedValue(product)
      mockedRelated.mockResolvedValue([shared])
      mockedAlsoBought.mockResolvedValue([shared])
      renderPdp()

      await waitFor(() => {
        expect(screen.getByText('Os clientes também compram')).toBeInTheDocument()
      })
      expect(screen.queryByText('Você também pode gostar')).not.toBeInTheDocument()
    })
  })

  /**
   * The video used to sit in a block of its own under the photos, which on a
   * phone put it below the fold and made it look like a different product.
   * Laura asked for it inside the gallery: same strip, same frame.
   */
  describe('galeria com vídeo', () => {
    /** The photo in the main frame — the thumbnails carry the same alt text. */
    const mainPhoto = () =>
      within(screen.getByRole('button', { name: 'Ampliar foto' })).getByRole('img')

    it('mostra o vídeo como mais um item da tira de fotos', async () => {
      mockedGet.mockResolvedValue(productWithVideo)
      renderPdp('balas-azedas')
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Balas azedas' })).toBeInTheDocument()
      })

      expect(screen.getByRole('button', { name: 'Foto 1' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Foto 2' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Vídeo 1' })).toBeInTheDocument()
      // The separate block below the gallery is gone.
      expect(screen.queryByText('Vídeo do produto')).not.toBeInTheDocument()
    })

    it('toca o vídeo no mesmo quadro em que aparecem as fotos', async () => {
      mockedGet.mockResolvedValue(productWithVideo)
      renderPdp('balas-azedas')
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Balas azedas' })).toBeInTheDocument()
      })

      // Opens on the photo, as before.
      expect(mainPhoto()).toHaveAttribute('src', 'https://example.com/1.jpg')

      fireEvent.click(screen.getByRole('button', { name: 'Vídeo 1' }))

      const player = await screen.findByLabelText('Vídeo de Balas azedas')
      expect(player).toHaveAttribute('src', 'https://example.com/reel.mp4')
      // A video is not a photo: zooming it makes no sense, so the control goes.
      expect(screen.queryByRole('button', { name: 'Ampliar foto' })).not.toBeInTheDocument()
    })

    // Clicked from inside waitFor, the moment the page is drawn and before React
    // runs that commit's effects: the reset to the first photo used to land
    // after the tap and undo it.
    it('não desfaz o toque no vídeo dado enquanto a página termina de carregar', async () => {
      mockedGet.mockResolvedValue(productWithVideo)
      renderPdp('balas-azedas')
      await waitFor(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Vídeo 1' }))
      })

      expect(await screen.findByLabelText('Vídeo de Balas azedas')).toBeInTheDocument()
    })

    it('volta para a foto ao clicar na miniatura dela', async () => {
      mockedGet.mockResolvedValue(productWithVideo)
      renderPdp('balas-azedas')
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Balas azedas' })).toBeInTheDocument()
      })

      fireEvent.click(screen.getByRole('button', { name: 'Vídeo 1' }))
      await screen.findByLabelText('Vídeo de Balas azedas')

      fireEvent.click(screen.getByRole('button', { name: 'Foto 2' }))

      await waitFor(() => {
        expect(mainPhoto()).toHaveAttribute('src', 'https://example.com/2.jpg')
      })
      expect(screen.getByRole('button', { name: 'Ampliar foto' })).toBeInTheDocument()
    })

    /**
     * Only the photos are variant-resolved. If a video ever counted as one, the
     * index the viewer uses would point past the end of the photo list.
     */
    it('mantém o vídeo depois das fotos da variação escolhida', async () => {
      mockedGet.mockResolvedValue({
        ...productWithVariants,
        name: 'Balas azedas',
        slug: 'balas-azedas',
        videos: [{ kind: 'file' as const, url: 'https://example.com/reel.mp4' }],
      })
      renderPdp('balas-azedas')
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Balas azedas' })).toBeInTheDocument()
      })

      expect(screen.getByRole('button', { name: 'Foto 1' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Vídeo 1' })).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Preto/i }))

      await waitFor(() => {
        expect(mainPhoto()).toHaveAttribute('src', 'https://example.com/preto.jpg')
      })
      expect(screen.getByRole('button', { name: 'Vídeo 1' })).toBeInTheDocument()
    })
  })
})
