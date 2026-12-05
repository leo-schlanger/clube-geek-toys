import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../../lib/products', () => ({
  listProducts: vi.fn(),
  listCategories: vi.fn(),
}))

vi.mock('../../components/store/useShopMember', () => ({
  useShopMember: () => ({ isMember: false, member: null, loading: false }),
}))

vi.mock('../../components/store/ShopHeader', () => ({
  ShopHeader: () => <header data-testid="shop-header">Header</header>,
}))

vi.mock('../../components/store/ProductGrid', () => ({
  ProductGrid: ({ products }: { products: { name: string }[] }) => (
    <div data-testid="grid">{products.map((p) => p.name).join(', ')}</div>
  ),
}))

vi.mock('../../components/store/CategoryNav', () => ({
  CategoryNav: () => <nav data-testid="cats">Cats</nav>,
}))

vi.mock('../../components/store/EventPromoCard', () => ({
  EventPromoCard: () => <div data-testid="event-promo">Evento</div>,
}))

const seo = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }))

vi.mock('../../components/store/SeoHead', () => ({
  SeoHead: (props: Record<string, unknown>) => {
    seo.last = props
    return null
  },
  SHOP_DEFAULT_SEO: { title: 'Loja', description: 'desc' },
}))

vi.mock('../../components/store/PaymentTrustBadges', () => ({
  PaymentTrustBadges: () => null,
}))

vi.mock('../../hooks/useActiveEvent', () => ({
  useActiveEvent: () => ({ visible: true, loading: false, isPlaceholder: false }),
}))

import { listProducts, listCategories } from '../../lib/products'
import ShopHome from './ShopHome'

const mockedList = vi.mocked(listProducts)
const mockedCats = vi.mocked(listCategories)

const sampleProduct = {
  id: 'p1',
  name: 'Photocard BTS',
  slug: 'pc-bts',
  description: null,
  price: 99.9,
  compareAtPrice: null,
  categoryId: null,
  images: [],
  stock: 5,
  sku: null,
  active: true,
  featured: true,
  createdAt: '',
  updatedAt: '',
}

