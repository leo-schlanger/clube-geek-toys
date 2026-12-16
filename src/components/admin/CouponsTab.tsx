import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Loading } from '../ui/loading'
import { toast } from 'sonner'
import { Plus, TicketPercent, Power, Trash2 } from 'lucide-react'
import {
  listCoupons,
  createCoupon,
  updateCoupon,
  deactivateCoupon,
  MAX_COUPON_CODE_LENGTH,
  type Coupon,
} from '../../lib/promo'
import { errorMessage } from '../../lib/api-client'
import { reportAdminError } from '../../lib/admin-errors'
import { formatCurrency } from '../../lib/utils'
import { parseMoneyInput } from '../../lib/money-input'
import { useConfirm } from '../../hooks/useConfirm'
import { useIsMobile } from '../../hooks/useIsMobile'

/**
 * Coupon codes.
 *
 * Deliberately a small screen: a coupon is a code, a percentage and a few
 * limits. Everything else the shop needs to say about pricing lives in the
 * online promotion, which is edited in Configurações — one number and one
 * sentence, no table needed.
 */

/** `2026-08-27T00:00:00.000Z` → `27/08/2026`, and nothing at all for null. */
function shortDate(value: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR')
}

function statusOf(c: Coupon): { label: string; variant: 'success' | 'outline' | 'destructive' } {
  if (!c.active) return { label: 'Inativo', variant: 'outline' }
  const now = Date.now()
  if (c.startsAt && new Date(c.startsAt).getTime() > now) {
    return { label: 'Agendado', variant: 'outline' }
  }
  if (c.endsAt && new Date(c.endsAt).getTime() <= now) {
    return { label: 'Expirado', variant: 'destructive' }
  }
  if (c.maxUses != null && c.usedCount >= c.maxUses) {
    return { label: 'Esgotado', variant: 'destructive' }
  }
  return { label: 'Ativo', variant: 'success' }
}

const EMPTY_FORM = {
  code: '',
  description: '',
  percent: '',
  stacks: 'no',
  endsAt: '',
  maxUses: '',
  maxUsesPerCustomer: '',
  minSubtotal: '',
}

