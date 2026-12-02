import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { logger } from '../lib/logger'
import { normalizeCPF } from '../lib/sanitize'
import { validateEmail } from '../lib/email-validation'
import { createMember, isCPFRegistered } from '../lib/members'
import { getMemberByUserId } from '../lib/members'
import { getMemberContract } from '../lib/contract-storage'
import { readRegisterDraft, saveRegisterDraft, clearRegisterDraft } from '../lib/register-draft'
import { CLUB_PLAN, CURRENT_PAYMENT_TYPE, paymentTypeLabel, type PlanType, type PaymentType, type ContractData } from '../types'
import { formatCurrency } from '../lib/utils'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowLeft, Loader2, AlertTriangle } from 'lucide-react'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent } from '../components/ui/card'
import { SectionErrorBoundary } from '../components/ui/section-error-boundary'

// Registration step components
import { RegistrationStepper } from '../components/registration/RegistrationStepper'
import { StepAccount } from '../components/registration/StepAccount'
import { StepPersonalData } from '../components/registration/StepPersonalData'
import { StepContract } from '../components/registration/StepContract'
import { StepPayment } from '../components/registration/StepPayment'

// ─── Constants ──────────────────────────────────────────────────────────────
const DRAFT_SAVE_DELAY_MS = 2000

