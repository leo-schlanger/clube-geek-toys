import { describe, it, expect } from 'vitest'
import { parseMoneyInput, moneyOrNaN } from './money-input'

describe('parseMoneyInput', () => {
  // Every way a price reaches the field: comma keyboard (tablet/phone pt-BR),
  // dot keyboard, thousands, currency prefix, spaces.
  const ok: [string, number][] = [
    ['29,90', 29.9],
    ['29,9', 29.9],
    ['29.90', 29.9],
    ['29.9', 29.9],
    ['29', 29],
    ['0', 0],
    ['0,00', 0],
    ['0,5', 0.5],
    ['1.234,56', 1234.56],
    ['1.234', 1234],
    ['12.345.678,90', 12345678.9],
    ['1234,56', 1234.56],
    ['7500', 7500],
    ['R$ 19,90', 19.9],
    ['r$19.90', 19.9],
    ['  50,90 ', 50.9],
    ['19.90', 19.9],
  ]
  for (const [typed, expected] of ok) {
    it(`"${typed}" → ${expected}`, () => {
      expect(parseMoneyInput(typed)).toBe(expected)
    })
  }

  // The bug: "29,90" must never become 2990.
  it('vírgula decimal nunca multiplica por 100', () => {
    for (const reais of [1, 9, 19, 29, 99, 149, 999]) {
      for (const cents of ['0', '00', '5', '50', '90', '99']) {
        const n = parseMoneyInput(`${reais},${cents}`) as number
        expect(n).toBeGreaterThanOrEqual(reais)
        expect(n).toBeLessThan(reais + 1)
      }
    }
  })

  for (const bad of ['abc', '29,999', '1,2,3', '-5', '1.23.4', '12,', ',5', '1e3', '29 90']) {
    it(`"${bad}" é inválido`, () => {
      expect(Number.isNaN(parseMoneyInput(bad))).toBe(true)
    })
  }

  it('vazio é null e o moneyOrNaN o trata como inválido', () => {
    expect(parseMoneyInput('')).toBeNull()
    expect(parseMoneyInput('   ')).toBeNull()
    expect(parseMoneyInput(null)).toBeNull()
    expect(Number.isNaN(moneyOrNaN(''))).toBe(true)
    expect(parseMoneyInput(19.9)).toBe(19.9)
  })
})