export function CouponsTab() {
  const isMobile = useIsMobile()
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const confirm = useConfirm()

  const fetchCoupons = useCallback(async () => {
    setLoading(true)
    try {
      setCoupons(await listCoupons())
    } catch (error) {
      reportAdminError('coupon.list', error)
      toast.error(errorMessage(error, 'Erro ao carregar os cupons'))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void fetchCoupons()
  }, [fetchCoupons])

  function update<K extends keyof typeof EMPTY_FORM>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  /** Empty means "no limit", which is not the same as zero. */
  function optionalNumber(raw: string): number | null {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : null
  }

  async function handleCreate() {
    const code = form.code.trim().toUpperCase()
    if (code.length < 3) {
      toast.error('O código precisa de pelo menos 3 caracteres.')
      return
    }
    const percent = Number(form.percent)
    if (!Number.isFinite(percent) || percent <= 0 || percent > 90) {
      toast.error('Informe um desconto entre 1% e 90%.')
      return
    }
    // "50,90" used to reach the API as 5090 (number field dropped the comma).
    const minSubtotal = parseMoneyInput(form.minSubtotal)
    if (minSubtotal != null && (!Number.isFinite(minSubtotal) || minSubtotal < 0)) {
      toast.error('Compra mínima inválida. Use, por exemplo, 50,90.')
      return
    }

    setSaving(true)
    try {
      await createCoupon({
        code,
        description: form.description.trim() || null,
        percent,
        stacks: form.stacks === 'yes',
        // A date with no time means "up to the end of that day" to a person, so
        // send the end of it rather than midnight, which would expire the
        // coupon a full day early.
        endsAt: form.endsAt ? `${form.endsAt}T23:59:59.000Z` : null,
        maxUses: optionalNumber(form.maxUses),
        maxUsesPerCustomer: optionalNumber(form.maxUsesPerCustomer),
        minSubtotal,
      })
      toast.success(`Cupom ${code} criado`)
      setForm(EMPTY_FORM)
      void fetchCoupons()
    } catch (error) {
      reportAdminError('coupon.create', error)
      toast.error(errorMessage(error, 'Erro ao criar o cupom'))
    }
    setSaving(false)
  }

  async function handleStacks(coupon: Coupon, stacks: boolean) {
    if (stacks === (coupon.stacks === true)) return
    setBusyId(coupon.id)
    try {
      await updateCoupon(coupon.id, { stacks })
      toast.success(stacks ? `${coupon.code} passa a somar` : `${coupon.code} deixa de somar`)
      void fetchCoupons()
    } catch (error) {
      reportAdminError('coupon.stacks', error)
      toast.error(errorMessage(error, 'Erro ao mudar o cupom'))
    }
    setBusyId(null)
  }

  async function handleToggle(coupon: Coupon) {
    setBusyId(coupon.id)
    try {
      await updateCoupon(coupon.id, { active: !coupon.active })
      toast.success(coupon.active ? `${coupon.code} desligado` : `${coupon.code} ligado`)
      void fetchCoupons()
    } catch (error) {
      reportAdminError('coupon.toggle', error)
      toast.error(errorMessage(error, 'Erro ao mudar o cupom'))
    }
    setBusyId(null)
  }

  async function handleDeactivate(coupon: Coupon) {
    const ok = await confirm({
      title: `Desativar o cupom ${coupon.code}`,
      description:
        coupon.usedCount > 0
          ? `Ele já foi usado ${coupon.usedCount} vez(es). O cupom sai de circulação, mas os pedidos que ele pagou continuam apontando para ele.`
          : 'O cupom sai de circulação. Dá para ligar de novo depois.',
      confirmText: 'Desativar',
      variant: 'destructive',
    })
    if (!ok) return

    setBusyId(coupon.id)
    try {
      await deactivateCoupon(coupon.id)
      toast.success('Cupom desativado')
      void fetchCoupons()
    } catch (error) {
      reportAdminError('coupon.deactivate', error)
      toast.error(errorMessage(error, 'Erro ao desativar o cupom'))
    }
    setBusyId(null)
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TicketPercent className="h-5 w-5 text-primary" />
            Novo cupom
          </CardTitle>
          <CardDescription>
            Por padrão o cupom não soma: vale o maior entre ele, o desconto do site e o de membro.
            Em «Soma», o percentual do cupom entra por cima do desconto que já vale. O desconto do
            site e o de membro continuam sem somar entre si. O do site fica em Configurações.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="coupon-code">Código</Label>
              <Input
                id="coupon-code"
                placeholder="VERAO20"
                value={form.code}
                onChange={(e) => update('code', e.target.value.toUpperCase())}
                maxLength={MAX_COUPON_CODE_LENGTH}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">
                Letras, números, hífen e %. Até {MAX_COUPON_CODE_LENGTH} caracteres.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="coupon-percent">Desconto (%)</Label>
              <Input
                id="coupon-percent"
                type="number"
                min="1"
                max="90"
                step="1"
                inputMode="numeric"
                placeholder="20"
                value={form.percent}
                onChange={(e) => update('percent', e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="coupon-stacks">Com os outros descontos</Label>
            <select
              id="coupon-stacks"
              value={form.stacks}
              onChange={(e) => update('stacks', e.target.value)}
              className="h-11 w-full rounded-md border bg-background px-2 text-sm"
            >
              <option value="no">Não soma</option>
              <option value="yes">Soma</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Não soma: vale o maior. Soma: este percentual entra por cima do desconto que já vale.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="coupon-description">Descrição (opcional)</Label>
            <Input
              id="coupon-description"
              placeholder="Campanha de verão no Instagram"
              value={form.description}
              onChange={(e) => update('description', e.target.value)}
              maxLength={200}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="coupon-ends">Válido até</Label>
              <Input
                id="coupon-ends"
                type="date"
                value={form.endsAt}
                onChange={(e) => update('endsAt', e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="coupon-max">Usos no total</Label>
              <Input
                id="coupon-max"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                placeholder="sem limite"
                value={form.maxUses}
                onChange={(e) => update('maxUses', e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="coupon-max-customer">Usos por pessoa</Label>
              <Input
                id="coupon-max-customer"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                placeholder="sem limite"
                value={form.maxUsesPerCustomer}
                onChange={(e) => update('maxUsesPerCustomer', e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="coupon-min">Compra mínima (R$)</Label>
              <Input
                id="coupon-min"
                type="text"
                inputMode="decimal"
                placeholder="sem mínimo"
                value={form.minSubtotal}
                onChange={(e) => update('minSubtotal', e.target.value)}
              />
            </div>
          </div>

          <Button onClick={() => void handleCreate()} disabled={saving}>
            {saving ? <Loading size="sm" /> : <Plus className="h-4 w-4" />}
            Criar cupom
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cupons</CardTitle>
          <CardDescription>{coupons.length} cupom(ns) cadastrado(s)</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-12">
              <Loading />
            </div>
          ) : coupons.length === 0 ? (
            <div className="py-12 text-center">
              <TicketPercent className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
              <p className="font-medium text-muted-foreground">Nenhum cupom cadastrado</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Crie um acima para divulgar no Instagram ou com influenciadores.
              </p>
            </div>
          ) : isMobile ? (
            // Phone: status and the on/off and remove buttons sat past the
            // right edge of the table.
            <div className="space-y-3">
              {coupons.map((c) => {
                const status = statusOf(c)
                return (
                  <div
                    key={c.id}
                    className={`rounded-lg border border-border p-3 ${c.active ? '' : 'opacity-60'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-base font-semibold">{c.code}</p>
                        {c.description && (
                          <p className="text-xs text-muted-foreground">{c.description}</p>
                        )}
                      </div>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>
                    <p className="mt-2 text-sm">
                      <strong className="tabular-nums">{c.percent}%</strong> de desconto ·{' '}
                      <span className="tabular-nums">
                        {c.usedCount}
                        {c.maxUses != null ? ` / ${c.maxUses}` : ''}
                      </span>{' '}
                      uso(s)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      até {shortDate(c.endsAt)}
                      {c.maxUsesPerCustomer != null && ` · ${c.maxUsesPerCustomer}x por pessoa`}
                      {c.minSubtotal != null && ` · mín. ${formatCurrency(c.minSubtotal)}`}
                    </p>
                    <select
                      aria-label={`Como o cupom ${c.code} combina`}
                      value={c.stacks ? 'yes' : 'no'}
                      disabled={busyId === c.id}
                      onChange={(e) => void handleStacks(c, e.target.value === 'yes')}
                      className="mt-2 h-11 w-full rounded-md border bg-background px-2 text-sm"
                    >
                      <option value="no">Não soma</option>
                      <option value="yes">Soma</option>
                    </select>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 flex-1 gap-1.5"
                        disabled={busyId === c.id}
                        onClick={() => void handleToggle(c)}
                      >
                        <Power className="h-4 w-4" />
                        {c.active ? 'Desligar' : 'Ligar'}
                      </Button>
                      {c.active && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1.5 text-red-600"
                          disabled={busyId === c.id}
                          onClick={() => void handleDeactivate(c)}
                        >
                          <Trash2 className="h-4 w-4" />
                          Desativar
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-4 py-3 text-left text-sm font-medium">Código</th>
                    <th className="px-4 py-3 text-left text-sm font-medium">Desconto</th>
                    <th className="px-4 py-3 text-left text-sm font-medium">Usos</th>
                    <th className="px-4 py-3 text-left text-sm font-medium">Regras</th>
                    <th className="px-4 py-3 text-left text-sm font-medium">Status</th>
                    <th className="px-4 py-3 text-right text-sm font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {coupons.map((c) => {
                    const status = statusOf(c)
                    return (
                      <tr
                        key={c.id}
                        className={`border-b transition-colors hover:bg-muted/50 ${c.active ? '' : 'opacity-60'}`}
                      >
                        <td className="px-4 py-4">
                          <p className="font-mono font-medium">{c.code}</p>
                          {c.description && (
                            <p className="text-xs text-muted-foreground">{c.description}</p>
                          )}
                        </td>
                        <td className="px-4 py-4 font-medium tabular-nums">{c.percent}%</td>
                        <td className="px-4 py-4 text-sm tabular-nums">
                          {c.usedCount}
                          {c.maxUses != null ? ` / ${c.maxUses}` : ''}
                        </td>
                        <td className="px-4 py-4 text-xs text-muted-foreground">
                          <div>até {shortDate(c.endsAt)}</div>
                          {c.maxUsesPerCustomer != null && (
                            <div>{c.maxUsesPerCustomer}x por pessoa</div>
                          )}
                          {c.minSubtotal != null && (
                            <div>mín. {formatCurrency(c.minSubtotal)}</div>
                          )}
                          <select
                            aria-label={`Como o cupom ${c.code} combina`}
                            value={c.stacks ? 'yes' : 'no'}
                            disabled={busyId === c.id}
                            onChange={(e) => void handleStacks(c, e.target.value === 'yes')}
                            className="mt-1 h-9 rounded-md border bg-background px-2 text-sm"
                          >
                            <option value="no">Não soma</option>
                            <option value="yes">Soma</option>
                          </select>
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </td>
                        <td className="px-4 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0"
                              disabled={busyId === c.id}
                              onClick={() => void handleToggle(c)}
                              title={c.active ? 'Desligar cupom' : 'Ligar cupom'}
                            >
                              <Power className="h-4 w-4" />
                            </Button>
                            {c.active && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 text-red-500 hover:bg-red-500/10 hover:text-red-600"
                                disabled={busyId === c.id}
                                onClick={() => void handleDeactivate(c)}
                                title="Desativar cupom"
                                aria-label="Desativar cupom"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
