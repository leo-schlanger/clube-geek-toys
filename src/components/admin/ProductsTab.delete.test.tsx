/**
 * Removing a product from the catalogue (08/12/2026).
 *
 * The only action was "Desativar", which keeps the row in this list, so an
 * accidental duplicate "would not delete". Active rows deactivate; inactive
 * rows (a fresh duplicate is born inactive) get "Excluir", and a refusal from
 * the API (product already sold) is shown with its reason.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { mockPhoneScreen } from '../../test/mobile'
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

vi.mock('../../lib/admin-errors', () => ({ reportAdminError: vi.fn() }))

import { toast } from 'sonner'
import { ApiError } from '../../lib/api-client'
import {
  adminListProducts,
  deleteProduct,
  deleteProductPermanently,
  listCategories,
} from '../../lib/products'
import { reportAdminError } from '../../lib/admin-errors'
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

const ACTIVE = makeProduct({ id: 'p-on', name: 'Álbum BTS' })
const COPY = makeProduct({ id: 'p-off', name: 'Álbum BTS (cópia)', active: false })

async function renderTab() {
  render(<ProductsTab />)
  await waitFor(() => expect(screen.getByText('Álbum BTS (cópia)')).toBeInTheDocument())
}

for (const layout of ['desktop', 'phone'] as const) {
  describe(`ProductsTab — excluir (${layout})`, () => {
    beforeEach(() => {
      vi.clearAllMocks()
      if (layout === 'phone') mockPhoneScreen()
      vi.mocked(adminListProducts).mockResolvedValue({ products: [ACTIVE, COPY], total: 2 } as never)
      vi.mocked(listCategories).mockResolvedValue([] as never)
      vi.spyOn(window, 'confirm').mockReturnValue(true)
    })

    afterEach(() => vi.restoreAllMocks())

    function deleteButtons() {
      return layout === 'phone'
        ? screen.queryAllByRole('button', { name: /Excluir/ })
        : screen.queryAllByRole('button', { name: 'Excluir produto' })
    }
    function deactivateButtons() {
      return layout === 'phone'
        ? screen.queryAllByRole('button', { name: /Desativar/ })
        : screen.queryAllByRole('button', { name: 'Desativar produto' })
    }

    it('offers Excluir only on the inactive row and Desativar only on the active one', async () => {
      await renderTab()
      expect(deleteButtons()).toHaveLength(1)
      expect(deactivateButtons()).toHaveLength(1)
    })

    it('deletes the inactive copy for good and reloads the list', async () => {
      vi.mocked(deleteProductPermanently).mockResolvedValue(undefined)
      await renderTab()
      vi.mocked(adminListProducts).mockResolvedValue({ products: [ACTIVE], total: 1 } as never)
      fireEvent.click(deleteButtons()[0])
      await waitFor(() => expect(deleteProductPermanently).toHaveBeenCalledWith('p-off'))
      expect(deleteProduct).not.toHaveBeenCalled()
      await waitFor(() => expect(screen.queryByText('Álbum BTS (cópia)')).not.toBeInTheDocument())
      expect(toast.success).toHaveBeenCalledWith('Produto excluído')
    })

    it('shows the reason when the API refuses (product already sold)', async () => {
      const reason = 'Este produto já tem pedidos, então não pode ser excluído (o histórico de vendas precisa dele). Ele continua desativado e não aparece na loja.'
      vi.mocked(deleteProductPermanently).mockRejectedValue(new ApiError(reason, 409, 'PRODUCT_HAS_ORDERS'))
      await renderTab()
      fireEvent.click(deleteButtons()[0])
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason))
      // An expected refusal is not filed in error_logs.
      expect(reportAdminError).not.toHaveBeenCalled()
    })

    it('files an unexpected failure (500) and still shows a message', async () => {
      vi.mocked(deleteProductPermanently).mockRejectedValue(new ApiError('Erro interno', 500))
      await renderTab()
      fireEvent.click(deleteButtons()[0])
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Erro interno'))
      expect(reportAdminError).toHaveBeenCalledWith('product.delete', expect.any(ApiError))
    })

    it('does nothing when the confirmation is declined', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false)
      await renderTab()
      fireEvent.click(deleteButtons()[0])
      expect(deleteProductPermanently).not.toHaveBeenCalled()
    })

    it('keeps the list and the scroll position while the deleted row reloads', async () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 })
      vi.mocked(deleteProductPermanently).mockResolvedValue(undefined)
      await renderTab()
      let release: (value: { products: Product[]; total: number }) => void = () => {}
      vi.mocked(adminListProducts).mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve
          }),
      )
      fireEvent.click(deleteButtons()[0])
      await waitFor(() => expect(deleteProductPermanently).toHaveBeenCalled())
      expect(screen.getByText('Álbum BTS')).toBeInTheDocument()
      expect(screen.getByText('Álbum BTS (cópia)')).toBeInTheDocument()
      expect(screen.queryByRole('status', { name: 'Carregando' })).not.toBeInTheDocument()
      release({ products: [ACTIVE], total: 1 })
      await waitFor(() => expect(screen.queryByText('Álbum BTS (cópia)')).not.toBeInTheDocument())
      expect(scrollTo).toHaveBeenCalledWith(0, 640)
    })
  })
}
