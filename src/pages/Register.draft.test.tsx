import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

/**
 * Signup draft, end to end inside the page: the real StepPersonalData and
 * the real localStorage. Before 30/11/2026 the draft was saved from
 * memberData, which is only filled after the member exists, so nothing typed
 * was ever kept (qa 30/11/2026).
 */

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [{ get: () => null }],
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode; [k: string]: unknown }) => (
    <a href={to} {...props}>{children}</a>
  ),
}))

const mockUseAuth = vi.fn()
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => mockUseAuth() }))
vi.mock('../lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), debug: vi.fn(), info: vi.fn() } }))
vi.mock('../lib/email-validation', () => ({ validateEmail: vi.fn().mockResolvedValue({ valid: true }) }))
vi.mock('../lib/members', () => ({
  createMember: vi.fn(),
  isCPFRegistered: vi.fn().mockResolvedValue(false),
  getMemberByUserId: vi.fn().mockResolvedValue(null),
}))
vi.mock('../lib/cpf-validation', () => ({ fullCPFValidation: vi.fn().mockResolvedValue({ valid: true, exists: true }) }))
vi.mock('../lib/contract-storage', () => ({ getMemberContract: vi.fn().mockResolvedValue(null) }))
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn(), loading: vi.fn(), warning: vi.fn() }),
}))
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => {
      const { initial: _i, animate: _a, transition: _t, exit: _e, ...rest } = props
      return <div {...rest}>{children}</div>
    },
  },
}))
vi.mock('../components/registration/RegistrationStepper', () => ({ RegistrationStepper: () => null }))
vi.mock('../components/registration/StepAccount', () => ({
  StepAccount: ({ onNext }: { onNext: (d: { email: string; password: string }) => void }) => (
    <button data-testid="step-account-submit" onClick={() => onNext({ email: 'ana@example.com', password: 'Pass1234' })}>
      Conta
    </button>
  ),
}))
vi.mock('../components/registration/StepContract', () => ({ StepContract: () => null }))
vi.mock('../components/registration/StepPayment', () => ({ StepPayment: () => null }))

import Register from './Register'
import { REGISTER_DRAFT_KEY } from '../lib/register-draft'

const NAME = 'Ana Fictícia Teste'
const PHONE_DIGITS = '21987654321'
const PHONE_MASKED = '(21) 98765-4321'
const CPF = '52998224725'

// src/test/setup.ts replaces localStorage with bare vi.fn()s: back them with
// a Map so the page really writes and reads.
const mem = new Map<string, string>()
function installMemoryStorage() {
  mem.clear()
  const ls = window.localStorage as unknown as Record<string, ReturnType<typeof vi.fn>>
  ls.getItem.mockImplementation((k: string) => mem.get(k) ?? null)
  ls.setItem.mockImplementation((k: string, v: string) => void mem.set(k, String(v)))
  ls.removeItem.mockImplementation((k: string) => void mem.delete(k))
  ls.clear.mockImplementation(() => mem.clear())
}

function stored() {
  const raw = localStorage.getItem(REGISTER_DRAFT_KEY)
  return raw ? JSON.parse(raw) : null
}

/** Types into the real form; fireEvent keeps it synchronous under fake timers. */
function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('Register signup draft', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    installMemoryStorage()
  })
  afterEach(() => {
    vi.useRealTimers()
    mem.clear()
  })

  // Two orders of the step-1 sub-steps: a new visitor sees the account form
  // first; a logged-in visitor without a member record lands on the data form.
  const entries = [
    {
      label: 'new visitor (account first)',
      auth: { user: null, emailVerified: false, signUp: vi.fn().mockResolvedValue({ success: true }), signInWithGoogle: vi.fn() },
      reach: async () => {
        fireEvent.click(screen.getByTestId('step-account-submit'))
        await flush()
      },
    },
    {
      label: 'logged-in visitor (data form already mounted)',
      auth: { user: { id: 'u1', email: 'ana@example.com' }, emailVerified: true, signUp: vi.fn(), signInWithGoogle: vi.fn() },
      reach: async () => {
        await flush()
      },
    },
  ]

  for (const entry of entries) {
    it(`${entry.label}: typed name and phone survive a reload and fill the form again, CPF never stored`, async () => {
      mockUseAuth.mockReturnValue(entry.auth)
      const first = render(<Register />)
      await entry.reach()

      type('Nome completo', NAME)
      type('Telefone', PHONE_DIGITS)
      type('CPF', CPF)
      // Debounced: nothing yet, then saved after 2 s.
      await flush(1500)
      expect(stored()).toBeNull()
      await flush(600)
      expect(stored()).toMatchObject({ fullName: NAME, phone: PHONE_MASKED })
      expect(localStorage.getItem(REGISTER_DRAFT_KEY)).not.toContain(CPF)
      expect(Object.keys(stored())).not.toContain('cpf')
      first.unmount()

      // "Reload": the prompt shows, and typing while it is open does not
      // overwrite the stored draft.
      render(<Register />)
      await entry.reach()
      expect(screen.getByText(/cadastro em andamento/i)).toBeInTheDocument()
      type('Nome completo', 'Outro Nome')
      await flush(2500)
      expect(stored()).toMatchObject({ fullName: NAME, phone: PHONE_MASKED })

      fireEvent.click(screen.getByText('Sim, continuar'))
      await flush()
      expect(screen.queryByText(/cadastro em andamento/i)).not.toBeInTheDocument()
      expect(screen.getByLabelText('Nome completo')).toHaveValue(NAME)
      expect(screen.getByLabelText('Telefone')).toHaveValue(PHONE_MASKED)
      expect(screen.getByLabelText('CPF')).toHaveValue('')
    })
  }

  it('"Não, começar novo" removes the draft; what is typed next is saved again', async () => {
    mockUseAuth.mockReturnValue(entries[1].auth)
    localStorage.setItem(REGISTER_DRAFT_KEY, JSON.stringify({ fullName: NAME, phone: PHONE_MASKED, savedAt: Date.now() }))
    render(<Register />)
    await flush()
    fireEvent.click(screen.getByText('Não, começar novo'))
    expect(stored()).toBeNull()

    type('Nome completo', 'Novo Nome')
    await flush(2100)
    expect(stored()).toMatchObject({ fullName: 'Novo Nome' })
  })

  it('an emptied form leaves no draft behind', async () => {
    mockUseAuth.mockReturnValue(entries[1].auth)
    render(<Register />)
    await flush()
    type('Nome completo', NAME)
    await flush(2100)
    expect(stored()).not.toBeNull()
    type('Nome completo', '')
    await flush(2100)
    expect(stored()).toBeNull()
  })
})
