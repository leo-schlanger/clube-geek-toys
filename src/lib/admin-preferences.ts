/** Per-browser admin choices. Missing key means the default, not a store-wide setting. */

export const SHOW_CANCELLED_ORDERS_KEY = 'geekpop-admin-show-cancelled'

/** Cancelled orders stay hidden until this browser asks for them. */
export function readShowCancelledOrders(): boolean {
  try {
    return localStorage.getItem(SHOW_CANCELLED_ORDERS_KEY) === '1'
  } catch {
    return false
  }
}

export function writeShowCancelledOrders(show: boolean): void {
  try {
    localStorage.setItem(SHOW_CANCELLED_ORDERS_KEY, show ? '1' : '0')
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
}