function renderHome(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<ShopHome />} />
        <Route path="/categoria/:slug" element={<ShopHome />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('ShopHome', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedCats.mockResolvedValue([
      {
        id: 'c1',
        name: 'Música',
        slug: 'musica',
        description: null,
        active: true,
        sortOrder: 0,
        createdAt: '',
        updatedAt: '',
      },
    ])
    mockedList.mockResolvedValue({ products: [sampleProduct], total: 1, page: 1, limit: 24 })
  })

  it('renders hero and product grid on home', async () => {
    renderHome('/')
    expect(screen.getByTestId('shop-header')).toBeInTheDocument()
    expect(screen.getByText(/Photocards, Merch e Cultura Geek e Kpop/i)).toBeInTheDocument()
    await waitFor(() => {
      const grids = screen.getAllByTestId('grid')
      expect(grids.some((g) => g.textContent?.includes('Photocard BTS'))).toBe(true)
    })
    expect(mockedList).toHaveBeenCalled()
  })

  it('puts the club call in the home hero, with Nono', async () => {
    renderHome('/')
    expect(screen.getByRole('heading', { name: 'Associe-se e tenha vantagens incríveis' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('club-hero-nono')).toBeInTheDocument())
  })

  it('drops the hero Nono when the empty catalogue shows its own', async () => {
    mockedList.mockResolvedValue({ products: [], total: 0, page: 1, limit: 24 })
    renderHome('/')
    await waitFor(() => expect(mockedList).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByTestId('club-hero-nono')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Associe-se e tenha vantagens incríveis' })).toBeInTheDocument()
  })

  it('leaves the club call out of category pages', async () => {
    renderHome('/categoria/musica')
    await waitFor(() => expect(mockedList).toHaveBeenCalled())
    expect(screen.queryByText('Associe-se e tenha vantagens incríveis')).not.toBeInTheDocument()
  })


  it('renders the catalog sort control on the home grid', async () => {
    renderHome('/')
    expect(screen.getByLabelText('Ordenar produtos')).toBeInTheDocument()
    await waitFor(() => {
      expect(mockedList).toHaveBeenCalled()
    })
  })

  it('loads products for category slug', async () => {
    renderHome('/categoria/musica')
    await waitFor(() => {
      expect(mockedList).toHaveBeenCalledWith(
        expect.objectContaining({ category: 'musica', limit: 24, page: 1 }),
        { strict: true }
      )
    })
    await waitFor(() => {
      expect(screen.getByText('Música')).toBeInTheDocument()
    })
  })

  // The hero holds the <h1> and is hidden here; the category page had none.
  it('makes the category name the page heading', async () => {
    renderHome('/categoria/musica')
    expect(await screen.findByRole('heading', { level: 1, name: 'Música' })).toBeInTheDocument()
  })

  describe('category SEO', () => {
    type Block = Record<string, unknown>

    it('writes an intro from the name, a unique title and CollectionPage + BreadcrumbList', async () => {
      renderHome('/categoria/musica')
      expect(
        await screen.findByText(/^Música na GeekPop & Toys, loja geek e de K-pop em Copacabana/)
      ).toBeInTheDocument()
      await waitFor(() => {
        const blocks = (seo.last?.jsonLd ?? []) as Block[]
        const collection = blocks.find((b) => b['@type'] === 'CollectionPage')
        expect(collection?.mainEntity).toMatchObject({
          '@type': 'ItemList',
          numberOfItems: 1,
          itemListElement: [{ position: 1, url: expect.stringMatching(/\/produto\/pc-bts$/) }],
        })
      })
      const blocks = seo.last?.jsonLd as Block[]
      expect(blocks.map((b) => b['@type'])).toEqual(['BreadcrumbList', 'CollectionPage'])
      expect(seo.last?.title).toBe('Música')
      expect(seo.last?.description).toMatch(/^Música na GeekPop & Toys/)
      expect(String(seo.last?.description).length).toBeLessThanOrEqual(160)
      expect(seo.last?.noIndex).toBe(false)
    })

    it('uses the description typed in the panel when there is one', async () => {
      mockedCats.mockResolvedValue([
        {
          id: 'c1',
          name: 'Música',
          slug: 'musica',
          description: 'Álbuns e CDs  de K-pop,\nlacrados.',
          active: true,
          sortOrder: 0,
          createdAt: '',
          updatedAt: '',
        },
      ])
      renderHome('/categoria/musica')
      expect(await screen.findByText('Álbuns e CDs de K-pop, lacrados.')).toBeInTheDocument()
    })

    it('numbers the title of page 2', async () => {
      mockedList.mockResolvedValue({ products: [sampleProduct], total: 40, page: 2, limit: 24 })
      renderHome('/categoria/musica?page=2')
      await waitFor(() => expect(seo.last?.title).toBe('Música — página 2'))
    })

    it('numbers the title of the store root page 2 too', async () => {
      mockedList.mockResolvedValue({ products: [sampleProduct], total: 40, page: 2, limit: 24 })
      renderHome('/?page=2')
      await waitFor(() => expect(seo.last?.title).toBe('Loja — página 2'))
    })

    it('keeps an empty category out of the index', async () => {
      mockedList.mockResolvedValue({ products: [], total: 0, page: 1, limit: 24 })
      renderHome('/categoria/musica')
      await waitFor(() => expect(seo.last?.noIndex).toBe(true))
    })

    it('keeps an unknown category out of the index', async () => {
      renderHome('/categoria/nao-existe')
      await waitFor(() => expect(seo.last?.noIndex).toBe(true))
    })

    // Every combination of the two fetches a category page depends on: only a
    // successful answer may make it noindex. A failed fetch (network, 429, 5xx
    // — Google's renderer meets these too) used to read as «empty».
    const cases = [
      { cats: 'ok', list: 'ok', slug: 'musica', noIndex: false },
      { cats: 'ok', list: 'empty', slug: 'musica', noIndex: true },
      { cats: 'ok', list: 'fail', slug: 'musica', noIndex: false },
      { cats: 'ok', list: 'ok', slug: 'nao-existe', noIndex: true },
      { cats: 'fail', list: 'ok', slug: 'musica', noIndex: false },
      { cats: 'fail', list: 'empty', slug: 'musica', noIndex: false },
      { cats: 'fail', list: 'fail', slug: 'musica', noIndex: false },
      { cats: 'fail', list: 'ok', slug: 'nao-existe', noIndex: false },
    ] as const
    it.each(cases)('categories $cats × products $list on /categoria/$slug → noIndex $noIndex', async (c) => {
      if (c.cats === 'fail') mockedCats.mockRejectedValue(new Error('network'))
      if (c.list === 'fail') mockedList.mockRejectedValue(new Error('429'))
      if (c.list === 'empty') mockedList.mockResolvedValue({ products: [], total: 0, page: 1, limit: 24 })
      renderHome(`/categoria/${c.slug}`)
      await waitFor(() => {
        expect(mockedCats).toHaveBeenCalledWith({ strict: true })
        expect(mockedList.mock.calls.at(-1)?.[1]).toEqual({ strict: true })
      })
      // Let both fetches settle before reading the final head.
      await new Promise((r) => setTimeout(r, 0))
      await waitFor(() => expect(seo.last?.noIndex).toBe(c.noIndex))
      await new Promise((r) => setTimeout(r, 20))
      expect(seo.last?.noIndex).toBe(c.noIndex)
    })
  })

  it('shows search heading from query string', async () => {
    renderHome('/?search=bts')
    await waitFor(() => {
      expect(screen.getByText(/Resultados para "bts"/i)).toBeInTheDocument()
    })
    expect(mockedList).toHaveBeenCalledWith(expect.objectContaining({ search: 'bts' }), {
      strict: true,
    })
  })

  it('passes alphabetical sort from the query string', async () => {
    renderHome('/?sort=name')
    await waitFor(() => {
      expect(mockedList).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'name', limit: 24, page: 1 }),
        { strict: true }
      )
    })
    expect(screen.getByLabelText('Ordenar produtos')).toHaveValue('name')
  })

  it('asks the API for the requested catalog page', async () => {
    renderHome('/?sort=price_asc&page=2')
    await waitFor(() => {
      expect(mockedList).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'price_asc', page: 2, limit: 24 }),
        { strict: true }
      )
    })
  })

  it('handles empty catalog', async () => {
    mockedList.mockResolvedValue({ products: [], total: 0, page: 1, limit: 24 })
    renderHome('/')
    await waitFor(() => {
      expect(mockedList).toHaveBeenCalled()
    })
    expect(screen.getByText(/Todos os produtos/i)).toBeInTheDocument()
  })
})
