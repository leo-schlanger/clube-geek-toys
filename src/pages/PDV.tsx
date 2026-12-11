import { useState } from 'react'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { useAuth } from '../contexts/AuthContext'
import { logger } from '../lib/logger'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card'
import { Badge } from '../components/ui/badge'
import { Loading } from '../components/ui/loading'
import { QRScanner } from '../components/QRScanner'
import { CLUB_PLAN, type Member } from '../types'
import { formatCPF, getStatusLabel, validateCPF } from '../lib/utils'
import {
  getMemberByCPF,
  getMemberById,
  isMemberActive,
  verifyMemberCard,
  type CardTokenCheck,
} from '../lib/members'
import { parseMemberVerifyUrl } from '../lib/subdomain'
import { formatCivilDate, isExpiryCurrent } from '../lib/club-date'
import { PDVDoor } from '../components/PDVDoor'
import { OldQrWarning } from '../components/OldQrWarning'

// Validation schema for the member QR code
const qrCodeSchema = z.object({
  cpf: z.string().min(11).max(14),
  id: z.string().optional(),
  plan: z.string().optional(),
  status: z.string().optional(),
  expiry: z.string().optional(),
  v: z.number().optional(),
})
import {
  Camera,
  Search,
  CheckCircle,
  XCircle,
  AlertTriangle,
  User,
  RefreshCw,
  LogOut,
  Ticket,
  ArrowLeft,
} from 'lucide-react'
import { ThemeToggle } from '../components/ThemeToggle'

interface VerificationResult {
  member: Member | null
  isValid: boolean
  message: string
  /** Anti-print check of a scanned QR; absent for a CPF search. */
  qrToken?: CardTokenCheck
}

