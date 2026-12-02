import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api-client')>()),
  api: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}))

import { api } from './api-client'
import {
  createOrder,
  cartToOrderItems,
  getOrderStatus,
  adminListOrders,
  getOrder,
  updateOrderStatus,
  confirmPixOrder,
  refundOrder,
  setOrderTracking,
  listMyOrders,
  getMyOrder,
  needsShippingLabel,
  awaitingPickupRelease,
  awaitingPosting,
  pixConfirmationCopy,
} from './orders'

const mockedApi = vi.mocked(api)

describe('orders API client', () => {
  beforeEach(() => vi.clearAllMocks())

  it('cartToOrderItems maps cart', () => {
    expect(
      cartToOrderItems([
        {
          productId: 'p1',
          name: 'X',
          slug: 'x',
          price: 10,
          image: null,
          quantity: 3,
          stock: 10,
        },
      ])
    ).toEqual([{ productId: 'p1', quantity: 3 }])
  })

  it('createOrder with wholesale channel', async () => {
    mockedApi.post.mockResolvedValue({
      data: { order: { id: 'o1', total: 75 }, pixData: { emvCode: 'x' } },
      status: 201,
    })
    const res = await createOrder({
      items: [{ productId: 'p1', quantity: 2 }],
      customer: { name: 'A', email: 'a@b.com' },
      shippingAddress: {
        cep: '22011001',
        street: 'Rua',
        number: '1',
        neighborhood: 'Cop',
        city: 'RJ',
        state: 'RJ',
      },
      shipping: { quoteToken: 'token-long', serviceId: '1' },
      paymentMethod: 'pix',
      channel: 'wholesale',
      cnpj: '11222333000181',
    })
    expect(mockedApi.post).toHaveBeenCalledWith(
      '/orders',
      expect.objectContaining({ channel: 'wholesale' })
    )
    expect(res.order.id).toBe('o1')
  })

  it('createOrder throws on error', async () => {
    mockedApi.post.mockResolvedValue({ error: 'falha', status: 400 })
    await expect(
      createOrder({
        items: [{ productId: 'p1', quantity: 1 }],
        customer: { name: 'A', email: 'a@b.com' },
        shippingAddress: {
          cep: '22011001',
          street: 'R',
          number: '1',
          neighborhood: 'N',
          city: 'C',
          state: 'RJ',
        },
        shipping: { quoteToken: 'tokentoken', serviceId: '1' },
        paymentMethod: 'pix',
      })
    ).rejects.toThrow(/falha|pedido/i)
  })

  it('getOrderStatus', async () => {
    mockedApi.get.mockResolvedValue({
      data: { id: 'o1', status: 'paid', orderNumber: 1 },
      status: 200,
    })
    expect(await getOrderStatus('o1')).toMatchObject({ status: 'paid' })
  })

  it('adminListOrders and getOrder', async () => {
    mockedApi.get
      .mockResolvedValueOnce({
        data: { orders: [], total: 0, page: 1, limit: 20 },
        status: 200,
      })
      .mockResolvedValueOnce({ data: { id: 'o1' }, status: 200 })
    expect(await adminListOrders({ status: 'paid' })).toMatchObject({ total: 0 })
    expect(mockedApi.get).toHaveBeenCalledWith('/orders?status=paid')
    expect(await getOrder('o1')).toMatchObject({ id: 'o1' })
  })

  it('adminListOrders asks the server to leave a status out', async () => {
    mockedApi.get.mockResolvedValueOnce({
      data: { orders: [], total: 4, page: 1, limit: 25 },
      status: 200,
    })
    expect(await adminListOrders({ excludeStatus: 'cancelled', page: 1, limit: 25 })).toMatchObject({ total: 4 })
    expect(mockedApi.get).toHaveBeenCalledWith('/orders?excludeStatus=cancelled&page=1&limit=25')
  })

  it("a refused status change throws the server's reason", async () => {
    mockedApi.patch.mockResolvedValueOnce({
      error: 'Este pedido ainda não foi pago.',
      status: 409,
      code: 'ORDER_NOT_PAID',
    })
    await expect(updateOrderStatus('o1', 'delivered')).rejects.toThrow('Este pedido ainda não foi pago.')
  })

  it('update status, confirm pix, refund, tracking', async () => {
    mockedApi.patch
      .mockResolvedValueOnce({ data: { id: 'o1', status: 'shipped' }, status: 200 })
      .mockResolvedValueOnce({ data: { id: 'o1', trackingCode: 'BR1' }, status: 200 })
    mockedApi.post
      .mockResolvedValueOnce({ data: { id: 'o1', status: 'paid' }, status: 200 })
      .mockResolvedValueOnce({ status: 200 })
    expect(await updateOrderStatus('o1', 'shipped')).toMatchObject({ status: 'shipped' })
    expect(await confirmPixOrder('o1')).toMatchObject({ status: 'paid' })
    expect(await refundOrder('o1')).toBe(true)
    expect(await setOrderTracking('o1', 'BR1', 'https://x')).toMatchObject({
      trackingCode: 'BR1',
    })
  })

  it('listMyOrders and getMyOrder', async () => {
    mockedApi.get
      .mockResolvedValueOnce({
        data: { orders: [], total: 0, page: 1, limit: 20 },
        status: 200,
      })
      .mockResolvedValueOnce({ data: { id: 'o1' }, status: 200 })
    expect(await listMyOrders({ tab: 'to_pay' })).toMatchObject({ total: 0 })
    expect(await getMyOrder('o1')).toMatchObject({ id: 'o1' })
  })
})

