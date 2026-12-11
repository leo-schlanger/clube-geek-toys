/**
 * Money typed in an admin field, in reais.
 *
 * `29,90`, `29.90`, `1.234,56`, `1.234`, `R$ 29,90` → number. Blank → `null`.
 * Anything else → `NaN`, so callers keep their usual `Number.isFinite` check.
 *
 * The fields used to be `type="number"`: desktop Chrome (and tablets that
 * report as desktop) drops the comma, so "29,90" arrived as 2990 (11/12/2026).
 */
export function parseMoneyInput(value: number | string | null | undefined): number | null {
  if (value == null) return null
  if (typeof value === 'number') return value
  const raw = value.trim().replace(/^R\$\s*/i, '')
  if (!raw) return null
  let normalized: string
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/.test(raw)) {
    // Brazilian: dots group thousands, comma is the decimal mark.
    normalized = raw.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) {
    // "1.234" is a thousand reais, never R$ 1,23.
    normalized = raw.replace(/\./g, '')
  } else if (/^\d+(\.\d{1,2})?$/.test(raw)) {
    normalized = raw
  } else {
    return NaN
  }
  return Number(normalized)
}

/** Same as `parseMoneyInput`, but blank counts as invalid (`NaN`). */
export function moneyOrNaN(value: number | string | null | undefined): number {
  const n = parseMoneyInput(value)
  return n == null ? NaN : n
}