export default function PDV() {
  const { signOut, role } = useAuth()
  const [mode, setMode] = useState<'scanner' | 'search' | 'door'>('search')
  const [showScanner, setShowScanner] = useState(false)
  const [cpfSearch, setCpfSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<VerificationResult | null>(null)

  /**
   * Handle QR Code scan
   * Validates QR data with Zod schema before processing
   */
  async function handleQRScan(data: string) {
    setShowScanner(false)
    setLoading(true)
    setResult(null)

    try {
      const card = parseMemberVerifyUrl(data)
      if (card) {
        await verifyMemberById(card.id, card.token)
        return
      }

      const parsed = JSON.parse(data)
      const qrData = qrCodeSchema.parse(parsed)

      // The pre-URL JSON QR never carried a token: it is a static image.
      await verifyMember(qrData.cpf, 'missing')
    } catch (error) {
      // Separate validation errors from everything else
      if (error instanceof z.ZodError) {
        setResult({
          member: null,
          isValid: false,
          message: 'QR Code com formato inválido',
        })
      } else if (error instanceof SyntaxError) {
        setResult({
          member: null,
          isValid: false,
          message: 'QR Code não reconhecido',
        })
      } else {
        setResult({
          member: null,
          isValid: false,
          message: 'Erro ao processar QR Code',
        })
      }
    } finally {
      setLoading(false)
    }
  }

  /**
   * Handle CPF search
   */
  async function handleCPFSearch(e: React.FormEvent) {
    e.preventDefault()
    if (!cpfSearch.trim()) return

    setLoading(true)
    setResult(null)

    try {
      const cleanCPF = cpfSearch.replace(/\D/g, '')
      await verifyMember(cleanCPF)
    } catch (error) {
      logger.error('Error searching CPF:', error)
      setResult({
        member: null,
        isValid: false,
        message: 'Erro ao buscar membro',
      })
    } finally {
      setLoading(false)
    }
  }

  function applyVerification(member: Member, qrToken?: CardTokenCheck) {
    const isActive = isMemberActive(member)
    const isExpired = !isExpiryCurrent(member.expiryDate)

    setResult({
      member,
      isValid: isActive,
      message: isActive
        ? 'EM DIA — pode aplicar o desconto!'
        : isExpired
          ? 'NÃO ESTÁ EM DIA — assinatura expirada'
          : 'NÃO ESTÁ EM DIA — assinatura pendente',
      qrToken,
    })
  }

  async function verifyMemberById(id: string, token: string | null) {
    // Same public check as /verificar, only for its token verdict. A failure
    // there leaves the verdict unknown, never blocks the lookup.
    const [member, card] = await Promise.all([
      getMemberById(id),
      verifyMemberCard(id, token).catch((error) => {
        logger.warn('Card token check failed:', error)
        return null
      }),
    ])
    if (!member) {
      setResult({
        member: null,
        isValid: false,
        message: 'Carteirinha não encontrada no sistema',
      })
      return
    }
    applyVerification(member, card?.token)
  }

  /**
   * Verify member by CPF
   */
  async function verifyMember(cpf: string, qrToken?: CardTokenCheck) {
    // A mistyped CPF used to go to the server and come back "não encontrado",
    // which reads as "not a member" to the person at the counter.
    if (!validateCPF(cpf)) {
      setResult({ member: null, isValid: false, message: 'CPF inválido — confira os números digitados' })
      return
    }
    try {
      const member = await getMemberByCPF(cpf)

      if (!member) {
        setResult({
          member: null,
          isValid: false,
          message: 'CPF não encontrado no sistema',
        })
        return
      }

      applyVerification(member, qrToken)
    } catch (error) {
      logger.error('Error verifying member:', error)
      setResult({
        member: null,
        isValid: false,
        message: 'Erro ao verificar membro',
      })
    }
  }

  /**
   * Reset verification
   */
  function resetVerification() {
    setResult(null)
    setCpfSearch('')
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="glass border-b border-border">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/logo.jpg" alt="GeekPop & Toys" className="h-10 rounded" />
            <div>
              <h1 className="font-heading font-bold">PDV - Clube GeekPop & Toys</h1>
              <p className="text-xs text-muted-foreground">Verificação de membros e portaria</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {/* Admins open the PDV from the panel and had no way back but the URL. */}
            {role === 'admin' && (
              <Button asChild variant="outline" size="sm" aria-label="Voltar ao painel" className="h-10 gap-1 px-2 sm:px-3">
                <Link to="/admin">
                  <ArrowLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">Voltar ao painel</span>
                </Link>
              </Button>
            )}
            <ThemeToggle variant="icon" />
            <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair">
              <LogOut className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-8">
        {/* Mode Toggle */}
        <div className="mb-6 grid grid-cols-3 gap-2">
          <Button
            variant={mode === 'search' ? 'default' : 'outline'}
            onClick={() => { setMode('search'); setShowScanner(false); setResult(null) }}
            className="h-auto min-w-0 flex-col gap-1 px-1 py-2 text-xs sm:flex-row sm:gap-2 sm:text-sm"
          >
            <Search className="h-4 w-4" />
            Buscar CPF
          </Button>
          <Button
            variant={mode === 'scanner' ? 'default' : 'outline'}
            onClick={() => { setMode('scanner'); setShowScanner(true); setResult(null) }}
            className="h-auto min-w-0 flex-col gap-1 px-1 py-2 text-xs sm:flex-row sm:gap-2 sm:text-sm"
          >
            <Camera className="h-4 w-4" />
            Scanner QR
          </Button>
          <Button
            variant={mode === 'door' ? 'default' : 'outline'}
            onClick={() => { setMode('door'); setShowScanner(false); setResult(null) }}
            className="h-auto min-w-0 flex-col gap-1 px-1 py-2 text-xs sm:flex-row sm:gap-2 sm:text-sm"
          >
            <Ticket className="h-4 w-4" />
            Portaria
          </Button>
        </div>

        {mode === 'door' && <PDVDoor />}

        {/* Search Mode */}
        {mode === 'search' && (
          <Card className="mb-6">
            <CardHeader>
              <CardTitle>Buscar por CPF</CardTitle>
              <CardDescription>Digite o CPF do cliente para verificar a assinatura</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCPFSearch} className="flex gap-2">
                <Input
                  type="text"
                  placeholder="Digite o CPF..."
                  aria-label="CPF"
                  value={cpfSearch}
                  onChange={(e) => setCpfSearch(e.target.value)}
                  className="flex-1"
                  disabled={loading}
                />
                <Button type="submit" disabled={loading || !cpfSearch.trim()} aria-label="Buscar">
                  {loading ? <Loading size="sm" /> : <Search className="h-4 w-4" />}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Scanner Mode */}
        {mode === 'scanner' && showScanner && (
          <div className="mb-6">
            <QRScanner
              onScan={handleQRScan}
              onClose={() => { setShowScanner(false); setMode('search') }}
            />
          </div>
        )}

        {/* Loading */}
        {loading && (
          <Card className="mb-6">
            <CardContent className="py-12">
              <Loading size="lg" text="Verificando..." />
            </CardContent>
          </Card>
        )}

        {/* Result */}
        {result && !loading && (
          <Card
            className={`mb-6 border-2 ${result.isValid
              ? 'border-green-500 bg-green-50 dark:bg-green-900/20'
              : 'border-red-500 bg-red-50 dark:bg-red-900/20'
              }`}
          >
            <CardContent className="py-8">
              {result.member && <OldQrWarning token={result.qrToken} className="mb-6" />}

              {/* Status Icon */}
              <div className="flex justify-center mb-6">
                {result.isValid ? (
                  <div className="p-4 rounded-full bg-green-500 text-white">
                    <CheckCircle className="h-16 w-16" />
                  </div>
                ) : (
                  <div className="p-4 rounded-full bg-red-500 text-white">
                    <XCircle className="h-16 w-16" />
                  </div>
                )}
              </div>

              {/* Message */}
              <p
                className={`text-center text-xl font-bold mb-6 ${result.isValid ? 'text-green-700 dark:text-green-300' : 'text-red-700 dark:text-red-300'
                  }`}
              >
                {result.message}
              </p>

              {/* Member Info */}
              {result.member && (
                <div className="bg-card rounded-lg p-6 space-y-4">
                  <div className="flex items-center gap-4">
                    <div className="p-3 rounded-full bg-primary/10">
                      <User className="h-8 w-8 text-primary" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold">{result.member.fullName}</h3>
                      <p className="text-sm text-muted-foreground">{formatCPF(result.member.cpf)}</p>
                    </div>
                    <Badge variant="club" className="ml-auto">
                      {CLUB_PLAN.icon} {CLUB_PLAN.name}
                    </Badge>
                  </div>

                  <hr />

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-muted-foreground">Status</p>
                      <Badge variant={result.member.status === 'active' ? 'success' : 'destructive'}>
                        {getStatusLabel(result.member.status)}
                      </Badge>
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">Validade</p>
                      <p className="font-medium">
                        {formatCivilDate(result.member.expiryDate)}
                      </p>
                    </div>
                  </div>

                  {result.isValid && (
                    <>
                      <hr />
                      {/* Discount Highlight */}
                      <div className="flex flex-col items-center justify-center gap-2 p-6 bg-green-100 dark:bg-green-900/30 rounded-lg text-center">
                        <span className="text-4xl sm:text-5xl font-bold text-green-700 dark:text-green-500">
                          {CLUB_PLAN.discount}%
                        </span>
                        <p className="text-base sm:text-lg font-semibold text-green-700 dark:text-green-300">
                          de desconto em qualquer produto
                        </p>
                      </div>
                    </>
                  )}

                  {!result.isValid && (
                    <div className="flex items-center gap-2 p-4 bg-yellow-100 dark:bg-yellow-900/30 rounded-lg">
                      <AlertTriangle className="h-5 w-5 text-yellow-700 dark:text-yellow-600" />
                      <p className="text-sm text-yellow-700 dark:text-yellow-300">
                        Cliente precisa renovar a assinatura para usar o desconto
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Reset Button */}
              <div className="mt-6 text-center">
                <Button onClick={resetVerification} size="lg">
                  <RefreshCw className="h-4 w-4" />
                  Nova Verificação
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