/**
 * The queue marker on the orders list.
 *
 * It exists because the only way to know an order still needed a label was to
 * open every order in turn — which is how "não acho onde clicar" started. It is
 * answered from the list row, so it must not claim a label is pending for an
 * order that has no label to buy.
 */
describe('needsShippingLabel', () => {
  const base = {
    id: 'o1',
    deliveryMethod: 'shipping' as const,
    status: 'paid' as const,
    shippingServiceId: '2',
    trackingCode: null,
  }
  const order = (over: Record<string, unknown> = {}) =>
    ({ ...base, ...over }) as Parameters<typeof needsShippingLabel>[0]

  it('flags a paid postal order with no tracking yet', () => {
    expect(needsShippingLabel(order())).toBe(true)
  })

  it('still flags one already in separation', () => {
    expect(needsShippingLabel(order({ status: 'processing' }))).toBe(true)
  })

  it('leaves a pickup order alone — there is nothing to post', () => {
    expect(needsShippingLabel(order({ deliveryMethod: 'pickup' }))).toBe(false)
  })

  it('leaves an unpaid order alone', () => {
    expect(needsShippingLabel(order({ status: 'pending' }))).toBe(false)
  })

  // Buying the label writes the tracking code, and one typed in by hand means
  // the label was bought elsewhere. Either way the queue is clear.
  it('clears once there is a tracking code', () => {
    expect(needsShippingLabel(order({ trackingCode: 'AA123456789BR' }))).toBe(false)
  })

  // A fallback quote has no Melhor Envio service to buy against; the order
  // detail explains that case instead.
  it('does not flag a fallback quote', () => {
    expect(needsShippingLabel(order({ shippingServiceId: 'fallback-pac' }))).toBe(false)
  })
})

describe('awaitingPosting', () => {
  const order = (over: Record<string, unknown> = {}) =>
    ({
      id: 'o1',
      deliveryMethod: 'shipping',
      status: 'processing',
      trackingCode: 'AP507306235BR',
      ...over,
    }) as Parameters<typeof awaitingPosting>[0]

  it('flags a label bought and not yet posted', () => {
    expect(awaitingPosting(order())).toBe(true)
  })

  it('stops once the Correios scan moves it to shipped', () => {
    expect(awaitingPosting(order({ status: 'shipped' }))).toBe(false)
  })

  it('is not a label queue item without a code', () => {
    expect(awaitingPosting(order({ trackingCode: null }))).toBe(false)
  })

  it('never flags a pickup order', () => {
    expect(awaitingPosting(order({ deliveryMethod: 'pickup' }))).toBe(false)
  })
})

describe('awaitingPickupRelease', () => {
  const order = (over: Record<string, unknown> = {}) =>
    ({ id: 'o1', deliveryMethod: 'pickup', status: 'processing', ...over }) as Parameters<
      typeof awaitingPickupRelease
    >[0]

  it('flags a pickup order picked and not yet released to the customer', () => {
    expect(awaitingPickupRelease(order())).toBe(true)
  })

  it('stops once it is marked shipped, which sends "pronto para retirada"', () => {
    expect(awaitingPickupRelease(order({ status: 'shipped' }))).toBe(false)
  })

  it('never flags an order that goes by post', () => {
    expect(awaitingPickupRelease(order({ deliveryMethod: 'shipping' }))).toBe(false)
  })
})

describe('pixConfirmationCopy', () => {
  it('says a Pagar.me PIX confirms by itself', () => {
    expect(pixConfirmationCopy({ provider: 'pagarme' })).toMatch(/automática/)
  })

  // A code with no provider tag is the static BR Code — nobody watches it.
  it.each([['local' as const], [undefined]])('keeps the manual note for provider %s', (provider) => {
    expect(pixConfirmationCopy({ provider })).toMatch(/manual/)
  })
})
