/**
 * Input normalisation before data leaves the browser.
 *
 * Defence in depth only: the backend validates and escapes everything again.
 */

/**
 * Strips control characters and collapses whitespace.
 * @example
 * sanitizeString('  Hello   World  ') // 'Hello World'
 */
export function sanitizeString(input: string): string {
  if (!input) return ''

  return input
    .trim()
    // Collapse repeated spaces
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, '')
}

/**
 * @param email - Address to normalise
 * @example
 * normalizeEmail(' User@Email.COM ') // 'user@email.com'
 */
export function normalizeEmail(email: string): string {
  if (!email) return ''

  return email
    .trim()
    .toLowerCase()
    // Spaces sometimes come along with a paste.
    .replace(/\s/g, '')
}

/**
 * Title-cases the name and strips markup (XSS-safe).
 *
 * The backend escapes again; this only avoids sending obvious junk.
 *
 * @param name - Name to sanitise
 * @returns Cleaned, capitalised, capped at 200 characters
 * @example
 * sanitizeName('joao da silva') // 'Joao Da Silva'
 * sanitizeName('<script>alert(1)</script>Ana') // 'Ana'
 */
export function sanitizeName(name: string): string {
  if (!name) return ''

  let cleaned = sanitizeString(name)
    // Strip HTML-tag-like substrings entirely
    .replace(/<[^>]*>/g, '')
    // Strip individual special chars (keep accented letters, hyphens, apostrophes for surnames)
    .replace(/[<>"&]/g, '')
    // Reject `javascript:` and `data:` URI schemes if pasted
    .replace(/javascript:/gi, '')
    .replace(/data:/gi, '')
    // Reject inline event handlers like `onclick=`
    .replace(/\bon\w+\s*=/gi, '')

  // Cap length defensively
  if (cleaned.length > 200) {
    cleaned = cleaned.substring(0, 200).trim()
  }

  // Capitalize the first letter of each word. Unicode-aware: \b\w is ASCII-only
  // and turned «João» into «JoãO» (qa 28/11/2026). Apostrophe/hyphen start a word.
  return cleaned.replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())
}

/**
 * Formats as (XX) XXXXX-XXXX, falling back to bare digits when the length
 * does not match a Brazilian number.
 * @example
 * normalizePhone('11999998888') // '(11) 99999-8888'
 * normalizePhone('(11) 9999-8888') // '(11) 9999-8888'
 */
export function normalizePhone(phone: string): string {
  if (!phone) return ''

  // Digits only
  const digits = phone.replace(/\D/g, '')

  // 11 digits: mobile
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
  }

  // 10 digits: landline
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`
  }

  // Unknown length: leave the digits untouched rather than mangle them
  return digits
}

/**
 * Returns the 11 digits, dropping punctuation.
 * @example
 * normalizeCPF('123.456.789-00') // '12345678900'
 */
export function normalizeCPF(cpf: string): string {
  if (!cpf) return ''
  return cpf.replace(/\D/g, '')
}

/**
 * Applies the helpers above across a member form payload.
 */
export function sanitizeMemberForm(data: {
  fullName?: string
  email?: string
  phone?: string
  cpf?: string
}): {
  fullName?: string
  email?: string
  phone?: string
  cpf?: string
} {
  return {
    fullName: data.fullName ? sanitizeName(data.fullName) : undefined,
    email: data.email ? normalizeEmail(data.email) : undefined,
    phone: data.phone ? normalizePhone(data.phone) : undefined,
    cpf: data.cpf ? normalizeCPF(data.cpf) : undefined,
  }
}

/** Normalises the email; password is passed through (special chars are intentional). */
export function sanitizeLoginForm(data: {
  email: string
  password: string
}): {
  email: string
  password: string
} {
  return {
    email: normalizeEmail(data.email),
    password: data.password,
  }
}

/**
 * Whether a phone is a usable Brazilian number (DDD + 8 or 9 digits).
 *
 * Mirrors `parseBrazilianPhone` on the server: the PSP refuses a PIX without a
 * usable phone, so the form says so before the order exists.
 */
export function isValidBrazilianPhone(phone: string | null | undefined): boolean {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('55') && digits.length > 11) digits = digits.slice(2)
  if (digits.startsWith('0') && digits.length > 10) digits = digits.slice(1)
  return digits.length === 10 || digits.length === 11
}
