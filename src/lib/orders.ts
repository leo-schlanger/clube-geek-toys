import { api, unwrapApi } from './api-client'
import type { DeliveryMethod, Order, OrderStatus, PixQRData } from '../types'
import type { CartItem } from '../types'

export interface ShippingAddressPayload {
  cep: string
  street: string
  number: string
  complement?: string
  neighborhood: string
  city: string
  state: string
  recipientName?: string
}

export interface CreateOrderPayload {
  items: { productId: string; quantity: number; variantId?: string }[]
  /** `document` is the buyer's CPF (CNPJ on the wholesale channel), digits only. */
  customer: { name: string; email: string; phone?: string; document: string }
  /** Free-form note to the shop, up to 500 characters. */
  customerNote?: string
  /** 'shipping' (default) goes via Correios; 'pickup' is store collection. */
  deliveryMethod?: DeliveryMethod
  /** Required when deliveryMethod is 'shipping'. */
  shippingAddress?: ShippingAddressPayload
  /** Required when deliveryMethod is 'shipping'. */
  shipping?: { quoteToken: string; serviceId: string }
  paymentMethod: 'pix' | 'credit_card'
  applyStoreCredit?: boolean
  channel?: 'retail' | 'wholesale'
  /** Competes with the member and site discounts; the largest one wins. */
  couponCode?: string
  cnpj?: string
}

export interface CreateOrderResult {
  order: Order
  pixData?: PixQRData
  /**
   * A card order comes back unpaid: Pagar.me authorises from a token in one
   * synchronous call, so there is nothing to prepare up front. Call
   * `payOrderWithCard` next. Keeping the two apart is what makes a declined
   * card a retry on the same order rather than a new one.
   */
  requiresCard?: boolean
}

export interface PayOrderResult {
  order: Order
  status: 'paid' | 'pending' | 'failed'
  chargeId: string
  installments: number
  cardBrand: string | null
  cardLastFour: string | null
}

/** Create an order + charge. Member 10% or wholesale 25% applied server-side by channel. */
export async function createOrder(payload: CreateOrderPayload): Promise<CreateOrderResult> {
  const result = await api.post<CreateOrderResult>('/orders', payload as unknown as Record<string, unknown>)
  if (result.error || !result.data) {
    throw new Error(result.error || 'Não foi possível criar o pedido.')
  }
  return result.data
}

/**
 * Authorise a card against an order that is waiting for one.
 *
 * `cardToken` is produced in the browser by `createCardToken()`, so no card
 * data passes through here. A decline arrives as a thrown error carrying the
 * bank's reason, already in PT-BR — the order stays payable for another try.
 */
export async function payOrderWithCard(
  orderId: string,
  cardToken: string,
  installments = 1
): Promise<PayOrderResult> {
  const result = await api.post<PayOrderResult>(`/orders/${orderId}/pay-card`, {
    card_token: cardToken,
    installments,
  })
  if (result.error || !result.data) {
    throw new Error(result.error || 'Não foi possível processar o cartão.')
  }
  return result.data
}

/**
 * The buyer left the card step. Closes the order when nothing is live at the
 * provider, so going back and continuing does not leave a second order holding
 * the same stock. Best effort: the reconciliation closes it within the hour if
 * this request never arrives.
 */
export async function abandonCardOrder(orderId: string): Promise<void> {
  await api.post(`/orders/${orderId}/abandon`, {}).catch(() => {})
}

// ─── Etiqueta de envio (Melhor Envio) ────────────────────────────────────────

export interface LabelState {
  melhorEnvioOrderId: string | null
  purchased: boolean
  generated: boolean
  trackingCode: string | null
  /** Correios scan — from here the order is `shipped`, set by the server. */
  postedAt: string | null
  deliveredAt: string | null
  printUrl?: string
}

/**
 * Whether this order is still waiting for a shipping label to be bought.
 *
 * Answered from the row the list already has, because the real answer costs a
 * call to Melhor Envio per order and the point is to flag the queue at a
 * glance. `trackingCode` is the tell: buying a label writes it (label.service
 * records it on purchase or, since Melhor Envio assigns it a few seconds later,
 * on the next sync — at most 15 minutes, or on opening the order), and a code typed
 * in by hand means the label was bought elsewhere — either way there is nothing
 * left to buy here.
 *
 * A fallback quote (`fallback-pac`) has no Melhor Envio service behind it, so
 * it is not a queue item; the order detail explains that case on its own.
 */
