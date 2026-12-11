import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

// ---------------------------------------------------------------------------
// Mocks — declared before importing the component
// ---------------------------------------------------------------------------

const mockSignOut = vi.fn()
const auth = vi.hoisted(() => ({ role: 'seller' as string }))
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', uid: 'u1', email: 'seller@test.com' },
    role: auth.role,
    signOut: mockSignOut,
  }),
}))

vi.mock('../lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), debug: vi.fn(), info: vi.fn() },
}))

const mockGetMemberByCPF = vi.fn()
const mockGetMemberById = vi.fn()
const mockIsMemberActive = vi.fn()
const mockVerifyMemberCard = vi.fn()
vi.mock('../lib/members', () => ({
  getMemberByCPF: (...args: unknown[]) => mockGetMemberByCPF(...args),
  getMemberById: (...args: unknown[]) => mockGetMemberById(...args),
  isMemberActive: (...args: unknown[]) => mockIsMemberActive(...args),
  verifyMemberCard: (...args: unknown[]) => mockVerifyMemberCard(...args),
}))

vi.mock('../lib/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/utils')>()
  return {
    ...actual,
    formatCPF: (cpf: string) => cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4'),
    validateCPF: (cpf: string) => cpf.replace(/\D/g, '') !== '11111111111',
    getStatusLabel: (s: string) => s === 'active' ? 'Ativo' : 'Inativo',
  }
})

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  }),
}))

vi.mock('lucide-react', () => {
  const icon = ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
    <span {...props}>{children}</span>
  )
  return {
    Camera: icon,
    Search: icon,
    CheckCircle: icon,
    XCircle: icon,
    AlertTriangle: icon,
    User: icon,
    RefreshCw: icon,
    LogOut: icon,
    ArrowLeft: icon,
    Percent: icon,
    Ticket: icon,
    CalendarDays: icon,
    CheckCircle2: icon,
    QrCode: icon,
    ScanLine: icon,
    Moon: icon,
    Sun: icon,
    Monitor: icon,
    Smartphone: icon,
  }
})

vi.mock('../components/ui/loading', () => ({
  Loading: ({ text }: { text?: string }) => <div data-testid="loading">{text || 'Loading...'}</div>,
}))

const CARD_ID = 'abcd1234-5678-9012-3456-789012345678'
const scanUrl = vi.hoisted(() => ({ value: '' }))

vi.mock('../components/QRScanner', () => ({
  QRScanner: ({ onScan, onClose }: { onScan: (d: string) => void; onClose: () => void }) => (
    <div data-testid="qr-scanner">
      <button data-testid="qr-scan-trigger" onClick={() => onScan('{"cpf":"12345678901"}')}>Scan</button>
      <button
        data-testid="qr-scan-url"
        onClick={() => onScan(scanUrl.value)}
      >
        Scan URL
      </button>
      <button data-testid="qr-close" onClick={onClose}>Close</button>
    </div>
  ),
}))

const door = vi.hoisted(() => ({
  getActiveEvent: vi.fn(),
  getEventDoorStats: vi.fn(),
  checkInTicket: vi.fn(),
}))

vi.mock('../lib/events', () => ({ getActiveEvent: door.getActiveEvent }))
vi.mock('../lib/event-tickets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/event-tickets')>()),
  getEventDoorStats: door.getEventDoorStats,
  checkInTicket: door.checkInTicket,
}))

// Import after all mocks
import PDV from './PDV'

