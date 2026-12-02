/**
 * The orders list hides cancelled orders until this browser asks for them.
 * The cut is a query param, so the page total matches the rows on screen.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SHOW_CANCELLED_ORDERS_KEY } from '../../lib/admin-preferences'

const store: Record<string, string> = {}

const adminListOrders = vi.hoisted(() => vi.fn())

vi.mock('../../lib/orders', () => ({
  adminListOrders,
  awaitingPickupRelease: () => false,
  awaitingPosting: () => false,
  cardRefusal: () => null,
  needsShippingLabel: () => false,
  refundOrder: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { OrdersTab } from './OrdersTab'

const paid = {
  id: 'o1',
  orderNumber: 48,
  customerName: 'Larissa Abreu',
  customerEmail: 'larissa@example.com',
  status: 'paid',
  total: 120,
  createdAt: '2026-11-01T15:00:00.000Z',
  paymentMethod: 'pix',
  deliveryMethod: 'shipping',
}

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key]
  vi.mocked(localStorage.getItem).mockImplementation((key: string) => store[key] ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((key: string, value: string) => {
    store[key] = value
  })
  adminListOrders.mockReset()
  adminListOrders.mockResolvedValue({ orders: [paid], total: 1, page: 1, limit: 25 })
})

describe('OrdersTab', () => {
  it('asks the server to leave cancelled orders out', async () => {
    render(<OrdersTab />)

    expect(await screen.findAllByText('#48')).not.toHaveLength(0)
    expect(adminListOrders).toHaveBeenCalledWith({ excludeStatus: 'cancelled', page: 1, limit: 25 })
    expect(screen.getByRole('checkbox', { name: 'Mostrar cancelados' })).not.toBeChecked()
    expect(screen.getByText(/Cancelados ocultos/)).toBeInTheDocument()
  })

  it('remembers the choice and sends the open list', async () => {
    const user = userEvent.setup()
    render(<OrdersTab />)
    await screen.findAllByText('#48')

    await user.click(screen.getByRole('checkbox', { name: 'Mostrar cancelados' }))

    await waitFor(() =>
      expect(adminListOrders).toHaveBeenLastCalledWith({ page: 1, limit: 25 })
    )
    expect(localStorage.getItem(SHOW_CANCELLED_ORDERS_KEY)).toBe('1')
  })

  it('shows only cancelled orders when that status is chosen, and turns the switch on', async () => {
    const user = userEvent.setup()
    render(<OrdersTab />)
    await screen.findAllByText('#48')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filtrar pedidos por status' }), 'cancelled')

    await waitFor(() =>
      expect(adminListOrders).toHaveBeenLastCalledWith({ status: 'cancelled', page: 1, limit: 25 })
    )
    expect(screen.getByRole('checkbox', { name: 'Mostrar cancelados' })).toBeChecked()
  })
})
