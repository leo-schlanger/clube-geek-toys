/**
 * Bulk category editing in the catalogue.
 *
 * The shop moved a whole shelf from "Música" to "K-pop" one product at a time.
 * What these tests protect is the safety of doing it in one shot: the action
 * only ever reaches the products actually ticked, it asks before firing, and a
 * selection does not survive a new search. A page turn keeps the ticks: the
 * same catalogue, another slice. The header tick adds or removes only the
 * page on screen.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mockPhoneScreen } from '../../test/mobile'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import type { Product } from '../../types'

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), loading: vi.fn(), warning: vi.fn() },
}))

vi.mock('../../lib/products', () => ({
  adminListProducts: vi.fn(),
  bulkSetProductCategories: vi.fn(),
  bulkSetProductsActive: vi.fn(),
  deleteProduct: vi.fn(),
  deleteProductPermanently: vi.fn(),
  duplicateProduct: vi.fn(),
  listCategories: vi.fn(),
  getProductForEdit: vi.fn(),
}))

vi.mock('./ProductModal', () => ({ ProductModal: () => null }))

import { toast } from 'sonner'
import {
  adminListProducts,
  bulkSetProductCategories,
  bulkSetProductsActive,
  getProductForEdit,
  listCategories,
} from '../../lib/products'
import { ProductsTab } from './ProductsTab'

const mockedList = vi.mocked(adminListProducts)
const mockedBulk = vi.mocked(bulkSetProductCategories)
const mockedCategories = vi.mocked(listCategories)
const mockedActive = vi.mocked(bulkSetProductsActive)

function makeProduct(over: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Photocard BTS',
    slug: 'photocard-bts',
    price: 30,
    stock: 5,
    active: true,
    featured: false,
    images: [],
    ...over,
  } as Product
}

const PRODUCTS = [
  makeProduct({ id: 'p1', name: 'Photocard BTS' }),
  makeProduct({ id: 'p2', name: 'Álbum NewJeans' }),
]

describe('ProductsTab — categoria em massa', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedList.mockResolvedValue({ products: PRODUCTS, total: 2 } as never)
    mockedCategories.mockResolvedValue([
      { id: 'c-musica', name: 'Música' },
      { id: 'c-kpop', name: 'K-pop' },
    ] as never)
    mockedBulk.mockResolvedValue(2)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  async function renderTab() {
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
  }

  it('keeps the bulk bar out of the way until something is ticked', async () => {
    await renderTab()
    expect(screen.queryByLabelText('Categoria')).not.toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))

    expect(screen.getByText('1 selecionado(s)')).toBeInTheDocument()
  })

  it('sends only the ticked products', async () => {
    await renderTab()
    fireEvent.click(screen.getByLabelText('Selecionar Álbum NewJeans'))
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c-kpop' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    await waitFor(() => expect(mockedBulk).toHaveBeenCalledWith(['p2'], ['c-kpop'], 'replace'))
  })

  it('selects and clears the whole page from the header tick', async () => {
    await renderTab()
    const all = screen.getByLabelText('Selecionar todos os produtos desta página')

    fireEvent.click(all)
    expect(screen.getByText('2 selecionado(s)')).toBeInTheDocument()

    fireEvent.click(all)
    expect(screen.queryByText(/selecionado\(s\)/)).not.toBeInTheDocument()
  })

  it('carries the chosen mode through instead of always replacing', async () => {
    await renderTab()
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    fireEvent.change(screen.getByLabelText('Ação na categoria'), { target: { value: 'remove' } })
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c-musica' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    await waitFor(() => expect(mockedBulk).toHaveBeenCalledWith(['p1'], ['c-musica'], 'remove'))
  })

  it('does nothing when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await renderTab()
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c-kpop' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(mockedBulk).not.toHaveBeenCalled()
  })

  it('keeps the list and the scroll while the bulk change reloads', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 })
    await renderTab()
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c-kpop' } })
    let release: (value: { products: Product[]; total: number }) => void = () => {}
    mockedList.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(mockedBulk).toHaveBeenCalled())
    expect(screen.getByText('Photocard BTS')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Carregando' })).not.toBeInTheDocument()
    release({ products: PRODUCTS, total: 2 })
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 640))
  })

  it('keeps ticks across pages and applies them together', async () => {
    const page2 = [
      makeProduct({ id: 'p3', name: 'Caneca Stray Kids' }),
      makeProduct({ id: 'p4', name: 'Boné Aespa' }),
    ]
    mockedList.mockImplementation(async (query) => {
      const page = (query as { page?: number }).page
      if (page === 2) return { products: page2, total: 50 } as never
      return { products: PRODUCTS, total: 50 } as never
    })
    await renderTab()
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    fireEvent.click(screen.getByTitle('Próxima página'))

    await waitFor(() => expect(screen.getByText('Caneca Stray Kids')).toBeInTheDocument())
    expect(screen.getByText('1 selecionado(s)')).toBeInTheDocument()
    expect(screen.getByText('1 de outra página. A ação vale para todos.')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Selecionar todos os produtos desta página'))
    expect(screen.getByText('3 selecionado(s)')).toBeInTheDocument()
    expect(screen.getByText('1 de outra página. A ação vale para todos.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c-kpop' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    await waitFor(() =>
      expect(mockedBulk).toHaveBeenCalledWith(['p1', 'p3', 'p4'], ['c-kpop'], 'replace'),
    )
    await waitFor(() => expect(screen.queryByText(/selecionado\(s\)/)).not.toBeInTheDocument())
  })

  it('drops the selection when the list is reloaded', async () => {
    await renderTab()
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    expect(screen.getByText('1 selecionado(s)')).toBeInTheDocument()

    // A new search brings different rows; the old ticks must not ride along.
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/i), {
      target: { value: 'newjeans' },
    })

    await waitFor(() => expect(screen.queryByText(/selecionado\(s\)/)).not.toBeInTheDocument())
  })
})

// "Deixei uns 5 inativos": turning a selection on or off without opening each
// product. Off is the row's soft "Desativar", never a delete.
describe('ProductsTab — ativar e desativar em massa', () => {
  const INACTIVE = [
    makeProduct({ id: 'p1', name: 'Photocard BTS', active: false }),
    makeProduct({ id: 'p2', name: 'Álbum NewJeans', active: false }),
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mockedList.mockResolvedValue({ products: INACTIVE, total: 2 } as never)
    mockedCategories.mockResolvedValue([] as never)
    mockedActive.mockResolvedValue({ updated: 2, noPrice: 0 })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })
  afterEach(() => vi.restoreAllMocks())

  async function tickAll() {
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('Selecionar todos os produtos desta página'))
    return screen.getByRole('group', { name: 'Ativar ou desativar os selecionados' })
  }

  it('activates every ticked product in one call, says how many, and clears the ticks', async () => {
    const group = await tickAll()
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Ativar 2 produto(s)?'))
    await waitFor(() => expect(mockedActive).toHaveBeenCalledWith(['p1', 'p2'], true))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 produto(s) ativado(s)'))
    await waitFor(() => expect(screen.queryByText(/selecionado\(s\)/)).not.toBeInTheDocument())
    expect(mockedBulk).not.toHaveBeenCalled()
  })

  it('deactivates with a confirmation that it is not a delete', async () => {
    const group = await tickAll()
    fireEvent.click(within(group).getByRole('button', { name: 'Desativar' }))

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('não é excluir'))
    await waitFor(() => expect(mockedActive).toHaveBeenCalledWith(['p1', 'p2'], false))
  })

  it('does nothing when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const group = await tickAll()
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))
    expect(mockedActive).not.toHaveBeenCalled()
  })

  it('names the products left off for having no price and the ones already on', async () => {
    mockedList.mockResolvedValue({
      products: [...INACTIVE, makeProduct({ id: 'p3', name: 'Caneca Twice', active: true })],
      total: 3,
    } as never)
    mockedActive.mockResolvedValue({ updated: 1, noPrice: 1 })
    const group = await tickAll()
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        '1 produto(s) ativado(s). 1 já estava(m) ativo(s). 1 sem preço ficou(aram) inativo(s): edite e ponha o preço',
      ),
    )
  })

  it('reaches ticks on other pages too', async () => {
    const page2 = [makeProduct({ id: 'p3', name: 'Caneca Twice', active: false })]
    mockedList.mockImplementation(async (query) => {
      const page = (query as { page?: number }).page
      if (page === 2) return { products: page2, total: 26 } as never
      return { products: INACTIVE, total: 26 } as never
    })
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    fireEvent.click(screen.getByTitle('Próxima página'))
    await waitFor(() => expect(screen.getByText('Caneca Twice')).toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('Selecionar Caneca Twice'))
    const group = screen.getByRole('group', { name: 'Ativar ou desativar os selecionados' })
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))

    await waitFor(() => expect(mockedActive).toHaveBeenCalledWith(['p1', 'p3'], true))
  })

  // The API caps a batch at 200 (400 otherwise); with 100 per page the
  // selection can pass it, so the bar says so before any call.
  it('blocks every bulk action past 200 and says the limit', async () => {
    const many = Array.from({ length: 201 }, (_, i) => makeProduct({ id: `p${i}`, name: `Produto ${i}` }))
    mockedList.mockResolvedValue({ products: many, total: 201 } as never)
    mockedCategories.mockResolvedValue([{ id: 'c-kpop', name: 'K-pop' }] as never)
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Produto 0')).toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('Selecionar todos os produtos desta página'))

    expect(screen.getByRole('alert')).toHaveTextContent('Máximo de 200 por vez: desmarque 1.')
    const group = screen.getByRole('group', { name: 'Ativar ou desativar os selecionados' })
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))
    fireEvent.click(within(group).getByRole('button', { name: 'Desativar' }))
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c-kpop' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(within(group).getByRole('button', { name: 'Ativar' })).toBeDisabled()
    expect(within(group).getByRole('button', { name: 'Desativar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled()
    expect(mockedActive).not.toHaveBeenCalled()
    expect(mockedBulk).not.toHaveBeenCalled()

    // One off and it goes through.
    fireEvent.click(screen.getByLabelText('Selecionar Produto 0'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))
    await waitFor(() => expect(mockedActive).toHaveBeenCalledWith(expect.any(Array), true))
    expect(mockedActive.mock.calls[0][0]).toHaveLength(200)
  })

  it('steps back when the page it was on empties under the filter', async () => {
    // Page 2 of "Inativos" activated whole: the reload says there is one page.
    let calls = 0
    mockedList.mockImplementation(async (query) => {
      calls += 1
      const page = (query as { page?: number }).page
      if (calls > 2) return { products: page === 1 ? INACTIVE : [], total: 2 } as never
      return { products: page === 2 ? [makeProduct({ id: 'p3', name: 'Caneca Twice', active: false })] : INACTIVE, total: 26 } as never
    })
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    fireEvent.click(screen.getByTitle('Próxima página'))
    await waitFor(() => expect(screen.getByText('Caneca Twice')).toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('Selecionar Caneca Twice'))
    const group = screen.getByRole('group', { name: 'Ativar ou desativar os selecionados' })
    fireEvent.click(within(group).getByRole('button', { name: 'Ativar' }))

    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    expect(mockedList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }))
  })
})

// Laura runs the panel from her phone: the table hid price, stock and every
// action past the right edge. On a phone each product is a card.
describe('ProductsTab — no celular', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPhoneScreen()
    mockedList.mockResolvedValue({ products: PRODUCTS, total: 2 } as never)
    mockedCategories.mockResolvedValue([] as never)
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows one card per product, with labelled actions, and no table', async () => {
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    expect(document.querySelector('table')).toBeNull()
    expect(screen.getAllByRole('button', { name: /Editar/ })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: /Duplicar/ })).toHaveLength(2)
  })

  it('opens the full product from the card', async () => {
    vi.mocked(getProductForEdit).mockResolvedValue(PRODUCTS[0] as never)
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    fireEvent.click(screen.getAllByRole('button', { name: /Editar/ })[0])
    await waitFor(() => expect(getProductForEdit).toHaveBeenCalledWith('p1'))
  })

  it('keeps bulk selection working', async () => {
    render(<ProductsTab />)
    await waitFor(() => expect(screen.getByText('Photocard BTS')).toBeInTheDocument())
    fireEvent.click(screen.getByLabelText('Selecionar Photocard BTS'))
    expect(screen.getByText('1 selecionado(s)')).toBeInTheDocument()
  })
})
