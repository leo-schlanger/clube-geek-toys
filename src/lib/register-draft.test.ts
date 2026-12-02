import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  REGISTER_DRAFT_KEY,
  REGISTER_DRAFT_TTL_MS,
  clearRegisterDraft,
  readRegisterDraft,
  saveRegisterDraft,
} from './register-draft'

// src/test/setup.ts replaces localStorage with bare vi.fn()s.
const mem = new Map<string, string>()
beforeEach(() => {
  mem.clear()
  const ls = window.localStorage as unknown as Record<string, ReturnType<typeof vi.fn>>
  ls.getItem.mockImplementation((k: string) => mem.get(k) ?? null)
  ls.setItem.mockImplementation((k: string, v: string) => void mem.set(k, String(v)))
  ls.removeItem.mockImplementation((k: string) => void mem.delete(k))
})

const raw = () => mem.get(REGISTER_DRAFT_KEY)
const NOW = Date.UTC(2026, 10, 30, 12)

describe('register draft (LGPD: name and phone only)', () => {
  it('saves trimmed name and phone with the time, and nothing else', () => {
    saveRegisterDraft({ fullName: ' Ana Teste ', phone: '(21) 98765-4321', cpf: '52998224725' } as never, NOW)
    expect(JSON.parse(raw()!)).toEqual({ fullName: 'Ana Teste', phone: '(21) 98765-4321', savedAt: NOW })
    expect(readRegisterDraft(NOW)).toEqual({ fullName: 'Ana Teste', phone: '(21) 98765-4321' })
  })

  it('an empty form removes the draft', () => {
    saveRegisterDraft({ fullName: 'Ana' }, NOW)
    saveRegisterDraft({ fullName: '  ', phone: '' }, NOW)
    expect(raw()).toBeUndefined()
  })

  it('expires after 7 days, and is still there just before', () => {
    saveRegisterDraft({ fullName: 'Ana' }, NOW)
    expect(readRegisterDraft(NOW + REGISTER_DRAFT_TTL_MS)).not.toBeNull()
    expect(readRegisterDraft(NOW + REGISTER_DRAFT_TTL_MS + 1)).toBeNull()
    expect(raw()).toBeUndefined()
  })

  it('an old draft with a CPF is rewritten without it, and its TTL starts now', () => {
    mem.set(REGISTER_DRAFT_KEY, JSON.stringify({ fullName: 'Ana', phone: '21987654321', cpf: '52998224725' }))
    expect(readRegisterDraft(NOW)).toEqual({ fullName: 'Ana', phone: '21987654321' })
    expect(raw()).not.toContain('52998224725')
    expect(JSON.parse(raw()!)).toEqual({ fullName: 'Ana', phone: '21987654321', savedAt: NOW })
  })

  it('corrupt or empty drafts are dropped', () => {
    for (const bad of ['{not json', 'null', '{"fullName":42}', '{"fullName":"","phone":""}']) {
      mem.set(REGISTER_DRAFT_KEY, bad)
      expect(readRegisterDraft(NOW)).toBeNull()
      expect(raw()).toBeUndefined()
    }
  })

  it('clear removes it', () => {
    saveRegisterDraft({ fullName: 'Ana' }, NOW)
    clearRegisterDraft()
    expect(raw()).toBeUndefined()
  })
})