export default function Register() {
  const navigate = useNavigate()
  const { signUp, signInWithGoogle, user, emailVerified } = useAuth()

  // ─── State ──────────────────────────────────────────────────────────────────
  // 3 steps: 1=account+data, 2=contract, 3=payment
  // Email verification happens AFTER payment (in dashboard), not during signup.
  const [step, setStep] = useState(1)
  const [loading, setLoading] = useState(false)
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set())

  // Sub-step within step 1: 'account' (email+password) or 'data' (name, CPF, phone)
  const [accountCreated, setAccountCreated] = useState(false)

  // Member data accumulated across steps
  const [memberData, setMemberData] = useState({
    email: '',
    fullName: '',
    cpf: '',
    phone: '',
    memberId: '',
  })

  // Single plan. Legacy query params are ignored.
  const selectedPlan: PlanType = 'club'
  const paymentType: PaymentType = CURRENT_PAYMENT_TYPE

  // Flow flags
  const [accountAlreadyExists, setAccountAlreadyExists] = useState(false)
  const [initialCheckDone, setInitialCheckDone] = useState(false)

  // Draft state
  const [showDraftPrompt, setShowDraftPrompt] = useState(false)
  const showDraftPromptRef = useRef(false)
  const draftCheckedRef = useRef(false)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Remounts StepPersonalData so a restored draft fills the form
  // (useForm reads defaultValues only on mount).
  const [draftVersion, setDraftVersion] = useState(0)

  // Double-submit guard
  const isSubmittingRef = useRef(false)

  const plan = CLUB_PLAN
  const price = plan.price

  // ─── Check for returning user ─────────────────────────────────────────────
  useEffect(() => {
    if (initialCheckDone || !user) return

    async function checkExistingMember() {
      try {
        const member = await getMemberByUserId(user!.id)
        if (member) {
          setMemberData({
            email: member.email,
            fullName: member.fullName,
            cpf: member.cpf,
            phone: member.phone || '',
            memberId: member.id,
          })

          if (member.status === 'active') {
            navigate('/membro', { replace: true })
            return
          }

          const contract = await getMemberContract(member.id)
          if (contract) {
            completeStep(1); completeStep(2)
            setStep(3) // Go to payment
          } else {
            completeStep(1)
            setStep(2) // Go to contract
          }
        } else if (user) {
          setMemberData(prev => ({ ...prev, email: user.email }))
          setAccountAlreadyExists(true)
          setAccountCreated(true) // Skip to personal data sub-step
        }
      } catch (err) {
        logger.debug('No existing member found:', err)
        if (user) {
          setMemberData(prev => ({ ...prev, email: user.email }))
          setAccountAlreadyExists(true)
          setAccountCreated(true)
        }
      } finally {
        setInitialCheckDone(true)
      }
    }

    checkExistingMember()
  }, [user, emailVerified, initialCheckDone, navigate])

  // ─── Draft auto-save ──────────────────────────────────────────────────────
  // Saved from the form as it is typed (name and phone only, see
  // lib/register-draft.ts). memberData is filled only after the member is
  // created, so saving from it never stored anything (qa 30/11/2026).
  function setDraftPrompt(show: boolean) {
    showDraftPromptRef.current = show
    setShowDraftPrompt(show)
  }

  function cancelDraftSave() {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = null
  }

  useEffect(() => {
    if (draftCheckedRef.current) return
    draftCheckedRef.current = true
    if (readRegisterDraft()) setDraftPrompt(true)
  }, [])

  useEffect(() => () => {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
  }, [])

  const handleDraftChange = useCallback((values: { fullName: string; phone: string }) => {
    // While the prompt is open, the stored draft is still the person's choice.
    if (showDraftPromptRef.current) return
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null
      saveRegisterDraft(values)
    }, DRAFT_SAVE_DELAY_MS)
  }, [])

  // ─── Helpers ──────────────────────────────────────────────────────────────
  function completeStep(n: number) {
    setCompletedSteps(prev => new Set(prev).add(n))
  }

  function loadDraft() {
    const draft = readRegisterDraft()
    if (draft) {
      setMemberData(prev => ({ ...prev, fullName: draft.fullName, phone: draft.phone }))
      setDraftVersion(v => v + 1)
      toast.success('Cadastro em andamento restaurado.')
    }
    setDraftPrompt(false)
  }

  function discardDraft() {
    cancelDraftSave()
    clearRegisterDraft()
    setDraftPrompt(false)
    toast.info('Formulário limpo.')
  }

  // ─── Step 1a: Account creation ────────────────────────────────────────────

  const handleAccountCreated = useCallback(async (data: { email: string; password: string; turnstileToken?: string }) => {
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    setLoading(true)

    try {
      toast.loading('Validando email...', { id: 'reg-progress' })
      const emailResult = await validateEmail(data.email)
      if (!emailResult.valid) {
        toast.error(emailResult.error || 'Email inválido', { id: 'reg-progress' })
        return
      }

      toast.loading('Criando sua conta...', { id: 'reg-progress' })
      const result = await signUp(data.email, data.password, data.turnstileToken)
      if (!result.success) {
        // Use error code (stable) instead of comparing translated error strings
        if (result.code === 'EMAIL_ALREADY_EXISTS') {
          toast.error('Este email já está cadastrado.', {
            id: 'reg-progress',
            duration: 8000,
            description: 'Se você esqueceu a senha, use "Esqueci minha senha" na tela de login.',
            action: {
              label: 'Fazer login',
              onClick: () => navigate(`/login?email=${encodeURIComponent(data.email)}`),
            },
          })
        } else {
          toast.error(result.error || 'Erro ao criar conta', { id: 'reg-progress' })
        }
        return
      }

      setMemberData(prev => ({ ...prev, email: data.email }))
      setAccountCreated(true)
      toast.success('Conta criada! Agora preencha seus dados.', { id: 'reg-progress' })

      // Backend register() already sends verification email — no need to call again.
      // Calling sendVerificationEmail() here would duplicate the email AND waste a rate-limit token.
    } catch (error) {
      logger.error('Error creating account:', error)
      toast.error('Erro ao criar conta. Verifique sua conexão.', { id: 'reg-progress' })
    } finally {
      setLoading(false)
      isSubmittingRef.current = false
    }
  }, [signUp, navigate])

  const handleGoogleSuccess = useCallback((data: Record<string, unknown>) => {
    // The Google button hands back a loose object while `signInWithGoogle`
    // expects a session. The cast is explicit so a mismatch surfaces here.
    const result = signInWithGoogle(data as unknown as Parameters<typeof signInWithGoogle>[0])
    if (result.success) {
      if (result.isNewUser) {
        setMemberData(prev => ({
          ...prev,
          fullName: result.googleName || '',
          email: (data.user as Record<string, unknown>)?.email as string || '',
        }))
        setAccountCreated(true)
        toast.success('Conta Google conectada! Complete seus dados.')
        toast.info('Dica: você pode criar uma senha para login sem Google em "Esqueci minha senha" a qualquer momento.', {
          duration: 8000,
        })
      } else {
        toast.success('Bem-vindo de volta!')
        navigate('/membro')
      }
    } else {
      toast.error(result.error || 'Erro ao autenticar com Google')
    }
  }, [signInWithGoogle, navigate])

  // ─── Step 1b: Personal data → create member ──────────────────────────────

  const handlePersonalDataComplete = useCallback(async (data: {
    fullName: string; cpf: string; phone: string
  }) => {
    if (isSubmittingRef.current) return
    isSubmittingRef.current = true
    setLoading(true)

    try {
      toast.loading('Verificando CPF...', { id: 'reg-progress' })
      let isRegistered: boolean
      try {
        isRegistered = await Promise.race([
          isCPFRegistered(normalizeCPF(data.cpf)),
          new Promise<boolean>((_, reject) => setTimeout(() => reject('timeout'), 5000)),
        ]) as boolean
      } catch {
        toast.error('Não foi possível verificar o CPF. Tente novamente.', { id: 'reg-progress' })
        return
      }

      if (isRegistered) {
        toast.error('Este CPF já está cadastrado', { id: 'reg-progress' })
        return
      }

      toast.loading('Salvando dados...', { id: 'reg-progress' })
      const userId = user?.id || ''
      const memberEmail = memberData.email || user?.email || ''
      if (!memberEmail) {
        toast.error('Email não encontrado. Volte e crie sua conta novamente.', { id: 'reg-progress' })
        return
      }

      let member = null
      let lastError = null

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          member = await Promise.race([
            createMember(userId, {
              fullName: data.fullName,
              email: memberEmail,
              cpf: normalizeCPF(data.cpf),
              phone: data.phone,
              plan: selectedPlan,
              paymentType,
            }),
            new Promise<null>((_, reject) => setTimeout(() => reject('timeout'), 5000)),
          ])
          if (member) break
        } catch (err) {
          lastError = err
          logger.warn(`Member creation attempt ${attempt}/3 failed:`, err)
          if (attempt < 3) await new Promise(r => setTimeout(r, 1000 * attempt))
        }
      }

      if (member) {
        setMemberData(prev => ({
          ...prev,
          fullName: data.fullName,
          cpf: data.cpf,
          phone: data.phone,
          memberId: member!.id,
        }))
        cancelDraftSave()
        clearRegisterDraft()
        toast.success('Dados salvos!', { id: 'reg-progress' })
        completeStep(1)
        setStep(2) // Go to contract
      } else {
        logger.error('All member creation attempts failed:', lastError)
        toast.error('Erro ao criar seu cadastro. Por favor, tente novamente.', {
          id: 'reg-progress',
          duration: 8000,
        })
      }
    } catch (error) {
      logger.error('Error in personal data step:', error)
      toast.error('Erro ao salvar dados. Verifique sua conexão.', { id: 'reg-progress' })
    } finally {
      setLoading(false)
      isSubmittingRef.current = false
    }
  }, [user, memberData.email, selectedPlan, paymentType])

  // ─── Step 2: Contract signed ─────────────────────────────────────────────

  const handleContractSigned = useCallback((_contractData: ContractData) => {
    completeStep(2)
    setStep(3)
    toast.success('Contrato assinado! Finalizando pagamento...')
  }, [])

  // ─── Step 3: Payment success ─────────────────────────────────────────────

  const handlePaymentSuccess = useCallback(() => {
    toast.success('Pagamento recebido! Redirecionando...', { duration: 3000 })
    navigate('/membro')
  }, [navigate])

  // ─── Loading state ───────────────────────────────────────────────────────
  if (user && !initialCheckDone) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">Carregando...</p>
        </div>
      </div>
    )
  }

  // ─── Step titles ─────────────────────────────────────────────────────────
  const stepTitle = step === 1
    ? (accountCreated ? 'Seus Dados' : 'Criar Conta')
    : step === 2 ? 'Contrato' : 'Pagamento'

  const stepSubtitle = step === 1
    ? (accountCreated ? 'Preencha seus dados pessoais' : 'Crie sua conta para começar')
    : step === 2 ? 'Leia e assine o contrato de adesão'
    : 'Finalize o pagamento para ativar'

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-background py-6 sm:py-8 px-4">
      <motion.div
        className="max-w-lg mx-auto"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        {/* Header */}
        <div className="text-center mb-6">
          <Link to="/assinar" className="inline-flex items-center text-muted-foreground hover:text-foreground mb-4">
            <ArrowLeft className="h-4 w-4" />
            Voltar para planos
          </Link>
          <div className="mb-4">
            <img src="/logo-vip-640.webp" width={640} height={640} alt="Clube GeekPop & Toys" className="w-48 sm:w-56 h-auto mx-auto" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-foreground">
            {stepTitle}
          </h1>
          <p className="text-muted-foreground mt-2">{stepSubtitle}</p>
        </div>

        {/* Stepper — 3 steps */}
        <div className="mb-6">
          <RegistrationStepper currentStep={step} completedSteps={completedSteps} />
        </div>

        {/* Plan Summary */}
        <Card className="mb-6 border-primary/20 bg-primary/5">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Badge variant="club">
                {plan.name}
              </Badge>
              <span className="text-sm text-muted-foreground">
                {paymentTypeLabel(paymentType)}
              </span>
            </div>
            <span className="text-lg font-bold">{formatCurrency(price)}</span>
          </CardContent>
        </Card>

        {/* Draft prompt */}
        {showDraftPrompt && step === 1 && (
          <Card className="mb-4 border-yellow-500/50 bg-yellow-500/10">
            <CardContent className="p-4">
              <p className="text-sm font-medium mb-2">Encontramos um cadastro em andamento. Deseja continuar?</p>
              <div className="flex gap-2">
                <button className="px-3 py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90" onClick={loadDraft}>
                  Sim, continuar
                </button>
                <button className="px-3 py-1.5 text-sm font-medium rounded-md border border-border hover:bg-muted" onClick={discardDraft}>
                  Não, começar novo
                </button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Step 1: Account + Personal Data */}
        {step === 1 && !accountCreated && (
          <StepAccount
            onNext={handleAccountCreated}
            onGoogleSuccess={handleGoogleSuccess}
            loading={loading}
            defaultEmail={memberData.email}
          />
        )}

        {step === 1 && accountCreated && (
          <StepPersonalData
            key={draftVersion}
            onNext={handlePersonalDataComplete}
            onDraftChange={handleDraftChange}
            onBack={() => {
              if (accountAlreadyExists) {
                toast.info('Sua conta já existe. Complete os dados abaixo.')
              } else {
                setAccountCreated(false)
              }
            }}
            loading={loading}
            defaultValues={{
              fullName: memberData.fullName,
              cpf: memberData.cpf,
              phone: memberData.phone,
            }}
          />
        )}

        {/* Step 2: Contract */}
        {step === 2 && memberData.memberId && (
          <SectionErrorBoundary fallbackMessage="Erro ao carregar o contrato. Tente recarregar a página.">
            <StepContract
              memberId={memberData.memberId}
              memberName={memberData.fullName}
              memberCPF={memberData.cpf}
              memberEmail={memberData.email}
              memberPhone={memberData.phone}
              plan={selectedPlan}
              paymentType={paymentType}
              onSigned={handleContractSigned}
              onBack={() => setStep(1)}
            />
          </SectionErrorBoundary>
        )}

        {/* Step 2: Missing member data fallback */}
        {step === 2 && !memberData.memberId && (
          <Card className="border-red-500/50 bg-red-500/10">
            <CardContent className="p-6 text-center space-y-3">
              <AlertTriangle className="h-8 w-8 text-red-500 mx-auto" />
              <p className="text-sm font-medium">Dados do membro não encontrados.</p>
              <p className="text-xs text-muted-foreground">Por favor, volte e preencha seus dados novamente.</p>
              <Button variant="outline" onClick={() => { setStep(1); setAccountCreated(true) }}>
                <ArrowLeft className="h-4 w-4" /> Voltar para dados
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Step 3: Payment */}
        {step === 3 && (
          <StepPayment
            plan={selectedPlan}
            paymentType={paymentType}
            memberId={memberData.memberId}
            memberEmail={memberData.email}
            memberName={memberData.fullName}
            onSuccess={handlePaymentSuccess}
            onBack={() => setStep(2)}
          />
        )}

        {/* Footer links */}
        <p className="text-center text-muted-foreground mt-8 text-sm">
          Já tem uma conta? <Link to="/login" className="text-primary hover:underline font-medium">Fazer Login</Link>
        </p>

        <div className="mt-8 flex justify-center gap-4 text-xs text-muted-foreground/60">
          <Link to="/termos" className="hover:text-foreground hover:underline">Termos de Uso</Link>
          <span>•</span>
          <Link to="/privacidade" className="hover:text-foreground hover:underline">Privacidade</Link>
        </div>
      </motion.div>
    </div>
  )
}