/**
 * A card order whose last attempt was refused, as the panel should name it.
 *
 * Such an order stays `pending` so the buyer can retry, and in the list it read
 * exactly like a sale about to land: on 01/10/2026 the shop saw eight
 * "Pendente" rows for one buyer and asked whether payments were broken, when
 * every attempt had been refused by the bank or the antifraud. Null when the
 * order is not in that state.
 */
export function cardRefusal(order: Order): string | null {
  if (order.status !== 'pending' || order.paymentMethod !== 'credit_card' || !order.paymentError) {
    return null
  }
  const attempts = order.paymentAttempts ?? 0
  return attempts > 1 ? `Cartão recusado · ${attempts} tentativas` : 'Cartão recusado'
}

export function needsShippingLabel(order: Order): boolean {
  return (
    order.deliveryMethod !== 'pickup' &&
    (order.status === 'paid' || order.status === 'processing') &&
    !!order.shippingServiceId &&
    /^\d+$/.test(order.shippingServiceId) &&
    !order.trackingCode
  )
}

/**
 * Label in hand, parcel not yet at the Correios.
 *
 * The state the shop asked to see as "etiqueta impressa". Only a label bought
 * here leaves an unshipped order with a code — typing one by hand ships the
 * order at once — and the server moves it to `shipped` on the Correios scan.
 */
export function awaitingPosting(order: Order): boolean {
  return (
    order.deliveryMethod !== 'pickup' &&
    (order.status === 'paid' || order.status === 'processing') &&
    !!order.trackingCode
  )
}

/**
 * Picked for the counter, customer not told yet.
 *
 * Moving a pickup order to "shipped" is what sends "pronto para retirada";
 * until then the customer has no reason to come by.
 */
export function awaitingPickupRelease(order: Order): boolean {
  return order.deliveryMethod === 'pickup' && order.status === 'processing'
}

/** Where the label stands, asked of Melhor Envio. Safe to call on open. */
export async function getLabelState(orderId: string): Promise<LabelState | null> {
  const result = await api.get<LabelState>(`/orders/${orderId}/label`)
  return result.data ?? null
}

/**
 * Buy, generate and print in one action.
 *
 * **Spends the shop's money.** Throws with the server's message — which names
 * the missing Melhor Envio permission when that is the cause, since that is the
 * failure the shop will actually hit first.
 */
export async function buyOrderLabel(orderId: string): Promise<LabelState> {
  const result = await api.post<LabelState>(`/orders/${orderId}/label`, {})
  if (result.error || !result.data) {
    throw new Error(result.error || 'Não foi possível gerar a etiqueta.')
  }
  return result.data
}

/** Re-fetch the PDF URL for a label already paid for. Costs nothing. */
export async function reprintOrderLabel(orderId: string): Promise<string> {
  const result = await api.post<{ printUrl: string }>(`/orders/${orderId}/label/reprint`, {})
  if (result.error || !result.data?.printUrl) {
    throw new Error(result.error || 'Não foi possível recuperar a etiqueta.')
  }
  return result.data.printUrl
}

/** Helper: build the order payload from cart items. */
export function cartToOrderItems(
  items: CartItem[]
): { productId: string; quantity: number; variantId?: string }[] {
  return items.map((i) => ({
    productId: i.productId,
    quantity: i.quantity,
    ...(i.variantId ? { variantId: i.variantId } : {}),
  }))
}

export interface OrderStatusInfo {
  id: string
  status: OrderStatus
  orderNumber: number
}

/** Public: poll an order's status (used on the confirmation page). */
export async function getOrderStatus(id: string): Promise<OrderStatusInfo | null> {
  const result = await api.get<OrderStatusInfo>(`/orders/${id}/status`, { skipAuth: true })
  return result.data ?? null
}

export interface OrderPixInfo {
  orderNumber: number
  total: number
  pix: PixQRData
}

/**
 * The pending PIX of an order, by id — no login.
 *
 * The checkout screen held the EMV only in component state, and tapping
 * "Acompanhar pedido" unmounted it. This is how the order page gets the code
 * back, for a guest too. `null` = nothing left to pay (or already settled).
 */
