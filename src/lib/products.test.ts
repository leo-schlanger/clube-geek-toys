import { describe, it, expect, vi, beforeEach } from 'vitest'

// Only the transport is faked. `unwrapApi` and `ApiError` stay real: they are
// what turns a failed call into a message the panel can show, and mocking them
// away would test the opposite of the thing that broke.
vi.mock('./api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api-client')>()
  return {
    ...actual,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
    },
    apiRequest: vi.fn(),
  }
})

import { api, apiRequest, ApiError } from './api-client'
import {
  listProducts,
  adminListProducts,
  getProductBySlug,
  listCategories,
  listRelatedProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  deleteProductPermanently,
  uploadProductImages,
} from './products'

const mockedApi = vi.mocked(api)
const mockedRequest = vi.mocked(apiRequest)

const product = {
  id: 'p1',
  name: 'Card',
  slug: 'card',
  description: null,
  price: 10,
  compareAtPrice: null,
  categoryId: null,
  images: [],
  stock: 5,
  sku: null,
  active: true,
  featured: false,
  wholesaleEnabled: true,
  wholesaleMinQty: 2,
  createdAt: '',
  updatedAt: '',
}

describe('products API client', () => {
  beforeEach(() => vi.clearAllMocks())

  it('listProducts with wholesale flag', async () => {
    mockedApi.get.mockResolvedValue({
      data: { products: [product], total: 1, page: 1, limit: 24 },
      status: 200,
    })
    const res = await listProducts({ wholesale: true, search: 'card', limit: 10, sort: 'name' })
    expect(mockedApi.get).toHaveBeenCalledWith(
      expect.stringMatching(/wholesale=true/),
      { skipAuth: true }
    )
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/sort=name/)
    expect(res.products).toHaveLength(1)
  })

  it('listProducts sends page and stats for SQL pagination', async () => {
    mockedApi.get.mockResolvedValue({
      data: { products: [product], total: 40, page: 2, limit: 24, missingPhotoCount: 3 },
      status: 200,
    })
    const res = await listProducts({ page: 2, limit: 24, sort: 'price_asc', stats: true })
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/page=2/)
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/limit=24/)
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/sort=price_asc/)
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/stats=true/)
    expect(res.page).toBe(2)
    expect(res.missingPhotoCount).toBe(3)
  })

  it('listProducts defaults empty', async () => {
    mockedApi.get.mockResolvedValue({ data: null, status: 200 })
    const res = await listProducts()
    expect(res.products).toEqual([])
  })

  it('getProductBySlug', async () => {
    mockedApi.get.mockResolvedValue({ data: product, status: 200 })
    expect(await getProductBySlug('card')).toEqual(product)
  })

  it('getProductBySlug null', async () => {
    mockedApi.get.mockResolvedValue({ data: null, status: 404 })
    expect(await getProductBySlug('x')).toBeNull()
  })

  // Only a 404 means «not found»; every other failure throws (no noindex).
  it.each([0, 429, 500, 502, 503])('getProductBySlug throws on status %i', async (status) => {
    mockedApi.get.mockResolvedValue({ error: 'x', status })
    await expect(getProductBySlug('x')).rejects.toThrow()
  })

  it.each([0, 429, 500, 503])('strict listCategories/listProducts throw on status %i', async (status) => {
    mockedApi.get.mockResolvedValue({ error: 'x', status })
    await expect(listCategories({ strict: true })).rejects.toThrow()
    await expect(listProducts({}, { strict: true })).rejects.toThrow()
    // Non-strict callers (admin) keep the old empty fallback.
    expect(await listCategories()).toEqual([])
    expect((await listProducts()).products).toEqual([])
  })

  it('listCategories', async () => {
    mockedApi.get.mockResolvedValue({ data: [{ id: '1', name: 'Música' }], status: 200 })
    const cats = await listCategories()
    expect(cats[0].name).toBe('Música')
  })

  it('listRelatedProducts', async () => {
    mockedApi.get.mockResolvedValue({ data: { products: [product] }, status: 200 })
    expect(await listRelatedProducts('card')).toHaveLength(1)
  })

  it('createProduct / updateProduct / deleteProduct', async () => {
    mockedApi.post.mockResolvedValue({ data: product, status: 201 })
    mockedApi.patch.mockResolvedValue({ data: { ...product, name: 'Novo' }, status: 200 })
    mockedApi.delete.mockResolvedValue({ status: 204 })
    expect(await createProduct({ name: 'Card', price: 10 })).toEqual(product)
    expect(await updateProduct('p1', { name: 'Novo' })).toMatchObject({ name: 'Novo' })
    await expect(deleteProduct('p1')).resolves.toBeUndefined()
  })

  // The whole point of the change: the panel showed "Erro ao criar produto" for
  // a 400 that named the offending field, for an expired session and for a 500
  // alike, so nobody could tell them apart.
  it('createProduct surfaces the backend message instead of a bare null', async () => {
    mockedApi.post.mockResolvedValue({
      error: 'Dados inválidos',
      code: 'VALIDATION',
      status: 400,
    })
    await expect(createProduct({ name: 'Card', price: 10 })).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Dados inválidos',
      status: 400,
      code: 'VALIDATION',
    })
  })

  it('deleteProduct rejects with the backend message', async () => {
    mockedApi.delete.mockResolvedValue({ error: 'Sessão expirada', status: 401 })
    await expect(deleteProduct('p1')).rejects.toBeInstanceOf(ApiError)
  })

  // A 5xx used to be retried three times with no idempotency key, so an insert
  // that succeeded but answered 502 left duplicates behind the error toast.
  it('product writes are sent once, with room to finish', async () => {
    mockedApi.post.mockResolvedValue({ data: product, status: 201 })
    await createProduct({ name: 'Card', price: 10 })
    expect(mockedApi.post).toHaveBeenCalledWith(
      '/products',
      expect.anything(),
      expect.objectContaining({ noRetry: true, timeoutMs: 60_000 })
    )
  })

  // The panel read the public list, which is pinned to active = TRUE: a product
  // saved inactive disappeared from the screen that had just created it.
  it('adminListProducts asks the admin route, with auth', async () => {
    mockedApi.get.mockResolvedValue({
      data: { products: [product], total: 1, page: 1, limit: 25 },
      status: 200,
    })
    await adminListProducts({ page: 2 })
    const [path, opts] = mockedApi.get.mock.calls[0]
    expect(path).toMatch(/^\/products\/admin\/catalog\?/)
    expect(path).toMatch(/page=2/)
    expect(path).not.toMatch(/status=/)
    expect(opts).toBeUndefined()
  })

  it('adminListProducts sends status; the public list never does', async () => {
    mockedApi.get.mockResolvedValue({
      data: { products: [], total: 0, page: 1, limit: 25 },
      status: 200,
    })
    await adminListProducts({ status: 'inactive' })
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/\/products\/admin\/catalog\?/)
    expect(mockedApi.get.mock.calls[0][0]).toMatch(/status=inactive/)

    await listProducts({ status: 'active', search: 'card' })
    const publicPath = String(mockedApi.get.mock.calls[1][0])
    expect(publicPath.startsWith('/products?') || publicPath.startsWith('/products/')).toBe(true)
    expect(publicPath).not.toMatch(/admin\/catalog/)
    expect(publicPath).not.toMatch(/status=/)
    expect(publicPath).toMatch(/search=card/)
  })

  it('uploadProductImages uses FormData request', async () => {
    mockedRequest.mockResolvedValue({ data: product, status: 200 })
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    const res = await uploadProductImages('p1', [file])
    expect(mockedRequest).toHaveBeenCalledWith(
      '/products/p1/images',
      expect.objectContaining({ method: 'POST', noRetry: true, timeoutMs: 120_000 })
    )
    // skippedOverLimit reports how many photos did not fit under the cap.
    // `product.images` is empty and no `accepted` came back: nothing was added.
    expect(res).toEqual({ ok: true, product, skippedOverLimit: 0, added: [] })
  })

  // The modal appends `added` instead of adopting the server's gallery, which
  // still holds photos removed on screen but not yet saved (08/12/2026).
  it('uploadProductImages reports only the new URLs, across batches', async () => {
    const files = Array.from({ length: 21 }, (_, i) => new File(['x'], `${i}.jpg`, { type: 'image/jpeg' }))
    mockedRequest
      .mockResolvedValueOnce({
        data: { ...product, images: ['removed-on-screen', 'n1'], accepted: ['n1'], skippedOverLimit: 0 },
        status: 201,
      })
      .mockResolvedValueOnce({
        data: { ...product, images: ['removed-on-screen', 'n1', 'n2'], accepted: ['n2'], skippedOverLimit: 0 },
        status: 201,
      })
    const res = await uploadProductImages('p1', files)
    expect(mockedRequest).toHaveBeenCalledTimes(2)
    expect(res).toMatchObject({ ok: true, added: ['n1', 'n2'] })
  })

  it('uploadProductImages falls back to the tail of the gallery on an API without `accepted`', async () => {
    const files = [new File(['x'], 'a.jpg'), new File(['y'], 'b.jpg'), new File(['z'], 'c.jpg')]
    mockedRequest.mockResolvedValue({
      data: { ...product, images: ['old', 'removed-on-screen', 'n1', 'n2'], skippedOverLimit: 1 },
      status: 201,
    })
    const res = await uploadProductImages('p1', files)
    expect(res).toMatchObject({ ok: true, added: ['n1', 'n2'], skippedOverLimit: 1 })
  })

  it('deleteProductPermanently calls the permanent route and surfaces a refusal', async () => {
    mockedApi.delete.mockResolvedValue({ status: 204 })
    await expect(deleteProductPermanently('p1')).resolves.toBeUndefined()
    expect(mockedApi.delete).toHaveBeenCalledWith('/products/p1/permanent', expect.anything())
    mockedApi.delete.mockResolvedValue({ error: 'Este produto já tem pedidos', code: 'PRODUCT_HAS_ORDERS', status: 409 })
    await expect(deleteProductPermanently('p1')).rejects.toMatchObject({
      message: 'Este produto já tem pedidos',
      status: 409,
      code: 'PRODUCT_HAS_ORDERS',
    })
  })

  it('uploadProductImages surfaces API error', async () => {
    mockedRequest.mockResolvedValue({ error: 'Imagem muito grande', status: 400 })
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
    const res = await uploadProductImages('p1', [file])
    expect(res).toEqual({ ok: false, error: 'Imagem muito grande' })
  })
})