function renderPDV() {
  return render(
    <MemoryRouter>
      <PDV />
    </MemoryRouter>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const activeMember = {
  id: 'm1',
  userId: 'u1',
  fullName: 'Member Test',
  email: 'member@test.com',
  cpf: '12345678901',
  phone: '11999999999',
  plan: 'club' as const,
  status: 'active' as const,
  paymentType: 'annual' as const,
  startDate: '2026-01-01',
  expiryDate: '2027-01-01',
  paymentCount: 3,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PDV', () => {
  beforeEach(() => {
    auth.role = 'seller'
    vi.clearAllMocks()
    mockGetMemberByCPF.mockResolvedValue(activeMember)
    mockIsMemberActive.mockReturnValue(true)
    mockVerifyMemberCard.mockResolvedValue(null)
    scanUrl.value = `https://club.geeketoys.com.br/verificar/${CARD_ID}`
  })

  // ─── Header ────────────────────────────────────────────────

  it('admin tem caminho de volta ao painel; vendedor não', () => {
    auth.role = 'admin'
    const { unmount } = renderPDV()
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/admin')
    unmount()
    auth.role = 'seller'
    renderPDV()
    expect(screen.queryByRole('link', { name: 'Voltar ao painel' })).not.toBeInTheDocument()
  })

  it('botão de busca do CPF tem nome acessível', () => {
    renderPDV()
    expect(screen.getByRole('button', { name: 'Buscar' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'CPF' })).toBeInTheDocument()
  })

  it('renders the PDV header', () => {
    renderPDV()
    expect(screen.getByText('PDV - Clube GeekPop & Toys')).toBeInTheDocument()
    expect(screen.getByText('Verificação de membros e portaria')).toBeInTheDocument()
  })

  // ─── Mode Toggle ──────────────────────────────────────────

  it('renders mode toggle buttons', () => {
    renderPDV()
    expect(screen.getByText('Buscar CPF')).toBeInTheDocument()
    expect(screen.getByText('Scanner QR')).toBeInTheDocument()
  })

  it('defaults to search mode', () => {
    renderPDV()
    expect(screen.getByText('Buscar por CPF')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Digite o CPF...')).toBeInTheDocument()
  })

  it('switches to scanner mode', () => {
    renderPDV()
    fireEvent.click(screen.getByText('Scanner QR'))
    expect(screen.getByTestId('qr-scanner')).toBeInTheDocument()
  })

  it('switches back from scanner to search mode', () => {
    renderPDV()
    fireEvent.click(screen.getByText('Scanner QR'))
    expect(screen.getByTestId('qr-scanner')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Buscar CPF'))
    expect(screen.queryByTestId('qr-scanner')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Digite o CPF...')).toBeInTheDocument()
  })

  // ─── CPF Search ───────────────────────────────────────────

  it('searches for member by CPF', async () => {
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(mockGetMemberByCPF).toHaveBeenCalledWith('12345678901')
    })
  })

  it('shows member info after successful search', async () => {
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('Member Test')).toBeInTheDocument()
      expect(screen.getByText('EM DIA — pode aplicar o desconto!')).toBeInTheDocument()
    })
  })

  it('shows the 10% product discount for active member', async () => {
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('10%')).toBeInTheDocument()
      expect(screen.getByText('de desconto em qualquer produto')).toBeInTheDocument()
    })
  })

  it('shows the club plan badge for the member', async () => {
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText(/Clube GeekPop & Toys/)).toBeInTheDocument()
    })
  })

  it('refuses a mistyped CPF without asking the server', async () => {
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '11111111111')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    expect(await screen.findByText(/CPF inválido/)).toBeInTheDocument()
    expect(mockGetMemberByCPF).not.toHaveBeenCalled()
  })

  it('shows not found when CPF does not match', async () => {
    mockGetMemberByCPF.mockResolvedValue(null)
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '99999999999')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('CPF não encontrado no sistema')).toBeInTheDocument()
    })
  })

  it('shows expired message for expired members', async () => {
    mockIsMemberActive.mockReturnValue(false)
    mockGetMemberByCPF.mockResolvedValue({
      ...activeMember,
      status: 'expired',
      expiryDate: '2020-01-01',
    })

    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('NÃO ESTÁ EM DIA — assinatura expirada')).toBeInTheDocument()
    })
  })

  it('does not show the discount block for inactive members', async () => {
    mockIsMemberActive.mockReturnValue(false)
    mockGetMemberByCPF.mockResolvedValue({
      ...activeMember,
      status: 'expired',
      expiryDate: '2020-01-01',
    })

    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText(/precisa renovar a assinatura/)).toBeInTheDocument()
    })
    expect(screen.queryByText('de desconto em qualquer produto')).not.toBeInTheDocument()
  })

  // ─── Reset ────────────────────────────────────────────────

  it('resets verification with the "Nova Verificação" button', async () => {
    renderPDV()

    await userEvent.type(screen.getByPlaceholderText('Digite o CPF...'), '12345678901')
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)

    await waitFor(() => {
      expect(screen.getByText('Nova Verificação')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Nova Verificação'))

    expect(screen.queryByText('Member Test')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Digite o CPF...')).toHaveValue('')
  })

  // ─── QR scan ──────────────────────────────────────────────

  it('processes QR code scan result', async () => {
    renderPDV()

    fireEvent.click(screen.getByText('Scanner QR'))
    fireEvent.click(screen.getByTestId('qr-scan-trigger'))

    await waitFor(() => {
      expect(mockGetMemberByCPF).toHaveBeenCalledWith('12345678901')
    })
  })

  it('processes a URL QR and looks up the member by id', async () => {
    mockGetMemberById.mockResolvedValue(activeMember)
    renderPDV()

    fireEvent.click(screen.getByText('Scanner QR'))
    fireEvent.click(screen.getByTestId('qr-scan-url'))

    await waitFor(() => {
      expect(mockGetMemberById).toHaveBeenCalledWith(CARD_ID)
      expect(screen.getByText('EM DIA — pode aplicar o desconto!')).toBeInTheDocument()
    })
  })

  // ─── Anti-print token: a warning, never a block ──────────

  async function scanCard(url: string, token: string | null) {
    scanUrl.value = url
    mockGetMemberById.mockResolvedValue(activeMember)
    mockVerifyMemberCard.mockResolvedValue(token ? { isCurrent: true, token } : { isCurrent: true })
    renderPDV()
    fireEvent.click(screen.getByText('Scanner QR'))
    fireEvent.click(screen.getByTestId('qr-scan-url'))
    await screen.findByText('EM DIA — pode aplicar o desconto!')
  }

  it('passes the QR token to the same check /verificar uses, and a fresh QR shows no warning', async () => {
    await scanCard(`https://club.geeketoys.com.br/verificar/${CARD_ID}?t=abc.DEF-_`, 'valid')
    expect(mockVerifyMemberCard).toHaveBeenCalledWith(CARD_ID, 'abc.DEF-_')
    expect(screen.queryByText('QR antigo (possível print)')).not.toBeInTheDocument()
  })

  it.each(['expired', 'invalid'])('warns on a %s token but still shows the member', async (token) => {
    await scanCard(`https://club.geeketoys.com.br/verificar/${CARD_ID}?t=old`, token)
    expect(screen.getByRole('alert')).toHaveTextContent('QR antigo (possível print)')
    expect(screen.getByText('Member Test')).toBeInTheDocument()
  })

  it('warns on a QR without token (print of an old card), on the mirror domain too', async () => {
    await scanCard(`https://club.geekpoptoys.com.br/verificar/${CARD_ID}`, 'missing')
    expect(mockVerifyMemberCard).toHaveBeenCalledWith(CARD_ID, null)
    expect(screen.getByRole('alert')).toHaveTextContent('QR antigo (possível print)')
  })

  it('an API without the check, or a failed check, flags nothing and still verifies', async () => {
    await scanCard(`https://club.geeketoys.com.br/verificar/${CARD_ID}?t=x`, null)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    cleanup()
    mockVerifyMemberCard.mockRejectedValue(new Error('429'))
    renderPDV()
    fireEvent.click(screen.getByText('Scanner QR'))
    fireEvent.click(screen.getByTestId('qr-scan-url'))
    await screen.findByText('EM DIA — pode aplicar o desconto!')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('warns on the old JSON QR, which has no token', async () => {
    renderPDV()
    fireEvent.click(screen.getByText('Scanner QR'))
    fireEvent.click(screen.getByTestId('qr-scan-trigger'))
    await screen.findByText('EM DIA — pode aplicar o desconto!')
    expect(screen.getByRole('alert')).toHaveTextContent('QR antigo (possível print)')
  })

  it('a CPF search is not a QR and shows no warning', async () => {
    renderPDV()
    fireEvent.change(screen.getByPlaceholderText('Digite o CPF...'), { target: { value: '12345678901' } })
    fireEvent.submit(screen.getByPlaceholderText('Digite o CPF...').closest('form')!)
    await screen.findByText('EM DIA — pode aplicar o desconto!')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mockVerifyMemberCard).not.toHaveBeenCalled()
  })
})

describe('PDV — portaria', () => {
  const EVENT = {
    id: 'evento-geekpop',
    status: 'published',
    title: 'Evento GeeKpop!',
    startsAt: '2099-10-11T14:00:00-03:00',
    endsAt: '2099-10-11T18:00:00-03:00',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    door.getActiveEvent.mockResolvedValue(EVENT)
    door.getEventDoorStats.mockResolvedValue({
      eventId: EVENT.id,
      pending: 1,
      valid: 12,
      used: 5,
      cancelled: 0,
    })
  })

  it('o vendedor valida ingresso pelo PDV e os contadores se atualizam', async () => {
    door.checkInTicket.mockResolvedValue({
      ok: true,
      ticket: { attendeeName: 'Ana Souza', kind: 'full' },
      buyerName: 'Ana Souza',
      eventTitle: 'Evento GeeKpop!',
    })
    const user = userEvent.setup()
    renderPDV()

    await user.click(screen.getByRole('button', { name: /Portaria/ }))

    expect(await screen.findByText('Evento GeeKpop!')).toBeInTheDocument()
    expect(await screen.findByText('12')).toBeInTheDocument()
    expect(door.getEventDoorStats).toHaveBeenCalledWith('evento-geekpop')

    await user.type(screen.getByLabelText('Código do ingresso'), 't-aaaa-bbbb-cccc')
    await user.click(screen.getByRole('button', { name: 'Validar' }))

    expect(await screen.findByText('ENTRADA LIBERADA')).toBeInTheDocument()
    expect(door.checkInTicket).toHaveBeenCalledWith('T-AAAA-BBBB-CCCC')
    await waitFor(() => expect(door.getEventDoorStats).toHaveBeenCalledTimes(2))
  })

  it('mostra o motivo quando a portaria nega', async () => {
    door.checkInTicket.mockResolvedValue({
      ok: false,
      reason: 'wrong_event',
      message: 'Este ingresso é de outro evento: Photocard Trading (20/09). Não vale para hoje.',
    })
    const user = userEvent.setup()
    renderPDV()

    await user.click(screen.getByRole('button', { name: /Portaria/ }))
    await user.type(await screen.findByLabelText('Código do ingresso'), 'T-1')
    await user.click(screen.getByRole('button', { name: 'Validar' }))

    expect(await screen.findByText('ENTRADA NEGADA')).toBeInTheDocument()
    expect(screen.getByText(/de outro evento/)).toBeInTheDocument()
  })

  it('sem evento publicado, avisa em vez de mostrar números de um evento velho', async () => {
    door.getActiveEvent.mockResolvedValue({ ...EVENT, startsAt: '2020-01-01T14:00:00-03:00', endsAt: '2020-01-01T18:00:00-03:00' })
    const user = userEvent.setup()
    renderPDV()

    await user.click(screen.getByRole('button', { name: /Portaria/ }))

    expect(await screen.findByText(/Nenhum evento publicado no momento/)).toBeInTheDocument()
    expect(door.getEventDoorStats).not.toHaveBeenCalled()
  })
})

