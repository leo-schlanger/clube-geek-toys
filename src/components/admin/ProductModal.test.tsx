import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
  createCategory: vi.fn(),
  deleteCategory: vi.fn(),
  replaceProductVariants: vi.fn(),
  MAX_PRODUCT_IMAGES: 30,
  MAX_VARIANT_IMAGES: 10,
  MAX_IMAGE_UPLOAD_BATCH: 20,
  MAX_PRODUCT_CATEGORIES: 5,
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}))

import { ProductModal } from './ProductModal'
import { updateProduct, replaceProductVariants } from '../../lib/products'
import { toast } from 'sonner'
import { ApiError } from '../../lib/api-client'
import { mockPhoneScreen } from '../../test/mobile'

const mockedUpdate = vi.mocked(updateProduct)
const mockedReplace = vi.mocked(replaceProductVariants)

const categories: Category[] = [
  {
    id: 'c1',
    name: 'Acessório',
    slug: 'acessorio',
    description: null,
    active: true,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  },
]

const product: Product = {
  id: 'p1',
  name: 'Bolsa',
  slug: 'bolsa',
  description: null,
  price: 80,
  compareAtPrice: null,
  categoryId: 'c1',
  images: ['https://example.com/listing.jpg', 'https://example.com/extra.jpg'],
  stock: 10,
  sku: null,
  active: true,
  featured: false,
  hasVariants: true,
  variantAxes: [{ name: 'Cor', options: ['Rosa', 'Preto'] }],
  variants: [
    {
      id: 'v1',
      productId: 'p1',
      name: 'Rosa',
      options: { Cor: 'Rosa' },
      sku: 'R',
      price: 80,
      compareAtPrice: null,
      stock: 4,
      images: [],
      active: true,
      sortOrder: 0,
    },
    {
      id: 'v2',
      productId: 'p1',
      name: 'Preto',
      options: { Cor: 'Preto' },
      sku: 'P',
      price: 85,
      compareAtPrice: null,
      stock: 2,
      images: ['https://example.com/preto.jpg'],
      active: true,
      sortOrder: 1,
    },
  ],
  createdAt: '',
  updatedAt: '',
}

describe('ProductModal — per-variant photo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows per-SKU photo controls and gallery picker', () => {
    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    expect(screen.getByText(/SKU\(s\) — cada um com fotos próprias/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Enviar imagens/i)).toBeInTheDocument()
    const listingInput = screen.getByLabelText(/Enviar imagens/i)
    expect(listingInput).toHaveAttribute('type', 'file')
    expect(listingInput.className).not.toMatch(/\bhidden\b/)
    expect(screen.getByLabelText(/Enviar foto da variação Rosa/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Enviar foto da variação Preto/i)).toBeInTheDocument()
    // Listing gallery available to assign from
    expect(screen.getAllByText(/Da galeria/i).length).toBeGreaterThan(0)
    expect(screen.getAllByTitle('Usar esta imagem na variação').length).toBeGreaterThan(0)
  })

  it('assigns gallery image to a variant row', async () => {
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
    const onSuccess = vi.fn()

    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={onSuccess}
      />
    )

    // First "From gallery" thumb on the Rosa row
    const galleryThumbs = screen.getAllByTitle('Usar esta imagem na variação')
    expect(galleryThumbs.length).toBeGreaterThan(0)
    fireEvent.click(galleryThumbs[0])

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => {
      expect(mockedReplace).toHaveBeenCalled()
    })

    const variantsArg = mockedReplace.mock.calls[0][2] as { name: string; images?: string[] }[]
    const rosa = variantsArg.find((v) => v.name === 'Rosa')
    expect(rosa?.images?.[0]).toBe('https://example.com/listing.jpg')
    expect(toast.success).toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalled()
  })

  it('applies pasted URL as variant image', async () => {
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)

    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    const urlInputs = screen.getAllByPlaceholderText(/cole URL da foto desta variação/i)
    fireEvent.change(urlInputs[0], { target: { value: 'https://cdn.example.com/rosa-sku.jpg' } })
    // OK next to first URL field
    const okButtons = screen.getAllByRole('button', { name: 'OK' })
    fireEvent.click(okButtons[0])

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())

    const variantsArg = mockedReplace.mock.calls[0][2] as { name: string; images?: string[] }[]
    expect(variantsArg.find((v) => v.name === 'Rosa')?.images?.[0]).toBe(
      'https://cdn.example.com/rosa-sku.jpg'
    )
  })

  it('opens the crop dialog when a listing image is picked', () => {
    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
    const input = screen.getByLabelText(/Enviar imagens/i) as HTMLInputElement
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'foto.jpg', {
      type: 'image/jpeg',
    })
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByRole('dialog', { name: /Cortar imagem/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Aplicar recorte/i })).toBeInTheDocument()
  })
})

