/**
 * StockTab — adjusting stock, which Laura does from her phone.
 *
 * On a phone the stock field used to sit past the right edge of a six-column
 * table. These pin that the card's field saves, and that a failed save gives
 * the field back instead of leaving it disabled.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { mockPhoneScreen } from '../../test/mobile'
import type { StockRow } from '../../lib/stock'

const mocks = vi.hoisted(() => ({
  listStock: vi.fn(),
  adjustStock: vi.fn(),
  setLowStockThreshold: vi.fn(),
}))

vi.mock('../../lib/stock', () => ({
  listStock: mocks.listStock,
  adjustStock: mocks.adjustStock,
  setLowStockThreshold: mocks.setLowStockThreshold,
  listStockMovements: vi.fn(),
  movementLabel: (m: string) => m,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { StockTab } from './StockTab'

const ROW: StockRow = {
  productId: 'p1',
  productName: 'Holder Photocard SKZOO',
  productSlug: 'holder-skzoo',
  variantId: 'v1',
  variantName: 'Dwaekki',
  sku: 'SKZ-01',
  stock: 3,
  lowStockThreshold: 2,
  active: true,
  imageUrl: null,
  status: 'ok',
}

describe('StockTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listStock.mockResolvedValue({
      rows: [ROW],
      total: 1,
      summary: { out: 0, low: 0, ok: 1 },
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('saves the stock typed in the phone card', async () => {
    mockPhoneScreen()
    mocks.adjustStock.mockResolvedValue({ ...ROW, stock: 7 })
    render(<StockTab />)

    const field = await screen.findByLabelText('Estoque de Holder Photocard SKZOO Dwaekki')
    expect(document.querySelector('table')).toBeNull()
    fireEvent.change(field, { target: { value: '7' } })
    fireEvent.blur(field)

    await waitFor(() =>
      expect(mocks.adjustStock).toHaveBeenCalledWith({ productId: 'p1', variantId: 'v1', stock: 7 })
    )
    expect(screen.getByRole('button', { name: /Histórico/ })).toBeInTheDocument()
  })

  it('gives the field back when the save returns nothing', async () => {
    mocks.adjustStock.mockResolvedValue(null)
    render(<StockTab />)

    const field = await screen.findByLabelText('Estoque de Holder Photocard SKZOO Dwaekki')
    fireEvent.change(field, { target: { value: '9' } })
    fireEvent.blur(field)

    await waitFor(() => expect(mocks.adjustStock).toHaveBeenCalled())
    await waitFor(() => expect(field).not.toBeDisabled())
  })

  it('apagar o estoque e sair do campo não grava 0: volta ao valor salvo', async () => {
    mockPhoneScreen()
    render(<StockTab />)

    const field = await screen.findByLabelText('Estoque de Holder Photocard SKZOO Dwaekki')
    fireEvent.change(field, { target: { value: '' } })
    expect(field).toHaveDisplayValue('')
    fireEvent.blur(field)

    await waitFor(() => expect(field).toHaveDisplayValue('3'))
    expect(mocks.adjustStock).not.toHaveBeenCalled()
  })

  it('apagar o «Avisar em» e sair não grava 0', async () => {
    mockPhoneScreen()
    render(<StockTab />)

    const field = await screen.findByLabelText('Limite de aviso de Holder Photocard SKZOO')
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)

    expect(field).toHaveDisplayValue('2')
    expect(mocks.setLowStockThreshold).not.toHaveBeenCalled()
  })

  it('falha ao gravar: volta ao valor salvo e deixa o erro na linha até gravar', async () => {
    mockPhoneScreen()
    mocks.adjustStock.mockRejectedValueOnce(new Error('Server error: 500'))
    render(<StockTab />)

    const field = await screen.findByLabelText('Estoque de Holder Photocard SKZOO Dwaekki')
    fireEvent.change(field, { target: { value: '7' } })
    fireEvent.blur(field)

    const erro = await screen.findByRole('alert')
    expect(erro).toHaveTextContent('Não salvou 7. Continua 3. Tente de novo.')
    await waitFor(() => expect(field).toHaveDisplayValue('3'))
    await waitFor(() => expect(field).not.toBeDisabled())

    mocks.adjustStock.mockResolvedValueOnce({ ...ROW, stock: 7 })
    fireEvent.change(field, { target: { value: '7' } })
    fireEvent.blur(field)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(field).toHaveDisplayValue('7')
  })

  it('mostra só os inativos e diz quando não há nenhum', async () => {
    mocks.listStock.mockResolvedValue({
      rows: [],
      total: 0,
      summary: { out: 2, low: 1, ok: 4 },
    })
    render(<StockTab />)
    fireEvent.click(await screen.findByRole('button', { name: 'Inativos' }))
    await waitFor(() =>
      expect(mocks.listStock).toHaveBeenCalledWith(expect.objectContaining({ filter: 'inactive', page: 1 }))
    )
    expect(mocks.listStock.mock.calls.at(-1)?.[0].includeInactive).toBeUndefined()
    expect(await screen.findByText('Nenhum produto inativo')).toBeInTheDocument()
    expect(screen.getByText('2 esgotado(s)')).toBeInTheDocument()
    expect(screen.getByText('1 acabando')).toBeInTheDocument()
    expect(screen.getByText('4 ok')).toBeInTheDocument()
  })

  it('Enter grava uma vez só, mesmo com o blur extra do campo desativado', async () => {
    mockPhoneScreen()
    let resolve: (v: StockRow) => void = () => {}
    mocks.adjustStock.mockImplementation(() => new Promise<StockRow>((r) => (resolve = r)))
    render(<StockTab />)

    const field = await screen.findByLabelText('Estoque de Holder Photocard SKZOO Dwaekki')
    fireEvent.change(field, { target: { value: '5' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    fireEvent.blur(field)
    fireEvent.blur(field)
    resolve({ ...ROW, stock: 5 })

    await waitFor(() => expect(field).toHaveDisplayValue('5'))
    expect(mocks.adjustStock).toHaveBeenCalledTimes(1)
  })
})
