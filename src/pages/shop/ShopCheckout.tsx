import { useState, useEffect, useCallback } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  CreditCard,
  QrCode,
  Copy,
  Check,
  ArrowLeft,
  ShoppingBag,
  Sparkles,
  Loader2,
  Clock,
  Truck,
  MapPin,
  Store,
} from 'lucide-react'
import { toast } from 'sonner'
import { EmailSuggestion } from '../../components/EmailSuggestion'
import { QRCodeSVG } from 'qrcode.react'
import type { CreateOrderResult } from '../../lib/orders'
import {
  abandonCardOrder,
  createOrder,
  cartToOrderItems,
  payOrderWithCard,
} from '../../lib/orders'
import {
  lookupCep,
  quoteShipping,
  maskCep,
  STORE_PICKUP,
  type ShippingOption,
  type ShippingQuoteResult,
} from '../../lib/shipping'
import { formatCurrency, cn } from '../../lib/utils'
import { useCart } from '../../contexts/CartContext'
import { ShopHeader } from '../../components/store/ShopHeader'
import { MemberDiscountBadge } from '../../components/store/MemberDiscountBadge'
import { ClubCheckoutPitch } from '../../components/store/ClubPitch'
import { useShopMember } from '../../components/store/useShopMember'
import { useShopChannel } from '../../components/store/useShopChannel'
import { useWholesaleAccount } from '../../components/store/useWholesaleAccount'
import { useWholesaleSalesOpen } from '../../components/store/useWholesaleSalesOpen'
import { usePixExitGuard } from '../../hooks/usePixExitGuard'
import { PaymentTrustBadges } from '../../components/store/PaymentTrustBadges'
import { SeoHead } from '../../components/store/SeoHead'
import { getStoreCredit } from '../../lib/reviews'
import { useAuth } from '../../contexts/AuthContext'
import { fetchProfile } from '../../lib/profile'
import { PagarmeCardForm } from '../../components/PagarmeCardForm'
import { isValidCPFFormat } from '../../lib/cpf-validation'
import { isValidBrazilianPhone } from '../../lib/sanitize'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Label } from '../../components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import {
  resolveShopDiscount,
  describeDiscountReason,
  type AppliedCouponLike,
} from '../../lib/shop-discount'
import { useShopPromo } from '../../hooks/useShopPromo'
import { CouponField } from '../../components/store/CouponField'

type PaymentChoice = 'credit_card' | 'pix'
type DeliveryChoice = 'shipping' | 'pickup'

