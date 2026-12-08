/**
 * Removing a photo and then sending another, in edit mode (08/12/2026).
 *
 * The upload writes to the server at once and answered with the server's whole
 * gallery, which still had the photo removed on screen (removal only saves on
 * "Salvar"). The modal adopted that list, so the removed photo came back. Same
 * for videos. Covered for a normal product and for a fresh duplicate (inactive,
 * photos pointing at the original's folder), which is how the shop hit it.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { Product, Category } from '../../types'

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

// The crop step is its own component; here it just hands the picked files on.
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
import {
  updateProduct,
  uploadProductImages,
  uploadProductMedia,
  uploadProductVideo,
  uploadProductVideoFile,
  replaceProductImage,
} from '../../lib/products'

const categories: Category[] = []

const BASE = 'https://api.example.com/uploads/products'

function makeProduct(kind: 'normal' | 'duplicate'): Product {
  const id = kind === 'normal' ? 'p-normal' : 'p-copy'
  // A duplicate keeps the original's URLs (folder of the source product).
  const folder = kind === 'normal' ? id : 'p-source'
  return {
    id,
    name: kind === 'normal' ? 'Camisa BTS' : 'Camisa BTS (cópia)',
    slug: id,
    description: null,
    price: 80,
    compareAtPrice: null,
    categoryId: null,
    images: [`${folder}/a.jpg`, `${folder}/b.jpg`].map((p) => `${BASE}/${p}`),
    videos: [
      { kind: 'youtube', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' },
    ],
    stock: 0,
    sku: null,
    active: kind === 'normal',
    featured: false,
    hasVariants: false,
    variantAxes: [],
    variants: [],
    createdAt: '',
    updatedAt: '',
  } as unknown as Product
}

function renderEdit(p: Product) {
  render(
    <ProductModal mode="edit" product={p} categories={categories} onClose={vi.fn()} onSuccess={vi.fn()} />
  )
}

function shownPhotos(): string[] {
  return screen
    .queryAllByRole('img')
    .map((img) => img.getAttribute('src') ?? '')
    .filter((src) => src.includes('/uploads/products/'))
}

for (const kind of ['normal', 'duplicate'] as const) {
  describe(`ProductModal — remover e enviar outra (${kind})`, () => {
    beforeEach(() => {
      vi.clearAllMocks()
    })

    it('a removed photo does not come back after uploading a new one, and Salvar sends the right gallery', async () => {
      const p = makeProduct(kind)
      const [first, second] = p.images
      const fresh = `${BASE}/${p.id}/new.jpg`
      // The server still has the removed photo: it only leaves on "Salvar".
      vi.mocked(uploadProductImages).mockResolvedValue({
        ok: true,
        product: { ...p, images: [first, second, fresh] },
        skippedOverLimit: 0,
        added: [fresh],
      })
      vi.mocked(updateProduct).mockResolvedValue(p)
      renderEdit(p)

      fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }))
      expect(screen.getByText(/^\(1\/30\)$/)).toBeInTheDocument()

      const input = screen.getByLabelText('Enviar imagens')
      fireEvent.change(input, { target: { files: [new File(['x'], 'nova.jpg', { type: 'image/jpeg' })] } })
      fireEvent.click(await screen.findByRole('button', { name: 'confirmar recorte' }))

      await waitFor(() => expect(uploadProductImages).toHaveBeenCalledWith(p.id, expect.any(Array)))
      await waitFor(() => expect(screen.getByText(/^\(2\/30\)$/)).toBeInTheDocument())
      expect(shownPhotos()).not.toContain(first)

      fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
      await waitFor(() => expect(updateProduct).toHaveBeenCalled())
      const payload = vi.mocked(updateProduct).mock.calls[0][1] as { images?: string[] }
      expect(payload.images).toEqual([second, fresh])
    })

    it('a removed video does not come back after uploading an MP4', async () => {
      const p = makeProduct(kind)
      const old = p.videos![0]
      const mp4 = { kind: 'file', url: `${BASE}/${p.id}/clip.mp4` }
      vi.mocked(uploadProductVideo).mockResolvedValue({
        ok: true,
        product: { ...p, videos: [old, mp4] } as unknown as Product,
      })
      vi.mocked(updateProduct).mockResolvedValue(p)
      renderEdit(p)

      fireEvent.click(screen.getByRole('button', { name: `Remover vídeo ${old.url}` }))
      const input = screen.getByLabelText('Enviar vídeo MP4')
      fireEvent.change(input, { target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] } })
      await waitFor(() => expect(uploadProductVideo).toHaveBeenCalled())
      await waitFor(() =>
        expect(screen.getByRole('button', { name: `Remover vídeo ${mp4.url}` })).toBeInTheDocument()
      )
      expect(screen.queryByRole('button', { name: `Remover vídeo ${old.url}` })).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
      await waitFor(() => expect(updateProduct).toHaveBeenCalled())
      const payload = vi.mocked(updateProduct).mock.calls[0][1] as { videos?: { url: string }[] }
      expect(payload.videos?.map((v) => v.url)).toEqual([mp4.url])
    })
  })
}

// The server's caps (30 photos, 5 videos) counted what was removed on screen
// but not saved: a full gallery with one photo removed refused the new one
// with «Remova alguma antes de enviar outra» (08/12/2026, Leo).
function fullProduct(kind: 'normal' | 'duplicate'): Product {
  const p = makeProduct(kind)
  const folder = kind === 'normal' ? p.id : 'p-source'
  return {
    ...p,
    images: Array.from({ length: 30 }, (_, i) => `${BASE}/${folder}/${i}.jpg`),
    videos: Array.from({ length: 5 }, (_, i) => ({ kind: 'youtube', url: `https://www.youtube.com/watch?v=vid${i}aaaaaa` })),
  } as unknown as Product
}

for (const kind of ['normal', 'duplicate'] as const) {
  describe(`ProductModal — teto com remoção não salva (${kind})`, () => {
    beforeEach(() => {
      vi.clearAllMocks()
    })
    afterEach(() => {
      vi.restoreAllMocks()
    })

    async function pickPhoto() {
      fireEvent.change(screen.getByLabelText('Enviar imagens'), {
        target: { files: [new File(['x'], 'nova.jpg', { type: 'image/jpeg' })] },
      })
      fireEvent.click(await screen.findByRole('button', { name: 'confirmar recorte' }))
    }

    it('full gallery, one removed: the new photo goes up via /media and Salvar writes 30', async () => {
      const p = fullProduct(kind)
      const fresh = `${BASE}/${p.id}/new.jpg`
      vi.mocked(uploadProductMedia).mockResolvedValue({ ok: true, urls: [fresh] })
      vi.mocked(updateProduct).mockResolvedValue(p)
      renderEdit(p)

      fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }))
      await pickPhoto()

      await waitFor(() => expect(uploadProductMedia).toHaveBeenCalledWith(p.id, expect.any(Array)))
      expect(uploadProductImages).not.toHaveBeenCalled()
      await waitFor(() => expect(screen.getByText(/^\(30\/30\)$/)).toBeInTheDocument())

      fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
      await waitFor(() => expect(updateProduct).toHaveBeenCalled())
      const payload = vi.mocked(updateProduct).mock.calls[0][1] as { images?: string[] }
      expect(payload.images).toEqual([...p.images.slice(1), fresh])
    })

    it('recropping a photo that is not on the server yet swaps it locally', async () => {
      const p = fullProduct(kind)
      const fresh = `${BASE}/${p.id}/new.jpg`
      const recropped = `${BASE}/${p.id}/new-recrop.jpg`
      vi.mocked(uploadProductMedia)
        .mockResolvedValueOnce({ ok: true, urls: [fresh] })
        .mockResolvedValueOnce({ ok: true, urls: [recropped] })
      vi.mocked(updateProduct).mockResolvedValue(p)
      // fileFromImageUrl fetches the bytes back.
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(new Blob(['x'], { type: 'image/jpeg' }), { headers: { 'Content-Type': 'image/jpeg' } })
      )
      renderEdit(p)

      fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }))
      await pickPhoto()
      await waitFor(() => expect(screen.getByText(/^\(30\/30\)$/)).toBeInTheDocument())

      fireEvent.click(screen.getByRole('button', { name: 'Editar foto 30' }))
      fireEvent.click(await screen.findByRole('button', { name: 'confirmar recorte' }))
      await waitFor(() => expect(uploadProductMedia).toHaveBeenCalledTimes(2))
      expect(replaceProductImage).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
      await waitFor(() => expect(updateProduct).toHaveBeenCalled())
      const payload = vi.mocked(updateProduct).mock.calls[0][1] as { images?: string[] }
      expect(payload.images).toEqual([...p.images.slice(1), recropped])
    })

    it('gallery not full: still saves on the spot (unchanged path)', async () => {
      const p = makeProduct(kind)
      const fresh = `${BASE}/${p.id}/new.jpg`
      vi.mocked(uploadProductImages).mockResolvedValue({
        ok: true,
        product: { ...p, images: [...p.images, fresh] },
        skippedOverLimit: 0,
        added: [fresh],
      })
      renderEdit(p)
      fireEvent.click(screen.getByRole('button', { name: 'Remover foto 1' }))
      await pickPhoto()
      await waitFor(() => expect(uploadProductImages).toHaveBeenCalled())
      expect(uploadProductMedia).not.toHaveBeenCalled()
    })

    it('5 saved videos, one removed: the MP4 is stored without appending and Salvar writes 5', async () => {
      const p = fullProduct(kind)
      const removed = p.videos![0]
      const mp4 = { kind: 'file', url: `${BASE}/${p.id}/clip.mp4` }
      vi.mocked(uploadProductVideoFile).mockResolvedValue({ ok: true, video: mp4 as never })
      vi.mocked(updateProduct).mockResolvedValue(p)
      renderEdit(p)

      fireEvent.click(screen.getByRole('button', { name: `Remover vídeo ${removed.url}` }))
      fireEvent.change(screen.getByLabelText('Enviar vídeo MP4'), {
        target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] },
      })
      await waitFor(() => expect(uploadProductVideoFile).toHaveBeenCalledWith(p.id, expect.any(File)))
      expect(uploadProductVideo).not.toHaveBeenCalled()
      await waitFor(() =>
        expect(screen.getByRole('button', { name: `Remover vídeo ${mp4.url}` })).toBeInTheDocument()
      )

      fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
      await waitFor(() => expect(updateProduct).toHaveBeenCalled())
      const payload = vi.mocked(updateProduct).mock.calls[0][1] as { videos?: { url: string }[] }
      expect(payload.videos?.map((v) => v.url)).toEqual([...p.videos!.slice(1).map((v) => v.url), mp4.url])
    })

    it('a failed MP4 upload does not leave the spinner on', async () => {
      const p = makeProduct(kind)
      vi.mocked(uploadProductVideo).mockResolvedValue({ ok: false, error: 'Falha no upload do vídeo.' })
      renderEdit(p)
      const input = screen.getByLabelText('Enviar vídeo MP4')
      fireEvent.change(input, { target: { files: [new File(['x'], 'clip.mp4', { type: 'video/mp4' })] } })
      await waitFor(() => expect(uploadProductVideo).toHaveBeenCalled())
      await waitFor(() => expect(screen.getByLabelText('Enviar vídeo MP4')).not.toBeDisabled())
    })
  })
}