/**
 * What to promise about confirming this PIX.
 *
 * The order page said "a confirmação é manual" long after Pagar.me started
 * settling PIX by itself, which told the customer to wait for a person — and
 * invited a receipt on WhatsApp for something that already went through. Only a
 * pre-migration code still needs the shop to check the statement.
 */
export function pixConfirmationCopy(pix: Pick<PixQRData, 'provider'>): string {
  return pix.provider === 'pagarme'
    ? 'A confirmação é automática: assim que o PIX cair, o pedido é liberado e você recebe um e-mail. Não precisa mandar comprovante.'
    : 'A confirmação deste código é manual: assim que o pagamento cair e a equipe conferir, seu pedido sai da fila.'
}

export async function getOrderPix(id: string): Promise<OrderPixInfo | null> {
  const result = await api.get<OrderPixInfo>(`/orders/${id}/pix`, { skipAuth: true })
  return result.data ?? null
}

// ─── Admin ─────────────────────────────────────────────────────────────────

export interface OrderListResult {
  orders: Order[]
  total: number
  page: number
  limit: number
  /**
   * Purchases made as a guest with this account's e-mail that are waiting on
   * e-mail verification to be adopted. Only ever set by `/orders/me`.
   */
  unclaimedGuestOrders?: number
}

export async function adminListOrders(
  params: { status?: string; excludeStatus?: string; page?: number; limit?: number } = {}
): Promise<OrderListResult> {
  const qs = new URLSearchParams()
  if (params.status) qs.set('status', params.status)
  if (params.excludeStatus) qs.set('excludeStatus', params.excludeStatus)
  if (params.page) qs.set('page', String(params.page))
  if (params.limit) qs.set('limit', String(params.limit))
  const query = qs.toString()
  const result = await api.get<OrderListResult>(`/orders${query ? `?${query}` : ''}`)
  return result.data ?? { orders: [], total: 0, page: 1, limit: 20 }
}

export async function getOrder(id: string): Promise<Order | null> {
  const result = await api.get<Order>(`/orders/${id}`)
  return result.data ?? null
}

/** Throws with the server's message: a refused change says why (unpaid, has a charge). */
export async function updateOrderStatus(id: string, status: OrderStatus): Promise<Order> {
  const result = await api.patch<Order>(`/orders/${id}/status`, { status })
  return unwrapApi(result, 'Erro ao atualizar status')
}

export async function confirmPixOrder(id: string): Promise<Order | null> {
  const result = await api.post<Order>(`/orders/${id}/confirm-pix`)
  return result.data ?? null
}

export async function refundOrder(id: string): Promise<boolean> {
  const result = await api.post(`/orders/${id}/refund`)
  return !result.error
}

export async function setOrderTracking(
  id: string,
  trackingCode: string,
  trackingUrl?: string
): Promise<Order | null> {
  const result = await api.patch<Order>(`/orders/${id}/tracking`, {
    trackingCode,
    ...(trackingUrl ? { trackingUrl } : {}),
  })
  return result.data ?? null
}

/** Minhas compras (logged-in member). */
export async function listMyOrders(params: {
  tab?: string
  page?: number
  limit?: number
} = {}): Promise<OrderListResult> {
  const qs = new URLSearchParams()
  if (params.tab) qs.set('tab', params.tab)
  if (params.page) qs.set('page', String(params.page))
  if (params.limit) qs.set('limit', String(params.limit))
  const query = qs.toString()
  const result = await api.get<OrderListResult>(`/orders/me${query ? `?${query}` : ''}`)
  return result.data ?? { orders: [], total: 0, page: 1, limit: 20 }
}

export async function getMyOrder(id: string): Promise<Order | null> {
  const result = await api.get<Order>(`/orders/me/${id}`)
  return result.data ?? null
}

/**
 * Cancels the caller's own order. Only unpaid orders qualify; anything already
 * paid needs a refund, which stays with an admin. The server's message is
 * surfaced as-is so the customer reads the real reason.
 */
export async function cancelMyOrder(id: string): Promise<Order> {
  const result = await api.post<Order>(`/orders/me/${id}/cancel`)
  if (result.error || !result.data) {
    throw new Error(result.error || 'Não foi possível cancelar o pedido.')
  }
  return result.data
}