export default function ShopCheckout() {
  const navigate = useNavigate()
  const { items, subtotal } = useCart()
  const channel = useShopChannel()
  const isWholesale = channel === 'wholesale'
  const { member, isMember } = useShopMember()
  const { account: wholesaleAccount, isApproved: isWholesaleApproved } = useWholesaleAccount()
  const { salesOpen: wholesaleSalesOpen } = useWholesaleSalesOpen(isWholesale)
  // Channel closed: the API would reject the order (WHOLESALE_CLOSED) — block before the form.
  const wholesaleClosed = isWholesale && !wholesaleSalesOpen
  const { user } = useAuth()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  // The acquirer refuses an order without a buyer document, so this is now a
  // required field on both payment methods — not just an anti-fraud nicety.
  const [customerDocument, setCustomerDocument] = useState('')
  const [customerNote, setCustomerNote] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentChoice>('pix')
  const [storeCreditBalance, setStoreCreditBalance] = useState(0)
  const [applyStoreCredit, setApplyStoreCredit] = useState(true)
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponLike | null>(null)

  // Pickup skips address and freight entirely.
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryChoice>('shipping')
  const isPickup = deliveryMethod === 'pickup'

  // Address
  const [cep, setCep] = useState('')
  const [street, setStreet] = useState('')
  const [number, setNumber] = useState('')
  const [complement, setComplement] = useState('')
  const [neighborhood, setNeighborhood] = useState('')
  const [city, setCity] = useState('')
  const [state, setState] = useState('')
  const [cepLoading, setCepLoading] = useState(false)

  // Shipping
  const [quote, setQuote] = useState<ShippingQuoteResult | null>(null)
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<CreateOrderResult | null>(null)

  usePixExitGuard(Boolean(result?.pixData) && result?.order?.status === 'pending')
  const [copied, setCopied] = useState(false)

  // A logged-in shop customer (not a member) typed name and e-mail again at
  // every purchase; the account already has them.
  useEffect(() => {
    if (!user || member) return
    let active = true
    setEmail((prev) => prev || user.email)
    fetchProfile()
      .then((profile) => {
        if (!active) return
        setName((prev) => prev || profile.fullName || '')
        setEmail((prev) => prev || profile.email)
        setPhone((prev) => prev || profile.phone || '')
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [user, member])

  useEffect(() => {
    if (member) {
      setName((prev) => prev || member.fullName)
      setEmail((prev) => prev || member.email)
      setPhone((prev) => prev || member.phone || '')
      setCustomerDocument((prev) => prev || member.cpf || '')
    }
  }, [member])

  useEffect(() => {
    let active = true
    if (!user) {
      queueMicrotask(() => {
        if (active) setStoreCreditBalance(0)
      })
      return () => {
        active = false
      }
    }
    getStoreCredit()
      .then((c) => {
        if (active) setStoreCreditBalance(c.balance)
      })
      .catch(() => {
        if (active) setStoreCreditBalance(0)
      })
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    if (items.length === 0 && !result) {
      navigate(isWholesale ? '/atacado/carrinho' : '/carrinho', { replace: true })
    }
  }, [items.length, result, navigate, isWholesale])

  const selectedOption: ShippingOption | null = isPickup
    ? null
    : (quote?.options.find((o) => o.id === selectedServiceId) ?? null)

  // Same shared rule as the cart and the drawer, mirroring the server: exactly
  // one discount applies, and it is the largest on offer.
  const { promo } = useShopPromo()
  const discount = resolveShopDiscount({
    subtotal,
    isWholesale,
    isWholesaleApproved,
    isMember,
    promo,
    coupon: appliedCoupon,
  })
  const goodsAfterDiscount = discount.total

  const estimatedCredit = (() => {
    if (!applyStoreCredit || storeCreditBalance <= 0) return 0
    return Math.min(storeCreditBalance, goodsAfterDiscount)
  })()

  const estimatedTotal = (() => {
    const ship = selectedOption?.price ?? 0
    return Math.max(0, goodsAfterDiscount - estimatedCredit + ship)
  })()

  const handleCepBlur = useCallback(async () => {
    const digits = cep.replace(/\D/g, '')
    if (digits.length !== 8) return
    setCepLoading(true)
    try {
      const data = await lookupCep(digits)
      setStreet(data.street || '')
      setNeighborhood(data.neighborhood || '')
      setCity(data.city)
      setState(data.state)
      setCep(maskCep(data.cep))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'CEP não encontrado')
    } finally {
      setCepLoading(false)
    }
  }, [cep])

  const handleQuote = useCallback(async () => {
    const digits = cep.replace(/\D/g, '')
    if (digits.length !== 8) {
      toast.error('Informe um CEP válido para calcular o frete.')
      return
    }
    if (items.length === 0) return
    setQuoteLoading(true)
    setSelectedServiceId(null)
    try {
      const q = await quoteShipping(digits, cartToOrderItems(items))
      setQuote(q)
      if (q.options[0]) setSelectedServiceId(q.options[0].id)
      if (q.source === 'fallback') {
        toast.message('Frete estimado (tabela)', {
          description: 'Conecte o Melhor Envio em produção para cotação em tempo real.',
        })
      }
    } catch (err) {
      setQuote(null)
      toast.error(err instanceof Error ? err.message : 'Erro ao calcular frete')
    } finally {
      setQuoteLoading(false)
    }
  }, [cep, items])

  // Auto-quote when CEP is complete and city is filled
  useEffect(() => {
    if (isPickup) return
    const digits = cep.replace(/\D/g, '')
    if (digits.length === 8 && city && items.length > 0 && !result) {
      void handleQuote()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-quote when CEP/city/items change
  }, [city, cep, items.length, isPickup])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await placeOrder(paymentMethod)
  }

  async function placeOrder(method: PaymentChoice) {
    if (submitting) return

    if (!name.trim() || !email.trim()) {
      toast.error('Preencha seu nome e email.')
      return
    }

    // A line at R$ 0,00 cannot be charged, and `createOrder` says so only after
    // writing and cancelling the order. The shelf blocks these now, but a cart
    // saved in the browser before that still carries one — name the item here
    // instead of failing on the last click with nothing to act on.
    const unpriced = items.find((i) => !(i.price > 0))
    if (unpriced) {
      toast.error(
        `"${unpriced.name}" está sem preço e não pode ser comprado agora. ` +
          'Remova o item do carrinho e fale com a loja.'
      )
      return
    }
    const digits = cep.replace(/\D/g, '')
    if (!isPickup) {
      if (
        digits.length !== 8 ||
        !street.trim() ||
        !number.trim() ||
        !neighborhood.trim() ||
        !city.trim() ||
        !state.trim()
      ) {
        toast.error('Preencha o endereço completo de entrega.')
        return
      }
      if (!quote || !selectedServiceId) {
        toast.error('Calcule e selecione o frete pelos Correios.')
        return
      }
    }

    // The PSP refuses the charge without a usable phone, after the order exists.
    if (!isValidBrazilianPhone(phone)) {
      toast.error('Informe o telefone com DDD, ex.: (21) 99999-9999.')
      document.getElementById('phone')?.focus()
      return
    }

    // Retail always pays under a CPF. Checking here turns a 400 from the API
    // into a corrected field, before the cart is committed.
    if (!isWholesale && !isValidCPFFormat(customerDocument)) {
      toast.error('Informe um CPF válido — a operadora exige o documento do comprador.')
      return
    }

    if (isWholesale) {
      if (wholesaleClosed) {
        toast.error('Ainda não estamos vendendo no atacado. Cadastre o CNPJ e avisamos ao abrir.')
        return
      }
      if (!user || !isWholesaleApproved || !wholesaleAccount) {
        toast.error('Faça login no atacado com CNPJ aprovado para finalizar a compra.')
        navigate('/atacado/entrar')
        return
      }
    }

    setSubmitting(true)
    try {
      const res = await createOrder({
        items: cartToOrderItems(items),
        customer: {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          // Wholesale buys under the account's CNPJ; retail under the buyer's CPF.
          document: isWholesale ? wholesaleAccount!.cnpj : customerDocument.replace(/\D/g, ''),
        },
        customerNote: customerNote.trim() || undefined,
        deliveryMethod,
        // Pickup sends neither address nor quote: the server stamps the store
        // counter and zeroes freight itself.
        ...(isPickup
          ? {}
          : {
              shippingAddress: {
                cep: digits,
                street: street.trim(),
                number: number.trim(),
                complement: complement.trim() || undefined,
                neighborhood: neighborhood.trim(),
                city: city.trim(),
                state: state.trim().toUpperCase().slice(0, 2),
                recipientName: name.trim(),
              },
              shipping: {
                quoteToken: quote!.quoteToken,
                serviceId: selectedServiceId!,
              },
            }),
        paymentMethod: method,
        applyStoreCredit: Boolean(user && applyStoreCredit && storeCreditBalance > 0),
        channel: isWholesale ? 'wholesale' : 'retail',
        couponCode: appliedCoupon?.code,
        cnpj: isWholesale ? wholesaleAccount!.cnpj : undefined,
      })
      setResult(res)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível criar o pedido.'
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  async function copyEmv() {
    const code = result?.pixData?.emvCode
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast.success('Código PIX copiado!')
      setTimeout(() => setCopied(false), 2500)
    } catch {
      toast.error('Não foi possível copiar. Copie manualmente.')
    }
  }

  const order = result?.order

  return (
    <div className="min-h-screen bg-background">
      <SeoHead
        title="Finalizar compra"
        description="Checkout seguro GeekPop & Toys — frete Correios, PIX e cartão."
        path="/checkout"
        noIndex
      />
      <ShopHeader isMember={isMember && !isWholesale} isWholesale={isWholesale} />

      <div className="mx-auto max-w-4xl px-4 py-6">
        {!result && (
          <Button
            variant="ghost"
            size="sm"
            asChild
            className="mb-4 -ml-2 text-muted-foreground"
          >
            <Link to={isWholesale ? '/atacado/carrinho' : '/carrinho'}>
              <ArrowLeft className="h-4 w-4" />
              Voltar ao carrinho
            </Link>
          </Button>
        )}

        <h1 className="mb-6 text-2xl font-heading font-bold">
          {isWholesale ? 'Finalizar compra atacado' : 'Finalizar compra'}
        </h1>

        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-6">
            {!result ? (
              <form onSubmit={handleSubmit} className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Seus dados</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="name">Nome completo</Label>
                      <Input
                        id="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Seu nome"
                        required
                        disabled={submitting}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email">Email</Label>
                      <Input
                        id="email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="seu@email.com"
                        required
                        disabled={submitting}
                      />
                      <EmailSuggestion email={email} onAccept={setEmail} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="phone">Telefone / WhatsApp</Label>
                      <Input
                        id="phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="(21) 99999-9999"
                        autoComplete="tel"
                        required
                        disabled={submitting}
                      />
                    </div>
                    {/* Wholesale already identifies itself by the account's CNPJ,
                        so the field only appears on the retail channel. */}
                    {!isWholesale && (
                      <div className="space-y-2">
                        <Label htmlFor="document">CPF</Label>
                        <Input
                          id="document"
                          inputMode="numeric"
                          value={customerDocument}
                          onChange={(e) => setCustomerDocument(e.target.value)}
                          placeholder="000.000.000-00"
                          required
                          disabled={submitting}
                        />
                        <p className="text-xs text-muted-foreground">
                          Exigido pela operadora para emitir a cobrança, no PIX e no cartão.
                        </p>
                      </div>
                    )}
                    {/* Collectible orders almost always come with a note
                        ("if you have more of the same singer, send them"). Without
                        a field, it arrived on another channel and off the order. */}
                    <div className="space-y-2">
                      <Label htmlFor="customer-note">Mensagem para a loja (opcional)</Label>
                      <textarea
                        id="customer-note"
                        value={customerNote}
                        onChange={(e) => setCustomerNote(e.target.value.slice(0, 500))}
                        placeholder="Ex.: se tiver mais photocards do mesmo cantor, pode mandar junto"
                        rows={3}
                        maxLength={500}
                        disabled={submitting}
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      />
                      <p className="text-right text-xs text-muted-foreground">
                        {customerNote.length}/500
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Como você quer receber</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <DeliveryOption
                      selected={!isPickup}
                      onSelect={() => setDeliveryMethod('shipping')}
                      icon={<Truck className="h-5 w-5" />}
                      title="Entrega pelos Correios"
                      description="PAC ou SEDEX para todo o Brasil, com rastreio."
                      disabled={submitting}
                    />
                    <DeliveryOption
                      selected={isPickup}
                      onSelect={() => setDeliveryMethod('pickup')}
                      icon={<Store className="h-5 w-5" />}
                      title="Retirar na loja"
                      description={`Sem frete. ${STORE_PICKUP.address}`}
                      badge="Frete grátis"
                      disabled={submitting}
                    />
                  </CardContent>
                </Card>

                {isPickup && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-lg">
                        <Store className="h-5 w-5 text-primary" />
                        Retirada na loja
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <div>
                        <p className="font-medium">{STORE_PICKUP.name}</p>
                        <p className="text-muted-foreground">{STORE_PICKUP.address}</p>
                        <p className="text-muted-foreground">CEP {STORE_PICKUP.cep}</p>
                      </div>
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Horário:</strong> {STORE_PICKUP.hours}
                      </p>
                      {/* Orders are packed only after payment — without this
                          warning people come the same day and leave empty-handed. */}
                      <p className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-muted-foreground">
                        Avisamos por e-mail quando o pedido estiver separado. Leve um documento com
                        foto e o número do pedido para retirar.
                      </p>
                      <a
                        href={STORE_PICKUP.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"
                      >
                        <MapPin className="h-4 w-4" />
                        Ver no mapa
                      </a>
                    </CardContent>
                  </Card>
                )}

                {/* Address and freight exist only on the delivery path. Unmount
                    them on pickup — CSS-hidden `required` fields would still
                    block form submit. */}
                {!isPickup && (
                  <>
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-lg">
                        <MapPin className="h-5 w-5 text-primary" />
                        Endereço de entrega
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                        <div className="space-y-2">
                          <Label htmlFor="cep">CEP</Label>
                          <Input
                            id="cep"
                            value={cep}
                            onChange={(e) => setCep(maskCep(e.target.value))}
                            onBlur={() => void handleCepBlur()}
                            placeholder="00000-000"
                            inputMode="numeric"
                            required
                            disabled={submitting || cepLoading}
                          />
                        </div>
                        <div className="flex items-end">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void handleCepBlur().then(() => handleQuote())}
                            disabled={cepLoading || quoteLoading || submitting}
                          >
                            {(cepLoading || quoteLoading) && (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            )}
                            Buscar CEP e frete
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="street">Rua / Avenida</Label>
                        <Input
                          id="street"
                          value={street}
                          onChange={(e) => setStreet(e.target.value)}
                          required
                          disabled={submitting}
                        />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div className="space-y-2">
                          <Label htmlFor="number">Número</Label>
                          <Input
                            id="number"
                            value={number}
                            onChange={(e) => setNumber(e.target.value)}
                            required
                            disabled={submitting}
                          />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                          <Label htmlFor="complement">Complemento</Label>
                          <Input
                            id="complement"
                            value={complement}
                            onChange={(e) => setComplement(e.target.value)}
                            placeholder="Apto, bloco…"
                            disabled={submitting}
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="neighborhood">Bairro</Label>
                        <Input
                          id="neighborhood"
                          value={neighborhood}
                          onChange={(e) => setNeighborhood(e.target.value)}
                          required
                          disabled={submitting}
                        />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div className="space-y-2 sm:col-span-2">
                          <Label htmlFor="city">Cidade</Label>
                          <Input
                            id="city"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            required
                            disabled={submitting}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="state">UF</Label>
                          <Input
                            id="state"
                            value={state}
                            onChange={(e) => setState(e.target.value.toUpperCase().slice(0, 2))}
                            maxLength={2}
                            required
                            disabled={submitting}
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-lg">
                        <Truck className="h-5 w-5 text-primary" />
                        Frete (Correios)
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {quoteLoading && (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Calculando frete…
                        </div>
                      )}
                      {!quoteLoading && quote && quote.options.length > 0 && (
                        <div className="space-y-2">
                          {quote.options.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSelectedServiceId(opt.id)}
                              disabled={submitting}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors',
                                selectedServiceId === opt.id
                                  ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                  : 'border-border hover:border-primary/40'
                              )}
                            >
                              <div>
                                <p className="font-medium">
                                  {opt.company} — {opt.name}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  Prazo estimado: {opt.days === 1 ? '1 dia útil' : `${opt.days} dias úteis`}
                                </p>
                              </div>
                              <span className="shrink-0 font-semibold tabular-nums">
                                {formatCurrency(opt.price)}
                              </span>
                            </button>
                          ))}
                          <p className="text-xs text-muted-foreground">
                            Envio pelos Correios a partir da loja em Copacabana, RJ.
                          </p>
                        </div>
                      )}
                      {!quoteLoading && !quote && (
                        <p className="text-sm text-muted-foreground">
                          Informe o CEP para ver as opções PAC e SEDEX.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                  </>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Forma de pagamento</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <PaymentOption
                      selected={paymentMethod === 'pix'}
                      onSelect={() => setPaymentMethod('pix')}
                      icon={<QrCode className="h-5 w-5" />}
                      title="PIX"
                      description="QR Code e copia-e-cola. Confirmação automática em segundos."
                      disabled={submitting}
                    />
                    <PaymentOption
                      selected={paymentMethod === 'credit_card'}
                      onSelect={() => setPaymentMethod('credit_card')}
                      icon={<CreditCard className="h-5 w-5" />}
                      title="Cartão de crédito"
                      description="Processado pela Pagar.me. Parcelamento sem juros."
                      disabled={submitting}
                    />
                    <PaymentTrustBadges className="pt-2" />
                  </CardContent>
                </Card>

                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={submitting || wholesaleClosed || (!isPickup && !selectedServiceId)}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      Processando...
                    </>
                  ) : (
                    `Continuar · ${formatCurrency(estimatedTotal)}`
                  )}
                </Button>

                <p className="text-center text-xs text-muted-foreground">
                  Ao finalizar você concorda com os{' '}
                  <Link to="/termos" className="underline hover:text-foreground">
                    Termos de Uso
                  </Link>{' '}
                  e a{' '}
                  <Link to="/privacidade" className="underline hover:text-foreground">
                    Política de Privacidade
                  </Link>
                  . Você tem 7 dias após o recebimento para desistir da compra.
                </p>
              </form>
            ) : paymentMethod === 'credit_card' && result.requiresCard && order ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Pagamento com cartão</CardTitle>
                </CardHeader>
                <CardContent>
                  {/*
                    The order already exists and is holding its stock; this step
                    only authorises the card. That separation is what makes a
                    declined card a retry on pedido #{order.orderNumber} instead
                    of a new order and a second reservation.
                  */}
                  <PagarmeCardForm
                    amount={order.total}
                    // Wholesale never filled the CPF field — it buys under the
                    // account's CNPJ, which is the document on the order too.
                    defaultDocument={isWholesale ? (wholesaleAccount?.cnpj ?? '') : customerDocument}
                    defaultHolderName={name}
                    submitLabel={`Pagar ${formatCurrency(order.total)}`}
                    logContext={{ flow: 'shop', orderNumber: order.orderNumber }}
                    onToken={async (cardToken, installments) => {
                      await payOrderWithCard(order.id, cardToken, installments)
                      // `fromCheckout` is what tells the confirmation page it
                      // may empty the cart. Reaching the same URL later — from
                      // the confirmation e-mail, say — must not touch a new cart.
                      navigate(`/pedido/${order.id}`, { state: { fromCheckout: true } })
                    }}
                    // Going back must not leave this order behind: the next
                    // "Continuar" creates a new one, and the old one would hold
                    // the same stock while reading "Pendente" in the panel.
                    onCancel={() => {
                      void abandonCardOrder(order.id)
                      setResult(null)
                    }}
                    onSwitchToPix={async () => {
                      await abandonCardOrder(order.id)
                      setPaymentMethod('pix')
                      setResult(null)
                      await placeOrder('pix')
                    }}
                  />
                </CardContent>
              </Card>
            ) : result.pixData ? (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <QrCode className="h-5 w-5" />
                    Pague com PIX
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex justify-center">
                    <div className="rounded-xl bg-white p-4">
                      <QRCodeSVG value={result.pixData.emvCode} size={200} level="M" />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="emv">PIX Copia e Cola</Label>
                    <div className="flex gap-2">
                      <Input
                        id="emv"
                        readOnly
                        value={result.pixData.emvCode}
                        className="font-mono text-xs"
                        onFocus={(e) => e.currentTarget.select()}
                      />
                      <Button type="button" variant="outline" size="icon" onClick={copyEmv}>
                        {copied ? (
                          <Check className="h-4 w-4 text-green-700 dark:text-green-500" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-yellow-700 dark:text-yellow-400">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      A confirmação é automática: assim que o PIX cair, o pedido muda para pago
                      sozinho — normalmente em segundos. Não é preciso enviar comprovante.
                    </span>
                  </div>

                  <Button asChild size="lg" className="w-full">
                    <Link to={`/pedido/${order?.id}`} state={{ fromCheckout: true }}>
                      Acompanhar pedido
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-10 text-center text-muted-foreground">
                  Pedido criado. Redirecionando...
                </CardContent>
              </Card>
            )}
          </div>

          <div className="lg:sticky lg:top-20 lg:self-start">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShoppingBag className="h-4 w-4" />
                  Resumo do pedido
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-2 text-sm">
                  {items.map((item) => (
                    <li key={item.productId} className="flex justify-between gap-2">
                      <span className="line-clamp-1 text-muted-foreground">
                        {item.quantity}× {item.name}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {formatCurrency(item.price * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="h-px bg-border" />

                {order ? (
                  <div className="space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Subtotal</span>
                      <span className="tabular-nums">{formatCurrency(order.subtotal)}</span>
                    </div>
                    {order.discount > 0 && (
                      <div className="flex items-start justify-between gap-3 text-green-700 dark:text-green-600">
                        <span className="min-w-0">
                          {describeDiscountReason(
                            order.discountReason,
                            order.storeCreditApplied ?? 0
                          )}
                        </span>
                        <span className="shrink-0 whitespace-nowrap tabular-nums">
                          -{formatCurrency(order.discount)}
                        </span>
                      </div>
                    )}
                    {(order.storeCreditApplied ?? 0) > 0 && (
                      <p className="text-xs text-green-700 dark:text-green-600">
                        Inclui {formatCurrency(order.storeCreditApplied!)} de crédito de loja
                      </p>
                    )}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {order.deliveryMethod === 'pickup'
                          ? 'Retirada na loja'
                          : `Frete${order.shippingService ? ` (${order.shippingService})` : ''}`}
                      </span>
                      <span className="tabular-nums">
                        {order.deliveryMethod === 'pickup' && order.shippingCost === 0
                          ? 'Grátis'
                          : formatCurrency(order.shippingCost)}
                      </span>
                    </div>
                    <div className="h-px bg-border" />
                    <div className="flex justify-between text-base font-semibold">
                      <span>Total</span>
                      <span className="tabular-nums">{formatCurrency(order.total)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Subtotal</span>
                      <span className="tabular-nums">{formatCurrency(subtotal)}</span>
                    </div>
                    {discount.amount > 0 && (
                      <div className="flex items-start justify-between gap-3 text-green-700 dark:text-green-600">
                        {discount.reason === 'member_10' ? (
                          <MemberDiscountBadge />
                        ) : (
                          <span className="min-w-0 text-sm font-medium">{discount.label}</span>
                        )}
                        <span className="shrink-0 whitespace-nowrap tabular-nums">
                          -{formatCurrency(discount.amount)}
                        </span>
                      </div>
                    )}
                    {!isWholesale && <CouponField
                      subtotal={subtotal}
                      email={email}
                      applied={appliedCoupon}
                      onApply={setAppliedCoupon}
                      beaten={
                        appliedCoupon != null &&
                        appliedCoupon.stacks !== true &&
                        discount.reason !== 'coupon' &&
                        discount.reason !== 'stacked' &&
                        discount.label != null
                          ? discount.label
                          : null
                      }
                    />}
                    {user && storeCreditBalance > 0 && (
                      <label className="flex items-center justify-between gap-2 text-green-700 dark:text-green-600 cursor-pointer">
                        <span className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={applyStoreCredit}
                            onChange={(e) => setApplyStoreCredit(e.target.checked)}
                            className="rounded border-input"
                          />
                          Usar crédito ({formatCurrency(storeCreditBalance)})
                        </span>
                        {applyStoreCredit && estimatedCredit > 0 && (
                          <span className="tabular-nums text-sm">
                            -{formatCurrency(estimatedCredit)}
                          </span>
                        )}
                      </label>
                    )}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">
                        {isPickup ? 'Retirada na loja' : 'Frete'}
                      </span>
                      <span className="tabular-nums">
                        {isPickup
                          ? 'Grátis'
                          : selectedOption
                            ? formatCurrency(selectedOption.price)
                            : 'Calcular'}
                      </span>
                    </div>
                    <div className="h-px bg-border" />
                    <div className="flex justify-between text-base font-semibold">
                      <span>Total estimado</span>
                      <span className="tabular-nums">{formatCurrency(estimatedTotal)}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      O valor final é confirmado ao criar o pedido (frete revalidado no servidor).
                    </p>
                  </div>
                )}

                {!order && wholesaleClosed && (
                  <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                    <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Ainda não estamos vendendo no atacado.{' '}
                      <Link to="/atacado/cadastro" className="font-medium text-primary underline">
                        Cadastre o CNPJ
                      </Link>{' '}
                      e entramos em contato quando abrir.
                    </span>
                  </div>
                )}
                {!order && isWholesale && !wholesaleClosed && !isWholesaleApproved && (
                  <Link
                    to="/atacado/entrar"
                    className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs transition-colors hover:bg-primary/10"
                  >
                    <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Atacado exige login com CNPJ aprovado (−25%).{' '}
                      <strong className="text-primary">Entrar</strong>
                    </span>
                  </Link>
                )}
                {!order && !isWholesale && !isMember && <ClubCheckoutPitch subtotal={subtotal} />}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}

function DeliveryOption({
  selected,
  onSelect,
  icon,
  title,
  description,
  badge,
  disabled,
}: {
  selected: boolean
  onSelect: () => void
  icon: React.ReactNode
  title: string
  description: string
  badge?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors',
        selected
          ? 'border-primary bg-primary/5 ring-1 ring-primary'
          : 'border-border hover:border-primary/40',
        disabled && 'opacity-60'
      )}
    >
      <span className="mt-0.5 text-primary">{icon}</span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 font-medium">
          {title}
          {badge && (
            <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent-foreground">
              {badge}
            </span>
          )}
        </span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
    </button>
  )
}

function PaymentOption({
  selected,
  onSelect,
  icon,
  title,
  description,
  disabled,
}: {
  selected: boolean
  onSelect: () => void
  icon: React.ReactNode
  title: string
  description: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors',
        selected
          ? 'border-primary bg-primary/5 ring-1 ring-primary'
          : 'border-border hover:border-primary/40',
        disabled && 'opacity-60'
      )}
    >
      <span className="mt-0.5 text-primary">{icon}</span>
      <span>
        <span className="block font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
    </button>
  )
}