describe('ProductModal — generating combinations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const semVariacao: Product = { ...product, hasVariants: false, variantAxes: [], variants: [] }

  it('uses the typed option even without pressing "+"', () => {
    // The natural path for someone who skipped the hint: type "Rosa" and go
    // straight to generate. That text used to be discarded, generating nothing.
    render(
      <ProductModal
        mode="edit"
        product={semVariacao}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    fireEvent.click(screen.getByLabelText(/Ativar variações/i))
    fireEvent.change(screen.getByPlaceholderText('Ex.: Rosa'), { target: { value: 'Rosa' } })
    fireEvent.click(screen.getByRole('button', { name: /Gerar combinações/i }))

    expect(screen.getByText(/1 SKU\(s\)/)).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('complains about the axis name, not the options, when the axis is empty', () => {
    render(
      <ProductModal
        mode="edit"
        product={semVariacao}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    fireEvent.click(screen.getByLabelText(/Ativar variações/i))
    fireEvent.change(screen.getByPlaceholderText('Cor'), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText('Ex.: Rosa'), { target: { value: 'Rosa' } })
    fireEvent.click(screen.getByRole('button', { name: /Gerar combinações/i }))

    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/nome ao tipo/i))
  })
})

describe('ProductModal — rascunho pendente no Salvar', () => {
  // All of these silently dropped data: the admin typed, hit save, saw
  // "product updated" and the value did not exist. No error anywhere.
  beforeEach(() => {
    vi.clearAllMocks()
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
  })

  const semVariacao: Product = { ...product, hasVariants: false, variantAxes: [], variants: [] }

  function renderModal(p: Product) {
    render(
      <ProductModal
        mode="edit"
        product={p}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
  }

  it('saves a pasted video link without pressing add', async () => {
    renderModal(semVariacao)

    fireEvent.change(screen.getByPlaceholderText(/Colar link do YouTube/i), {
      target: { value: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    const payload = mockedUpdate.mock.calls[0][1] as { videos?: { url: string }[] }
    expect(payload.videos).toEqual([
      { kind: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    ])
  })

  /**
   * A live product at R$ 0,00 is not a giveaway, it is a gap — and the only
   * thing that noticed was `createOrder`, at the customer's last click. On
   * 09/09/2026 one of them took six runs at the checkout and left.
   */
  it('refuses to publish a product without a price', async () => {
    renderModal(semVariacao)

    fireEvent.change(screen.getByPlaceholderText(/Ex\.: 7500 ou 149,90/i), {
      target: { value: '0' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(String(mockedUpdate.mock.calls.length)).toBe('0')
  })

  // Zero stays legal while the listing is off: that is how a product gets
  // drafted before its price is decided.
  it('accepts R$ 0,00 on an inactive product', async () => {
    renderModal({ ...semVariacao, active: false })

    fireEvent.change(screen.getByPlaceholderText(/Ex\.: 7500 ou 149,90/i), {
      target: { value: '0' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
  })

  it('blocks the save when the pasted video link is invalid', async () => {
    renderModal(semVariacao)

    fireEvent.change(screen.getByPlaceholderText(/Colar link do YouTube/i), {
      target: { value: 'https://vimeo.com/12345' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it('generates the SKUs when axes were filled without pressing generate', async () => {
    renderModal(semVariacao)

    fireEvent.click(screen.getByLabelText(/Ativar variações/i))
    fireEvent.change(screen.getByPlaceholderText('Cor'), { target: { value: 'Cor' } })
    fireEvent.change(screen.getByPlaceholderText(/Ou cole várias/i), {
      target: { value: 'Rosa, Preto' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect(mockedReplace.mock.calls[0][1]).toEqual([{ name: 'Cor', options: ['Rosa', 'Preto'] }])
    const rows = mockedReplace.mock.calls[0][2] as { name: string }[]
    expect(rows.map((r) => r.name)).toEqual(['Rosa', 'Preto'])
  })

  it('adds a new option to a product that already has variants', async () => {
    renderModal(product)

    // "Azul" joins the axes without regenerating; the existing rows keep their
    // ids, prices and photos.
    fireEvent.change(screen.getByPlaceholderText(/Ou cole várias/i), {
      target: { value: 'Rosa, Preto, Azul' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as {
      id?: string
      name: string
      images?: string[]
    }[]
    expect(rows.map((r) => r.name)).toEqual(['Rosa', 'Preto', 'Azul'])
    expect(rows.find((r) => r.name === 'Preto')?.id).toBe('v2')
    expect(rows.find((r) => r.name === 'Preto')?.images).toEqual(['https://example.com/preto.jpg'])
    expect(rows.find((r) => r.name === 'Azul')?.id).toBeUndefined()
  })

  it('warns instead of saving silently when variants are enabled with no axis', async () => {
    renderModal(semVariacao)

    fireEvent.click(screen.getByLabelText(/Ativar variações/i))
    fireEvent.change(screen.getByPlaceholderText('Cor'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/tipo \+ opções/i))
    )
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it('saves a pasted variant photo URL without pressing OK', async () => {
    renderModal(product)

    const urlInputs = screen.getAllByPlaceholderText(/cole URL da foto desta variação/i)
    fireEvent.change(urlInputs[0], { target: { value: 'https://cdn.example.com/rosa-draft.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string; images?: string[] }[]
    expect(rows.find((r) => r.name === 'Rosa')?.images).toEqual([
      'https://cdn.example.com/rosa-draft.jpg',
    ])
  })
})

describe('ProductModal — multiple photos per variant', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function renderEdit() {
    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
  }

  it('accumulates variant photos instead of replacing the previous one', async () => {
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
    renderEdit()

    // "Preto" already has a photo in the fixture; pasting a URL must add, not replace.
    const urlInputs = screen.getAllByPlaceholderText(/cole URL da foto desta variação/i)
    fireEvent.change(urlInputs[1], { target: { value: 'https://cdn.example.com/preto-2.jpg' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'OK' })[1])

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())

    const variantsArg = mockedReplace.mock.calls[0][2] as { name: string; images?: string[] }[]
    expect(variantsArg.find((v) => v.name === 'Preto')?.images).toEqual([
      'https://example.com/preto.jpg',
      'https://cdn.example.com/preto-2.jpg',
    ])
  })

  it('does not append a variant photo to the listing gallery', async () => {
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
    renderEdit()

    const before = screen.getByText(/^\(2\/30\)$/)
    expect(before).toBeInTheDocument()

    const urlInputs = screen.getAllByPlaceholderText(/cole URL da foto desta variação/i)
    fireEvent.change(urlInputs[0], { target: { value: 'https://cdn.example.com/rosa.jpg' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'OK' })[0])

    // The listing gallery count must not move: that is what used to blow the cap.
    expect(screen.getByText(/^\(2\/30\)$/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    const payload = mockedUpdate.mock.calls[0][1] as { images?: string[] }
    expect(payload.images).toEqual([
      'https://example.com/listing.jpg',
      'https://example.com/extra.jpg',
    ])
  })

  it('rejects a photo above the per-variant cap', () => {
    const cheio: Product = {
      ...product,
      variants: [
        {
          ...product.variants![0],
          images: Array.from({ length: 10 }, (_, i) => `https://example.com/rosa-${i}.jpg`),
        },
      ],
      variantAxes: [{ name: 'Cor', options: ['Rosa'] }],
    }
    render(
      <ProductModal
        mode="edit"
        product={cheio}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )

    const urlInput = screen.getByPlaceholderText(/cole URL da foto desta variação/i)
    fireEvent.change(urlInput, { target: { value: 'https://cdn.example.com/mais-uma.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))

    expect(toast.error).toHaveBeenCalledWith('Máximo de 10 fotos por variação')
  })
})

describe('ProductModal — form tabs', () => {
  // The modal was ~1100 lines of fields in one scroll and the video block sat
  // in the final third, where it went unfound. Tabs fix that, but only if they
  // hide no work and break no save.
  beforeEach(() => {
    vi.clearAllMocks()
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
  })

  function renderEdit(p: Product = product) {
    render(
      <ProductModal
        mode="edit"
        product={p}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
  }

  function painelDaAba(nome: RegExp): HTMLElement {
    const aba = screen.getByRole('tab', { name: nome })
    // The panel is the tablist's sibling, in the order the groups were mounted.
    const idx = screen.getAllByRole('tab').indexOf(aba)
    const tablist = aba.closest('[role="tablist"]') as HTMLElement
    const paineis = Array.from(tablist.parentElement!.children).filter(
      (el) => el !== tablist
    ) as HTMLElement[]
    return paineis[idx]
  }

  it('opens on the first tab and hides the other sections', () => {
    renderEdit()

    expect(screen.getByRole('tab', { name: /Básico/ })).toHaveAttribute('aria-selected', 'true')
    expect(painelDaAba(/Básico/)).not.toHaveClass('hidden')
    expect(painelDaAba(/Fotos e vídeos/)).toHaveClass('hidden')
    expect(painelDaAba(/Variações/)).toHaveClass('hidden')
  })

  it('the tab counter reveals content hidden inside', () => {
    // This was the gap: with no counter, hiding behind a tab merely swaps
    // one discoverability problem for another.
    renderEdit()

    // 2 photos in the fixture.
    expect(screen.getByRole('tab', { name: /Fotos e vídeos/ })).toHaveTextContent('2')
    // 2 SKUs in the fixture.
    expect(screen.getByRole('tab', { name: /Variações/ })).toHaveTextContent('2')
  })

  it('switching tabs reveals a section without unmounting the others', () => {
    renderEdit()

    fireEvent.click(screen.getByRole('tab', { name: /Fotos e vídeos/ }))

    expect(painelDaAba(/Fotos e vídeos/)).not.toHaveClass('hidden')
    expect(painelDaAba(/Básico/)).toHaveClass('hidden')
    // The hidden tab's field stays in the DOM, which is what lets a draft typed
    // there survive the tab switch and reach the save.
    expect(screen.getByLabelText(/Nome do Produto/i)).toBeInTheDocument()
  })

  it('a draft typed in one tab survives the switch and reaches the save', async () => {
    const semVariacao: Product = { ...product, hasVariants: false, variantAxes: [], variants: [] }
    renderEdit(semVariacao)

    fireEvent.click(screen.getByRole('tab', { name: /Fotos e vídeos/ }))
    fireEvent.change(screen.getByPlaceholderText(/Colar link do YouTube/i), {
      target: { value: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    })
    // Return to Basics and save from there; the video must not be lost.
    fireEvent.click(screen.getByRole('tab', { name: /Básico/ }))
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    const payload = mockedUpdate.mock.calls[0][1] as { videos?: { url: string }[] }
    expect(payload.videos).toHaveLength(1)
  })

  it('a validation error jumps to the tab holding the field', async () => {
    const semVariacao: Product = { ...product, hasVariants: false, variantAxes: [], variants: [] }
    renderEdit(semVariacao)

    // The invalid link lives on Media; the save fires from Basics.
    fireEvent.click(screen.getByRole('tab', { name: /Fotos e vídeos/ }))
    fireEvent.change(screen.getByPlaceholderText(/Colar link do YouTube/i), {
      target: { value: 'https://vimeo.com/12345' },
    })
    fireEvent.click(screen.getByRole('tab', { name: /Básico/ }))
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(mockedUpdate).not.toHaveBeenCalled()
    // Without the jump, the warning would point at an off-screen field.
    expect(screen.getByRole('tab', { name: /Fotos e vídeos/ })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  })

  it('an empty name returns to the first tab even after leaving it', async () => {
    renderEdit()

    fireEvent.change(screen.getByLabelText(/Nome do Produto/i), { target: { value: '' } })
    fireEvent.click(screen.getByRole('tab', { name: /Variações/ }))
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Informe o nome do produto')
    )
    expect(screen.getByRole('tab', { name: /Básico/ })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('ProductModal — estoque com variação', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
  })

  function renderEdit(p: Product = product) {
    render(
      <ProductModal
        mode="edit"
        product={p}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
  }

  it('com variação, a ficha mostra a soma como texto (sem campo) e leva à aba Variações', () => {
    renderEdit()

    // No input at all: a read-only number box looked editable on the phone.
    expect(screen.queryByRole('spinbutton', { name: 'Estoque' })).toBeNull()
    expect(document.querySelector('#product-stock')).toBeNull()
    expect(screen.getByTestId('product-stock-total')).toHaveTextContent('6 unidades, soma das 2 variações')
    expect(screen.getByText(/o estoque se edita em cada uma, na aba Variações/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Editar estoque nas variações' }))
    expect(screen.getByRole('tab', { name: /Variações/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('no celular, o estoque da variação esvazia com backspace e grava o número digitado', async () => {
    mockPhoneScreen()
    const user = userEvent.setup()
    renderEdit()

    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    const rosa = screen.getByRole('spinbutton', { name: 'Estoque Rosa' })
    await user.click(rosa)
    await user.keyboard('{End}{Backspace}{Backspace}')
    // Used to snap back to "0" (Number("") === 0), then "020".
    expect(rosa).toHaveDisplayValue('')
    await user.keyboard('20')
    expect(rosa).toHaveDisplayValue('20')
    expect(screen.getByTestId('product-stock-total')).toHaveTextContent('22 unidades')

    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string; stock: number }[]
    expect(rows.find((r) => r.name === 'Rosa')?.stock).toBe(20)
    expect(rows.find((r) => r.name === 'Preto')?.stock).toBe(2)
    vi.restoreAllMocks()
  })

  it('o preço da variação também esvazia ao apagar', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    const preco = screen.getByRole('textbox', { name: 'Preço Rosa' })
    await user.clear(preco)
    expect(preco).toHaveDisplayValue('')
    await user.type(preco, '75.5')
    expect(preco).toHaveDisplayValue('75.5')
  })

  it('estoque de variação vazio não salva como 0: avisa e não grava', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    await user.clear(screen.getByRole('spinbutton', { name: 'Estoque Rosa' }))
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Estoque inválido na variação "Rosa"'))
    )
    expect(mockedReplace).not.toHaveBeenCalled()
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  // Production 07/12/2026: every new SKU copied the product's stock, which with
  // variations is the saved sum (bonés: 15 x 15 = 225, then 105 x 225).
  it.each([
    ['Gerar combinações', true],
    ['Salvar (sem gerar)', false],
  ])('variação nova nasce com estoque 0, nunca com o do produto (%s)', async (_label, generate) => {
    const user = userEvent.setup()
    // Stale parent stock on purpose: 10 while the SKUs sum 6.
    renderEdit({ ...product, stock: 10 })
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    // The field holds the current options text ("Rosa, Preto"): append.
    await user.type(screen.getByPlaceholderText(/Ou cole várias/i), ', Azul, Verde')
    if (generate) {
      await user.click(screen.getAllByRole('button', { name: /Gerar combinações/ })[0])
      expect(screen.getByRole('spinbutton', { name: 'Estoque Azul' })).toHaveDisplayValue('0')
      expect(screen.getByTestId('product-stock-total')).toHaveTextContent('6 unidades')
    }
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string; stock: number }[]
    expect(rows.map((r) => [r.name, r.stock])).toEqual([
      ['Rosa', 4],
      ['Preto', 2],
      ['Azul', 0],
      ['Verde', 0],
    ])
  })

  it('no celular, preenche o mesmo estoque em todas as variações só depois de confirmar, sem gravar', async () => {
    mockPhoneScreen()
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    await user.type(screen.getByRole('spinbutton', { name: 'Estoque de cada variação' }), '7')
    await user.click(screen.getByRole('button', { name: 'Preencher' }))

    const aviso = screen.getByRole('alert')
    expect(aviso).toHaveTextContent('Vai trocar o estoque de 2 variação(ões) para 7 cada (Rosa, Preto)')
    expect(aviso).toHaveTextContent('Total do produto depois: 14')
    // Nothing changes before Confirmar.
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')

    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('7')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Preto' })).toHaveDisplayValue('7')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mockedReplace).not.toHaveBeenCalled()
    expect(mockedUpdate).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string; stock: number }[]
    expect(rows.map((r) => [r.name, r.stock])).toEqual([
      ['Rosa', 7],
      ['Preto', 7],
    ])
    vi.restoreAllMocks()
  })

  it('preenche só as variações da opção escolhida', async () => {
    const user = userEvent.setup()
    const duasCores: Product = {
      ...product,
      variantAxes: [
        { name: 'Cor', options: ['Rosa', 'Preto'] },
        { name: 'Tam', options: ['P', 'M'] },
      ],
      variants: ['Rosa / P', 'Rosa / M', 'Preto / P', 'Preto / M'].map((name, i) => {
        const [cor, tam] = name.split(' / ')
        return {
          ...product.variants![0],
          id: `v${i}`,
          name,
          options: { Cor: cor, Tam: tam },
          stock: 1,
          sortOrder: i,
        }
      }),
    }
    renderEdit(duasCores)
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    await user.selectOptions(screen.getByRole('combobox', { name: 'Aplicar em' }), 'Só Cor: Rosa (2)')
    await user.type(screen.getByRole('spinbutton', { name: 'Estoque de cada variação' }), '5')
    await user.click(screen.getByRole('button', { name: 'Preencher' }))
    expect(screen.getByRole('alert')).toHaveTextContent('2 variação(ões) para 5 cada (Rosa / P, Rosa / M)')
    expect(screen.getByRole('alert')).toHaveTextContent('Total do produto depois: 12')
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    const valores = ['Rosa / P', 'Rosa / M', 'Preto / P', 'Preto / M'].map(
      (n) => (screen.getByRole('spinbutton', { name: `Estoque ${n}` }) as HTMLInputElement).value
    )
    expect(valores).toEqual(['5', '5', '1', '1'])
  })

  it('cancelar não muda nada e estoque vazio não abre a confirmação', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    await user.click(screen.getByRole('button', { name: 'Preencher' }))
    expect(toast.error).toHaveBeenCalledWith('Digite o estoque (número inteiro a partir de 0).')
    expect(screen.queryByRole('alert')).toBeNull()

    await user.type(screen.getByRole('spinbutton', { name: 'Estoque de cada variação' }), '9')
    await user.click(screen.getByRole('button', { name: 'Preencher' }))
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')
  })

  it('no celular, preenche o mesmo preço em todas as variações só depois de confirmar, sem gravar', async () => {
    mockPhoneScreen()
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    expect(screen.getByText('Mesmo estoque ou preço em várias variações')).toBeInTheDocument()
    expect(screen.getAllByRole('combobox', { name: 'Aplicar em' })).toHaveLength(1)

    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '19.90')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))

    const aviso = screen.getByRole('alert')
    expect(aviso).toHaveTextContent('Vai trocar o preço de 2 variação(ões) para R$ 19,90 cada (Rosa, Preto)')
    expect(aviso).toHaveTextContent('Só grava quando você clicar em Salvar')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    // Text stays on the row; nothing is written before Confirmar.
    expect(screen.getByRole('textbox', { name: 'Preço Rosa' })).toHaveDisplayValue('80')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Preto' })).toHaveDisplayValue('2')

    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(screen.getByRole('textbox', { name: 'Preço Rosa' })).toHaveDisplayValue('19.90')
    expect(screen.getByRole('textbox', { name: 'Preço Preto' })).toHaveDisplayValue('19.90')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Preto' })).toHaveDisplayValue('2')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mockedReplace).not.toHaveBeenCalled()
    expect(mockedUpdate).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string; price: number; stock: number }[]
    // Save sends Number (API money is a number). 19.90 survives as 19.9, not 19 or 0.
    expect(rows.map((r) => [r.name, r.price, r.stock])).toEqual([
      ['Rosa', 19.9, 4],
      ['Preto', 19.9, 2],
    ])
    vi.restoreAllMocks()
  })

  it('preenche o preço só das variações da opção escolhida', async () => {
    const user = userEvent.setup()
    const duasCores: Product = {
      ...product,
      variantAxes: [
        { name: 'Cor', options: ['Rosa', 'Preto'] },
        { name: 'Tam', options: ['P', 'M'] },
      ],
      variants: ['Rosa / P', 'Rosa / M', 'Preto / P', 'Preto / M'].map((name, i) => {
        const [cor, tam] = name.split(' / ')
        return {
          ...product.variants![0],
          id: `v${i}`,
          name,
          options: { Cor: cor, Tam: tam },
          stock: 1,
          sortOrder: i,
        }
      }),
    }
    renderEdit(duasCores)
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    await user.selectOptions(screen.getByRole('combobox', { name: 'Aplicar em' }), 'Só Cor: Rosa (2)')
    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '19.90')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      '2 variação(ões) para R$ 19,90 cada (Rosa / P, Rosa / M)'
    )
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    const precos = ['Rosa / P', 'Rosa / M', 'Preto / P', 'Preto / M'].map(
      (n) => (screen.getByRole('textbox', { name: `Preço ${n}` }) as HTMLInputElement).value
    )
    const estoques = ['Rosa / P', 'Rosa / M', 'Preto / P', 'Preto / M'].map(
      (n) => (screen.getByRole('spinbutton', { name: `Estoque ${n}` }) as HTMLInputElement).value
    )
    expect(precos).toEqual(['19.90', '19.90', '80', '80'])
    expect(estoques).toEqual(['1', '1', '1', '1'])
    expect(mockedReplace).not.toHaveBeenCalled()
  })

  it('preço 0 abre a confirmação e, ao confirmar, grava 0 na linha', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '0')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(screen.getByRole('alert')).toHaveTextContent('para R$ 0,00 cada (Rosa, Preto)')
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(screen.getByRole('textbox', { name: 'Preço Rosa' })).toHaveDisplayValue('0')
    expect(screen.getByRole('textbox', { name: 'Preço Preto' })).toHaveDisplayValue('0')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')
    expect(mockedReplace).not.toHaveBeenCalled()
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it('cancelar o preço não muda as linhas e preço inválido não abre a confirmação', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    const preco = screen.getByRole('textbox', { name: 'Preço de cada variação' })

    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(toast.error).toHaveBeenCalledWith('Digite o preço (de 0 a 999.999,99).')
    expect(screen.queryByRole('alert')).toBeNull()

    for (const bad of ['-1', 'abc', '1000000']) {
      fireEvent.change(preco, { target: { value: bad } })
      await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
      expect(screen.queryByRole('alert')).toBeNull()
    }
    expect(toast.error).toHaveBeenCalledTimes(4)

    fireEvent.change(preco, { target: { value: '12.50' } })
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Preço Rosa' })).toHaveDisplayValue('80')
    expect(screen.getByRole('textbox', { name: 'Preço Preto' })).toHaveDisplayValue('85')
  })

  it('preencher preço não altera o estoque e o fluxo do estoque continua com um só aviso', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))

    await user.type(screen.getByRole('spinbutton', { name: 'Estoque de cada variação' }), '3')
    await user.click(screen.getByRole('button', { name: 'Preencher' }))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Vai trocar o estoque de 2 variação(ões) para 3 cada')

    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '19.90')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Vai trocar o preço de')
    expect(screen.getByRole('alert')).not.toHaveTextContent('estoque')

    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(screen.getByRole('textbox', { name: 'Preço Rosa' })).toHaveDisplayValue('19.90')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Preto' })).toHaveDisplayValue('2')
    expect(mockedReplace).not.toHaveBeenCalled()
  })

  it('cada campo só apaga o seu aviso e Aplicar em apaga os dois', async () => {
    const user = userEvent.setup()
    renderEdit()
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    const estoque = screen.getByRole('spinbutton', { name: 'Estoque de cada variação' })
    const preco = screen.getByRole('textbox', { name: 'Preço de cada variação' })

    await user.type(preco, '10')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(screen.getByRole('alert')).toHaveTextContent('preço')
    await user.type(preco, '5')
    expect(screen.queryByRole('alert')).toBeNull()

    await user.type(estoque, '7')
    await user.click(screen.getByRole('button', { name: 'Preencher' }))
    expect(screen.getByRole('alert')).toHaveTextContent('estoque')
    await user.type(preco, '0')
    expect(screen.getByRole('alert')).toHaveTextContent('estoque')
    await user.type(estoque, '1')
    expect(screen.queryByRole('alert')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(screen.getByRole('alert')).toHaveTextContent('preço')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Aplicar em' }), 'Só Cor: Rosa (1)')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Preço Rosa' })).toHaveDisplayValue('80')
    expect(screen.getByRole('spinbutton', { name: 'Estoque Rosa' })).toHaveDisplayValue('4')
  })

  it('no cadastro, o estoque digitado na ficha não é copiado para cada variação', async () => {
    const user = userEvent.setup()
    render(
      <ProductModal mode="create" categories={categories} onClose={vi.fn()} onSuccess={vi.fn()} />
    )
    await user.type(screen.getByLabelText('Estoque'), '15')
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    await user.click(screen.getByLabelText(/Ativar variações/i))
    await user.type(screen.getByPlaceholderText('Cor'), 'Cor')
    await user.type(screen.getByPlaceholderText(/Ou cole várias/i), 'A, B, C')
    await user.click(screen.getAllByRole('button', { name: /Gerar combinações/ })[0])

    for (const n of ['A', 'B', 'C']) {
      expect(screen.getByRole('spinbutton', { name: `Estoque ${n}` })).toHaveDisplayValue('0')
    }
    expect(screen.getByTestId('product-stock-total')).toHaveTextContent('0 unidades')
  })

  it('grava o estoque de cada variação e não manda o do produto', async () => {
    renderEdit()

    fireEvent.click(screen.getByRole('tab', { name: /Variações/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Estoque Rosa' }), {
      target: { value: '9' },
    })
    expect(screen.getByTestId('product-stock-total')).toHaveTextContent('11 unidades')

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const payload = mockedUpdate.mock.calls[0][1] as { stock?: number }
    expect(payload.stock).toBeUndefined()
    const rows = mockedReplace.mock.calls[0][2] as { name: string; stock: number }[]
    expect(rows.find((r) => r.name === 'Rosa')?.stock).toBe(9)
    expect(rows.find((r) => r.name === 'Preto')?.stock).toBe(2)
  })

  it('sem variação, estoque vazio não salva como 0: avisa e não grava', async () => {
    const user = userEvent.setup()
    renderEdit({ ...product, hasVariants: false, variantAxes: [], variants: [], stock: 3 })
    await user.clear(screen.getByLabelText('Estoque'))
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Estoque inválido. Use um número inteiro a partir de 0.')
    )
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it('continua gravando o estoque quando o produto não tem variação', async () => {
    const semVariacao: Product = {
      ...product,
      hasVariants: false,
      variantAxes: [],
      variants: [],
      stock: 3,
    }
    renderEdit(semVariacao)

    const stock = screen.getByLabelText('Estoque')
    expect(stock).not.toHaveAttribute('readonly')
    fireEvent.change(stock, { target: { value: '8' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    expect(mockedUpdate.mock.calls[0][1]).toMatchObject({ stock: 8 })
    expect(mockedReplace).not.toHaveBeenCalled()
  })
})

describe('ProductModal — falhas e fechamento', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // The reason for the whole change: a 400 naming the invalid field, an expired
  // session and a 500 all reached this screen as "Erro ao atualizar produto".
  it('shows what the server actually said, not a generic failure', async () => {
    mockedUpdate.mockRejectedValue(
      new ApiError('Dados inválidos: preço acima do limite', 400, 'VALIDATION')
    )
    const onSuccess = vi.fn()

    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={onSuccess}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Dados inválidos: preço acima do limite')
    })
    expect(onSuccess).not.toHaveBeenCalled()
  })

  // Four tabs, mostly filled on a phone where the card is nearly full-width:
  // a stray tap on the backdrop used to discard the lot without a word.
  it('does not close when the backdrop is tapped', () => {
    const onClose = vi.fn()

    const { container } = render(
      <ProductModal
        mode="create"
        product={null}
        categories={categories}
        onClose={onClose}
        onSuccess={vi.fn()}
      />
    )

    const overlay = container.querySelector('.modal-overlay')
    expect(overlay).not.toBeNull()
    fireEvent.click(overlay as Element)

    expect(onClose).not.toHaveBeenCalled()
  })

  it('asks before throwing away a form that has been filled in', () => {
    const onClose = vi.fn()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(
      <ProductModal
        mode="create"
        product={null}
        categories={categories}
        onClose={onClose}
        onSuccess={vi.fn()}
      />
    )

    fireEvent.change(screen.getByLabelText(/Nome do Produto/i), {
      target: { value: 'Chaveiro novo' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }))

    expect(confirmSpy).toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    confirmSpy.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }))
    expect(onClose).toHaveBeenCalled()

    confirmSpy.mockRestore()
  })

  it('closes straight away when nothing was typed', () => {
    const onClose = vi.fn()
    const confirmSpy = vi.spyOn(window, 'confirm')

    render(
      <ProductModal
        mode="create"
        product={null}
        categories={categories}
        onClose={onClose}
        onSuccess={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }))

    expect(confirmSpy).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
    confirmSpy.mockRestore()
  })
})

/**
 * 10/12/2026: the product price typed in the Basics tab of a product with
 * variations was saved by the PATCH and then replaced by the server with the
 * lowest SKU price (`replaceVariants`). With every SKU at 0 it stayed R$ 0,00.
 */
describe('ProductModal — preço com e sem variação', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
  })

  function renderEdit(p: Product) {
    render(
      <ProductModal
        mode="edit"
        product={p}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
  }

  const zerado: Product = {
    ...product,
    price: 0,
    active: false,
    variants: product.variants!.map((v) => ({ ...v, price: 0, stock: 0 })),
  }

  // Same rule as the bulk "Ativar" (SELLABLE_PRICE_SQL): only an active
  // variant sells, so an active product needs one priced above zero. Every
  // combination of two SKUs (price 0/30 × active on/off).
  const COMBOS = [0, 30].flatMap((p1) =>
    [true, false].flatMap((a1) => [0, 30].flatMap((p2) => [true, false].map((a2) => [p1, a1, p2, a2] as const)))
  )
  it.each(COMBOS)('produto ativo, SKUs (%s, ativa %s) e (%s, ativa %s)', async (p1, a1, p2, a2) => {
    const [v1, v2] = product.variants!
    renderEdit({
      ...product,
      active: true,
      variants: [
        { ...v1, price: p1, active: a1 },
        { ...v2, price: p2, active: a2 },
      ],
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))

    const sellable = (a1 && p1 > 0) || (a2 && p2 > 0)
    if (sellable) {
      await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    } else {
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Produto ativo precisa de pelo menos uma variação ativa com preço acima de R$ 0,00.'
        )
      )
      expect(mockedUpdate).not.toHaveBeenCalled()
    }
  })

  it('com variações a R$ 0,00 (caso da Laura) a ficha não tem campo de preço e manda para a aba Variações', () => {
    renderEdit(zerado)

    expect(document.querySelector('#product-price')).toBeNull()
    expect(screen.getByTestId('product-price-from')).toHaveTextContent('A partir de R$ 0,00')
    expect(screen.getByText(/As variações estão sem preço/)).toBeInTheDocument()
    // Compare-at and cost fall back to the parent on the SKUs: still editable.
    expect(screen.getByLabelText('Preço "de" (opcional)')).toBeInTheDocument()
    expect(screen.getByLabelText('Custo (opcional)')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Editar preço nas variações' }))
    expect(screen.getByRole('tab', { name: /Variações/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('preço preenchido em lote chega às variações e o produto grava o menor preço', async () => {
    const user = userEvent.setup()
    renderEdit(zerado)
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '29.90')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    await user.click(screen.getByRole('tab', { name: /Básico/ }))
    expect(screen.getByTestId('product-price-from')).toHaveTextContent('A partir de R$ 29,90')

    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect((mockedUpdate.mock.calls[0][1] as { price: number }).price).toBe(29.9)
    const rows = mockedReplace.mock.calls[0][2] as { price: number }[]
    expect(rows.map((r) => r.price)).toEqual([29.9, 29.9])
  })

  // Family: every bulk field typed but not applied (price and stock), with and
  // without the confirmation open, must stop the save instead of writing the
  // rows unchanged.
  for (const kind of ['preço', 'estoque'] as const) {
    for (const step of ['só digitado', 'aviso aberto', 'cancelado'] as const) {
      it(`${kind} em lote ${step} e não confirmado: Salvar avisa e não grava`, async () => {
        const user = userEvent.setup()
        renderEdit(zerado)
        await user.click(screen.getByRole('tab', { name: /Variações/ }))
        const field = kind === 'preço' ? 'Preço de cada variação' : 'Estoque de cada variação'
        const button = kind === 'preço' ? 'Preencher preço' : 'Preencher'
        await user.type(screen.getByRole(kind === 'preço' ? 'textbox' : 'spinbutton', { name: field }), '30')
        if (step !== 'só digitado') await user.click(screen.getByRole('button', { name: button }))
        if (step === 'cancelado') {
          await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Cancelar' }))
        }
        await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
        await waitFor(() => expect(toast.error).toHaveBeenCalled())
        expect(String(vi.mocked(toast.error).mock.calls.at(-1)?.[0])).toContain(
          kind === 'preço' ? 'o preço "30" em "Preço de cada"' : 'o estoque "30" em "Estoque de cada"'
        )
        expect(mockedUpdate).not.toHaveBeenCalled()
        expect(mockedReplace).not.toHaveBeenCalled()
      })
    }
  }

  it('lote confirmado e depois uma linha editada à mão grava a linha editada', async () => {
    const user = userEvent.setup()
    renderEdit(zerado)
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '30')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    const preto = screen.getByRole('textbox', { name: 'Preço Preto' })
    await user.clear(preto)
    await user.type(preto, '35')
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect((mockedReplace.mock.calls[0][2] as { price: number }[]).map((r) => r.price)).toEqual([30, 35])
    expect((mockedUpdate.mock.calls[0][1] as { price: number }).price).toBe(30)
  })

  it('o preço do produto ignora variação desativada (mesma regra do servidor)', async () => {
    renderEdit({
      ...product,
      variants: [
        { ...product.variants![0], price: 10, active: false },
        { ...product.variants![1], price: 50 },
      ],
    })
    expect(screen.getByTestId('product-price-from')).toHaveTextContent('A partir de R$ 50,00')
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect((mockedUpdate.mock.calls[0][1] as { price: number }).price).toBe(50)
  })

  it('preço "de" e custo da ficha seguem no PATCH de um produto com variação', async () => {
    renderEdit(zerado)
    fireEvent.change(screen.getByLabelText('Preço "de" (opcional)'), { target: { value: '49.90' } })
    fireEvent.change(screen.getByLabelText('Custo (opcional)'), { target: { value: '12.5' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect(mockedUpdate.mock.calls[0][1]).toMatchObject({ compareAtPrice: 49.9, costPrice: 12.5 })
  })

  const semVariacao: Product = { ...product, hasVariants: false, variantAxes: [], variants: [], active: false }

  for (const [typed, expected] of [
    ['29.90', 29.9],
    ['0', 0],
    ['7500', 7500],
  ] as const) {
    it(`sem variação, o preço digitado "${typed}" é o que vai no PATCH`, async () => {
      renderEdit(semVariacao)
      fireEvent.change(screen.getByLabelText('Preço (R$)'), { target: { value: typed } })
      fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
      await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
      expect((mockedUpdate.mock.calls[0][1] as { price: number }).price).toBe(expected)
      expect(mockedReplace).not.toHaveBeenCalled()
    })
  }

  it('sem variação, preço vazio não salva como R$ 0,00: avisa e não grava', async () => {
    const user = userEvent.setup()
    renderEdit(semVariacao)
    await user.clear(screen.getByLabelText('Preço (R$)'))
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Digite o preço (0 deixa o produto como rascunho, sem vender).')
    )
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it('o preço digitado antes de gerar as combinações semeia as variações e vira só leitura', async () => {
    renderEdit({ ...semVariacao, price: 0 })
    fireEvent.change(screen.getByLabelText('Preço (R$)'), { target: { value: '19.90' } })
    fireEvent.click(screen.getByLabelText(/Ativar variações/i))
    // No SKU yet: the field stays typeable so it can seed them.
    expect(screen.getByLabelText('Preço (R$)')).toHaveValue('19.90')
    fireEvent.change(screen.getByPlaceholderText('Ex.: Rosa'), { target: { value: 'Rosa' } })
    fireEvent.click(screen.getByRole('button', { name: /Gerar combinações/i }))
    fireEvent.click(screen.getByRole('tab', { name: /Básico/ }))
    expect(document.querySelector('#product-price')).toBeNull()
    expect(screen.getByTestId('product-price-from')).toHaveTextContent('A partir de R$ 19,90')

    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect((mockedUpdate.mock.calls[0][1] as { price: number }).price).toBe(19.9)
    expect((mockedReplace.mock.calls[0][2] as { price: number }[]).map((r) => r.price)).toEqual([19.9])
  })

  // 11/12/2026: number fields dropped the comma in desktop Chrome ("29,90" →
  // 2990). Every money field of the product form, typed the pt-BR way.
  it('vírgula em todos os campos de dinheiro: ficha sem variação', async () => {
    const user = userEvent.setup()
    renderEdit(semVariacao)
    for (const [label, typed] of [
      ['Preço (R$)', '29,90'],
      ['Preço "de" (opcional)', '1.234,50'],
      ['Custo (opcional)', '12,5'],
    ] as const) {
      const input = screen.getByLabelText(label)
      await user.clear(input)
      await user.type(input, typed)
      expect(input).toHaveValue(typed)
    }
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    expect(mockedUpdate.mock.calls[0][1]).toMatchObject({
      price: 29.9,
      compareAtPrice: 1234.5,
      costPrice: 12.5,
    })
  })

  it('vírgula nas medidas da embalagem: "16,5" cm não vira 165', async () => {
    const user = userEvent.setup()
    renderEdit(semVariacao)
    for (const [label, typed] of [
      ['Comp. (cm)', '16,5'],
      ['Larg. (cm)', '11.5'],
      ['Alt. (cm)', '6'],
    ] as const) {
      const input = screen.getByLabelText(label)
      await user.clear(input)
      await user.type(input, typed)
    }
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled())
    expect(mockedUpdate.mock.calls[0][1]).toMatchObject({ lengthCm: 16.5, widthCm: 11.5, heightCm: 6 })
  })

  it('medida inválida não salva', async () => {
    const user = userEvent.setup()
    renderEdit(semVariacao)
    const input = screen.getByLabelText('Comp. (cm)')
    await user.clear(input)
    await user.type(input, '16,5cm')
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Medida inválida')))
    expect(mockedUpdate).not.toHaveBeenCalled()
  })

  it('vírgula no preço da linha e no preço em lote das variações', async () => {
    const user = userEvent.setup()
    renderEdit(zerado)
    await user.click(screen.getByRole('tab', { name: /Variações/ }))
    await user.type(screen.getByRole('textbox', { name: 'Preço de cada variação' }), '19,90')
    await user.click(screen.getByRole('button', { name: 'Preencher preço' }))
    expect(screen.getByRole('alert')).toHaveTextContent('R$ 19,90 cada')
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    const preto = screen.getByRole('textbox', { name: 'Preço Preto' })
    await user.clear(preto)
    await user.type(preto, '24,5')
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    expect((mockedReplace.mock.calls[0][2] as { price: number }[]).map((r) => r.price)).toEqual([19.9, 24.5])
    expect((mockedUpdate.mock.calls[0][1] as { price: number }).price).toBe(19.9)
  })

  it('preço com texto inválido não salva', async () => {
    const user = userEvent.setup()
    renderEdit(semVariacao)
    const input = screen.getByLabelText('Preço (R$)')
    await user.clear(input)
    await user.type(input, '29,9,0')
    await user.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(String(vi.mocked(toast.error).mock.calls.at(-1)?.[0])).toContain('Preço inválido')
    expect(mockedUpdate).not.toHaveBeenCalled()
  })
})

describe('ProductModal — remover uma cor', () => {
  // 14/12/2026: tirar o chip (ou zerar o estoque) deixava o SKU. A cor era o
  // exemplo; qualquer opção tem de poder sair da lista.
  beforeEach(() => {
    vi.clearAllMocks()
    mockedUpdate.mockResolvedValue(product)
    mockedReplace.mockResolvedValue(product)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  function renderEdit() {
    render(
      <ProductModal
        mode="edit"
        product={product}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
  }

  it('tira a variação e a opção quando a cor é removida no X', () => {
    renderEdit()
    fireEvent.click(screen.getByRole('button', { name: 'Remover Preto' }))
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Remover Preto/))
    expect(screen.queryByRole('button', { name: 'Remover variação Preto' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remover Preto' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remover variação Rosa' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Ou cole várias/i)).toHaveValue('Rosa')
  })

  it('grava sem a cor removida', async () => {
    renderEdit()
    fireEvent.click(screen.getByRole('button', { name: 'Remover variação Preto' }))
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string }[]
    expect(rows.map((row) => row.name)).toEqual(['Rosa'])
    expect(mockedReplace.mock.calls[0][1]).toEqual([{ name: 'Cor', options: ['Rosa'] }])
  })

  it('não tira a cor se a confirmação for cancelada', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderEdit()
    fireEvent.click(screen.getByRole('button', { name: 'Remover variação Preto' }))
    expect(screen.getByRole('button', { name: 'Remover variação Preto' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Ou cole várias/i)).toHaveValue('Rosa, Preto')
  })

  it('zerar o estoque não apaga a variação', async () => {
    renderEdit()
    fireEvent.change(screen.getByLabelText('Estoque Preto'), {
      target: { value: '0' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string; stock: number }[]
    expect(rows.map((row) => row.name)).toEqual(['Rosa', 'Preto'])
    expect(rows.find((row) => row.name === 'Preto')?.stock).toBe(0)
  })

  it('pede confirmação no Salvar quando a cor sai do texto das opções', async () => {
    renderEdit()
    fireEvent.change(screen.getByPlaceholderText(/Ou cole várias/i), { target: { value: 'Rosa' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(mockedReplace).toHaveBeenCalled())
    const rows = mockedReplace.mock.calls[0][2] as { name: string }[]
    expect(rows.map((row) => row.name)).toEqual(['Rosa'])
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Preto/))
  })

  it('mantém a variação se a confirmação do Salvar for cancelada', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderEdit()
    fireEvent.change(screen.getByPlaceholderText(/Ou cole várias/i), { target: { value: 'Rosa' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/i }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/continua na lista/)))
    expect(mockedReplace).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Remover variação Preto' })).toBeInTheDocument()
  })

  it('tira só a combinação removida e deixa a cor se outra variação ainda a usa', () => {
    const matriz: Product = {
      ...product,
      variantAxes: [
        { name: 'Cor', options: ['Rosa', 'Preto'] },
        { name: 'Tamanho', options: ['M'] },
      ],
      variants: [
        {
          id: 'v1',
          productId: 'p1',
          name: 'Rosa / M',
          options: { Cor: 'Rosa', Tamanho: 'M' },
          sku: 'RM',
          price: 80,
          compareAtPrice: null,
          stock: 1,
          images: [],
          active: true,
          sortOrder: 0,
        },
        {
          id: 'v2',
          productId: 'p1',
          name: 'Preto / M',
          options: { Cor: 'Preto', Tamanho: 'M' },
          sku: 'PM',
          price: 85,
          compareAtPrice: null,
          stock: 1,
          images: [],
          active: true,
          sortOrder: 1,
        },
      ],
    }
    render(
      <ProductModal
        mode="edit"
        product={matriz}
        categories={categories}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remover variação Preto / M' }))
    expect(screen.queryByRole('button', { name: 'Remover variação Preto / M' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remover variação Rosa / M' })).toBeInTheDocument()
    const fields = screen.getAllByPlaceholderText(/Ou cole várias/i)
    expect(fields[0]).toHaveValue('Rosa')
    expect(fields[1]).toHaveValue('M')
  })
})
