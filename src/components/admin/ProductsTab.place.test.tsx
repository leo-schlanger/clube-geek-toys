/**
 * Saving a product used to swap the catalogue for a spinner. The page
 * collapsed and the browser jumped to the top. Save and create keep the
 * list and the scroll; a new status filter does not.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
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

vi.mock('./ProductModal', () => ({
  ProductModal: ({
    onSuccess,
    mode,
  }: {
    onSuccess: () => void
    mode: 'create' | 'edit'
  }) => (
    <button type="button" onClick={onSuccess}>
      {mode === 'create' ? 'confirmar criar' : 'confirmar salvar'}
    </button>
  ),
}))

vi.mock('../../lib/admin-errors', () => ({ reportAdminError: vi.fn() }))

import { adminListProducts, getProductForEdit, listCategories } from '../../lib/products'
import { ProductsTab } from './ProductsTab'

function makeProduct(over: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Álbum BTS',
    slug: 'album-bts',
    price: 30,
    stock: 5,
    active: true,
    featured: false,
    images: [],
    ...over,
  } as Product
}

const ACTIVE = makeProduct()

async function renderTab(products: Product[] = [ACTIVE], total = products.length) {
  vi.mocked(adminListProducts).mockResolvedValue({ products, total } as never)
  render(<ProductsTab />)
  await waitFor(() => expect(screen.getByText('Álbum BTS')).toBeInTheDocument())
}

describe('ProductsTab — lugar da lista ao salvar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listCategories).mockResolvedValue([] as never)
    vi.mocked(getProductForEdit).mockResolvedValue(ACTIVE as never)
  })

  afterEach(() => vi.restoreAllMocks())

  async function saveFrom(buttonName: 'confirmar salvar' | 'confirmar criar') {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 })
    let release: (value: { products: Product[]; total: number }) => void = () => {}
    vi.mocked(adminListProducts).mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    fireEvent.click(screen.getByRole('button', { name: buttonName }))
    await waitFor(() => expect(adminListProducts).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Álbum BTS')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Carregando' })).not.toBeInTheDocument()
    release({ products: [ACTIVE], total: 1 })
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 640))
  }

  it('keeps the list and the scroll when the edit modal saves', async () => {
    await renderTab()
    fireEvent.click(screen.getByRole('button', { name: 'Editar produto' }))
    expect(await screen.findByRole('button', { name: 'confirmar salvar' })).toBeInTheDocument()
    await saveFrom('confirmar salvar')
  })

  it('keeps the list and the scroll when a new product is created', async () => {
    await renderTab()
    fireEvent.click(screen.getByRole('button', { name: 'Novo Produto' }))
    expect(await screen.findByRole('button', { name: 'confirmar criar' })).toBeInTheDocument()
    await saveFrom('confirmar criar')
  })
})

describe('ProductsTab — ativos e inativos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listCategories).mockResolvedValue([] as never)
  })

  afterEach(() => vi.restoreAllMocks())

  it('starts with both, then asks SQL for one side and resets the page', async () => {
    await renderTab([ACTIVE], 50)
    const first = vi.mocked(adminListProducts).mock.calls[0][0]
    expect(first.status).toBeUndefined()

    fireEvent.click(screen.getByTitle('Próxima página'))
    await waitFor(() =>
      expect(adminListProducts).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }))
    )

    vi.mocked(adminListProducts).mockResolvedValue({ products: [], total: 0 } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Inativos' }))
    await waitFor(() =>
      expect(adminListProducts).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'inactive', page: 1 })
      )
    )
    expect(await screen.findByText('Nenhum produto inativo')).toBeInTheDocument()
    expect(screen.queryByText('Nenhum produto cadastrado')).not.toBeInTheDocument()

    vi.mocked(adminListProducts).mockResolvedValue({ products: [], total: 0 } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Ativos' }))
    await waitFor(() =>
      expect(adminListProducts).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active', page: 1 })
      )
    )
    expect(await screen.findByText('Nenhum produto ativo')).toBeInTheDocument()

    vi.mocked(adminListProducts).mockResolvedValue({ products: [ACTIVE], total: 1 } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }))
    await waitFor(() => expect(screen.getByText('Álbum BTS')).toBeInTheDocument())
    const last = vi.mocked(adminListProducts).mock.calls.at(-1)?.[0]
    expect(last?.status).toBeUndefined()
    expect(last?.page).toBe(1)
  })

  it('a new search may replace the list with the spinner', async () => {
    await renderTab()
    let release: (value: { products: Product[]; total: number }) => void = () => {}
    vi.mocked(adminListProducts).mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/i), {
      target: { value: 'zzz' },
    })
    expect(await screen.findByRole('status', { name: 'Carregando' })).toBeInTheDocument()
    release({ products: [], total: 0 })
    expect(await screen.findByText('Nenhum produto encontrado')).toBeInTheDocument()
  })
})
