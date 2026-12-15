/**
 * Photo order in the product form (14/12/2026).
 *
 * The phone's file picker does not show which picture is which, so the gallery
 * lands in the wrong order. Arrows and "1ª" reorder on screen. Salvar is what
 * writes it. A later upload appends and must not put the server's old order back.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { Product, Category, ProductVariant } from '../../types'

vi.mock('../../lib/logger', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

vi.mock('../../lib/products', () => ({
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  uploadProductImages: vi.fn(),
  uploadProductMedia: vi.fn(),
  uploadProductVideo: vi.fn(),
  uploadProductVideoFile: vi.fn(),
  createCategory: vi.fn(),
  deleteCategory: vi.fn(),
  replaceProductVariants: vi.fn(),
  replaceProductImage: vi.fn(),
  MAX_PRODUCT_IMAGES: 30,
  MAX_VARIANT_IMAGES: 10,
  MAX_IMAGE_UPLOAD_BATCH: 20,
  MAX_PRODUCT_CATEGORIES: 5,
}))

vi.mock('../../lib/product-image', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/product-image')>()),
  prepareProductImages: vi.fn(async (files: File[]) => ({ files, errors: [], compressedCount: 0 })),
}))

vi.mock('./ImageCropDialog', () => ({
  ImageCropDialog: ({ files, onComplete }: { files: File[]; onComplete: (f: File[]) => void }) => (
    <button type="button" onClick={() => onComplete(files)}>
      confirmar recorte
    </button>
  ),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}))

import { ProductModal } from './ProductModal'
import { updateProduct, uploadProductImages, replaceProductVariants } from '../../lib/products'

const categories: Category[] = []

function listing(images: string[], extra: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Bolsa',
    slug: 'bolsa',
    description: null,
    price: 80,
    compareAtPrice: null,
    categoryId: null,
    images,
    stock: 4,
    sku: null,
    active: true,
    featured: false,
    createdAt: '',
    updatedAt: '',
    ...extra,
  }
}

function renderEdit(product: Product) {
  render(
    <ProductModal
      mode="edit"
      product={product}
      categories={categories}
      onClose={vi.fn()}
      onSuccess={vi.fn()}
    />,
  )
}

function photoSrcs(): string[] {
  // alt="" is presentation, not role img.
  return Array.from(document.querySelectorAll('img')).map((img) => img.getAttribute('src') ?? '')
}

describe('ProductModal — ordem das fotos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('puts the last photo first and saves that order', async () => {
    const product = listing(['https://example.com/a.jpg', 'https://example.com/b.jpg'])
    vi.mocked(updateProduct).mockResolvedValue(product)
    renderEdit(product)

    fireEvent.click(screen.getByRole('tab', { name: /Fotos e vídeos/ }))
    expect(screen.getByRole('button', { name: 'Mover foto 1 para antes' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Pôr foto 1 como primeira' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Mover foto 2 para depois' })).toBeDisabled()
    const first = screen.getByRole('button', { name: 'Pôr foto 2 como primeira' })
    expect(first.className.split(/\s+/)).not.toContain('opacity-0')
    expect(first.className).not.toMatch(/group-hover/)

    fireEvent.click(first)
    expect(photoSrcs().filter((src) => src.startsWith('https://example.com/'))).toEqual([
      'https://example.com/b.jpg',
      'https://example.com/a.jpg',
    ])

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(updateProduct).toHaveBeenCalled())
    const payload = vi.mocked(updateProduct).mock.calls[0][1] as { images?: string[] }
    expect(payload.images).toEqual(['https://example.com/b.jpg', 'https://example.com/a.jpg'])
  })

  it('reordering photos keeps the form scroll where it was', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderEdit(
      listing([
        'https://example.com/a.jpg',
        'https://example.com/b.jpg',
        'https://example.com/c.jpg',
      ]),
    )
    fireEvent.click(screen.getByRole('tab', { name: /Fotos e vídeos/ }))
    const move = screen.getByRole('button', { name: 'Pôr foto 3 como primeira' })
    const scroller = move.closest('.overflow-y-auto') as HTMLElement
    expect(scroller).toBeTruthy()
    scroller.scrollTop = 240
    fireEvent.click(move)
    expect(scroller.isConnected).toBe(true)
    expect(scroller.scrollTop).toBe(240)
    expect(screen.getByRole('button', { name: 'Pôr foto 2 como primeira' }).closest('.overflow-y-auto')).toBe(
      scroller,
    )
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('steps one photo to the right', () => {
    const product = listing([
      'https://example.com/a.jpg',
      'https://example.com/b.jpg',
      'https://example.com/c.jpg',
    ])
    renderEdit(product)
    fireEvent.click(screen.getByRole('button', { name: 'Mover foto 1 para depois' }))
    expect(photoSrcs().filter((src) => src.startsWith('https://example.com/'))).toEqual([
      'https://example.com/b.jpg',
      'https://example.com/a.jpg',
      'https://example.com/c.jpg',
    ])
  })

  it('hides the arrows when there is only one photo', () => {
    renderEdit(listing(['https://example.com/a.jpg']))
    expect(screen.queryByRole('button', { name: /Mover foto/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Capa')).toBeInTheDocument()
  })

  it('keeps a local reorder when the next upload answers with the server order', async () => {
    const product = listing(['https://example.com/a.jpg', 'https://example.com/b.jpg'])
    const fresh = 'https://example.com/c.jpg'
    vi.mocked(uploadProductImages).mockResolvedValue({
      ok: true,
      product: { ...product, images: [...product.images, fresh] },
      skippedOverLimit: 0,
      added: [fresh],
    })
    renderEdit(product)

    fireEvent.click(screen.getByRole('button', { name: 'Pôr foto 2 como primeira' }))
    const input = screen.getByLabelText('Enviar imagens')
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'nova.jpg', { type: 'image/jpeg' })] },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'confirmar recorte' }))

    await waitFor(() =>
      expect(photoSrcs().filter((src) => src.startsWith('https://example.com/'))).toEqual([
        'https://example.com/b.jpg',
        'https://example.com/a.jpg',
        fresh,
      ]),
    )
  })

  it('reorders photos picked for a new product before they upload', async () => {
    const create = vi.fn((file: File) => `blob:${file.name}`)
    vi.stubGlobal('URL', { ...URL, createObjectURL: create, revokeObjectURL: vi.fn() })
    render(
      <ProductModal mode="create" categories={categories} onClose={vi.fn()} onSuccess={vi.fn()} />,
    )
    fireEvent.click(screen.getByRole('tab', { name: /Fotos e vídeos/ }))
    const input = screen.getByLabelText('Enviar imagens')
    fireEvent.change(input, {
      target: {
        files: [
          new File(['a'], 'ultima.jpg', { type: 'image/jpeg' }),
          new File(['b'], 'capa.jpg', { type: 'image/jpeg' }),
        ],
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'confirmar recorte' }))
    await screen.findByRole('button', { name: 'Pôr foto 2 como primeira' })
    fireEvent.click(screen.getByRole('button', { name: 'Pôr foto 2 como primeira' }))
    expect(photoSrcs()).toEqual(['blob:capa.jpg', 'blob:ultima.jpg'])
    vi.unstubAllGlobals()
  })

  it('reorders a variation and saves that order', async () => {
    const preto: ProductVariant = {
      id: 'v2',
      productId: 'p1',
      name: 'Preto',
      options: { Cor: 'Preto' },
      sku: 'P',
      price: 85,
      compareAtPrice: null,
      stock: 2,
      images: ['https://example.com/preto-a.jpg', 'https://example.com/preto-b.jpg'],
      active: true,
      sortOrder: 0,
    }
    const product = listing(['https://example.com/a.jpg'], {
      hasVariants: true,
      variantAxes: [{ name: 'Cor', options: ['Preto'] }],
      variants: [preto],
    })
    vi.mocked(updateProduct).mockResolvedValue(product)
    vi.mocked(replaceProductVariants).mockResolvedValue(product)
    renderEdit(product)

    fireEvent.click(screen.getByRole('tab', { name: /Variações/ }))
    expect(screen.getByRole('button', { name: 'Mover foto 1 da variação Preto para antes' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Pôr foto 2 da variação Preto como primeira' }))

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(replaceProductVariants).toHaveBeenCalled())
    const rows = vi.mocked(replaceProductVariants).mock.calls[0][2] as { name: string; images?: string[] }[]
    expect(rows.find((row) => row.name === 'Preto')?.images).toEqual([
      'https://example.com/preto-b.jpg',
      'https://example.com/preto-a.jpg',
    ])
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})
