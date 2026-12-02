/**
 * Signup draft in localStorage: what the person typed in "Seus Dados", so a
 * reload or a closed tab does not lose it.
 *
 * LGPD (30/11/2026): only name and phone. No CPF (a full CPF in clear on a
 * shared phone or PC is a needless risk; it is retyped in seconds) and no
 * password (it never reaches this step). The draft expires after 7 days and
 * is removed when the member record is created or the person discards it.
 */

export const REGISTER_DRAFT_KEY = 'clube_geek_register_draft'
export const REGISTER_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000

export interface RegisterDraft {
  fullName: string
  phone: string
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Saves name and phone; an empty form removes the draft. */
export function saveRegisterDraft(values: Partial<RegisterDraft>, now = Date.now()): void {
  const s = storage()
  if (!s) return
  const fullName = (values.fullName ?? '').trim()
  const phone = (values.phone ?? '').trim()
  try {
    if (!fullName && !phone) {
      s.removeItem(REGISTER_DRAFT_KEY)
      return
    }
    s.setItem(REGISTER_DRAFT_KEY, JSON.stringify({ fullName, phone, savedAt: now }))
  } catch {
    /* quota or private mode: the draft is a convenience */
  }
}

/**
 * Reads a usable draft. Expired, corrupt or empty drafts are removed; an old
 * draft that still carries a CPF is rewritten without it.
 */
export function readRegisterDraft(now = Date.now()): RegisterDraft | null {
  const s = storage()
  if (!s) return null
  let raw: string | null
  try {
    raw = s.getItem(REGISTER_DRAFT_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const d = JSON.parse(raw) as Record<string, unknown>
    const fullName = typeof d.fullName === 'string' ? d.fullName.trim() : ''
    const phone = typeof d.phone === 'string' ? d.phone.trim() : ''
    const savedAt = typeof d.savedAt === 'number' ? d.savedAt : null
    // Drafts written before 30/11/2026 have no savedAt: keep them once,
    // stamped now, so the TTL starts counting.
    if ((savedAt !== null && now - savedAt > REGISTER_DRAFT_TTL_MS) || (!fullName && !phone)) {
      s.removeItem(REGISTER_DRAFT_KEY)
      return null
    }
    if ('cpf' in d || savedAt === null) {
      s.setItem(REGISTER_DRAFT_KEY, JSON.stringify({ fullName, phone, savedAt: savedAt ?? now }))
    }
    return { fullName, phone }
  } catch {
    clearRegisterDraft()
    return null
  }
}

export function clearRegisterDraft(): void {
  try {
    storage()?.removeItem(REGISTER_DRAFT_KEY)
  } catch {
    /* ignore */
  }
}
