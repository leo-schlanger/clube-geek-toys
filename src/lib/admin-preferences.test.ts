import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  SHOW_CANCELLED_ORDERS_KEY,
  readShowCancelledOrders,
  writeShowCancelledOrders,
} from './admin-preferences'

const store: Record<string, string> = {}

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key]
  vi.mocked(localStorage.getItem).mockImplementation((key: string) => store[key] ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((key: string, value: string) => {
    store[key] = value
  })
})

describe('show cancelled orders', () => {
  it('stays off until this browser turns it on', () => {
    expect(readShowCancelledOrders()).toBe(false)
    writeShowCancelledOrders(false)
    expect(localStorage.getItem(SHOW_CANCELLED_ORDERS_KEY)).toBe('0')
    expect(readShowCancelledOrders()).toBe(false)

    writeShowCancelledOrders(true)
    expect(readShowCancelledOrders()).toBe(true)
  })

  it('treats anything other than "1" as hidden', () => {
    localStorage.setItem(SHOW_CANCELLED_ORDERS_KEY, 'true')
    expect(readShowCancelledOrders()).toBe(false)
  })
})
