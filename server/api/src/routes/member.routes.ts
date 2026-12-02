import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { cpfLookupLimiter, defaultLimiter, publicLookupLimiter } from '../middleware/rate-limit.js';
import { z } from 'zod';
import * as memberService from '../services/member.service.js';
import * as paymentService from '../services/payment.service.js';
import * as logService from '../services/log.service.js';
import { query } from '../config/database.js';
import { isValidCPF } from '../utils/cpf.js';
import { parseBrazilianPhone } from '../utils/pagarme.js';
import { CLUB_PLAN_PAYMENT_TYPE, MEMBER_SHOP_DISCOUNT } from '../types/index.js';
import { checkCardToken, issueCardToken } from '../utils/card-token.js';
import { isExpiryCurrent } from '../utils/club-date.js';

export const memberRouter = Router();

const MEMBER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Is this CPF already a member? Asked by the signup form, which only reaches the
// CPF step after the account exists — so it needs a session. Open to anyone, it
// told a stranger whether a given CPF belongs to a member.
// Returns only { exists: boolean } and keeps its own rate limiter.
memberRouter.get('/cpf-exists/:cpf', authenticate, cpfLookupLimiter, async (req, res, next) => {
  try {
    const cpf = (req.params.cpf as string).replace(/\D/g, '');
    if (cpf.length !== 11 || !isValidCPF(cpf)) {
      res.status(400).json({ error: 'CPF inválido' });
      return;
    }
    const member = await memberService.getMemberByCpf(cpf);
    res.json({ exists: member !== null });
  } catch (err) {
    next(err);
  }
});

// Public card check: phone-camera scan of the membership QR.
// Returns only what a physical card would show — never CPF, email or user id.
// Status always comes from the database; `token` says whether the QR was opened
// on the member's phone just now ('valid') or is old/printed/forged. Cards
// printed before tokens existed come back 'missing' and still verify.
memberRouter.get('/verify/:id', publicLookupLimiter, async (req, res, next) => {
  try {
    const id = String(req.params.id || '');
    if (!MEMBER_ID_RE.test(id)) {
      res.status(400).json({ error: 'Identificador inválido' });
      return;
    }
    const member = await memberService.getMemberById(id);
    if (!member) {
      res.status(404).json({ error: 'Carteirinha não encontrada' });
      return;
    }
    // The expiry day itself counts, until 23:59:59 in Rio.
    const isCurrent = member.status === 'active' && isExpiryCurrent(member.expiryDate);
    res.json({
      fullName: member.fullName,
      status: member.status,
      expiryDate: member.expiryDate,
      isCurrent,
      discountPercent: Math.round(MEMBER_SHOP_DISCOUNT * 100),
      planName: 'Clube GeekPop & Toys',
      token: checkCardToken(id, req.query.t),
    });
  } catch (err) {
    next(err);
  }
});

memberRouter.use(authenticate);

// Optional, but a filled phone must be one Pagar.me takes: a short one was
// stored and then dropped by parseBrazilianPhone at checkout (qa 30/11/2026).
const optionalPhone = z
  .string()
  .optional()
  .refine((v) => !v || parseBrazilianPhone(v) !== null, 'Telefone inválido');

const createMemberSchema = z.object({
  cpf: z.string().length(11).refine(isValidCPF, { message: 'CPF inválido' }),
  fullName: z.string().min(3).max(200),
  email: z.string().email(),
  phone: optionalPhone,
  plan: z.enum(['club']).default('club'),
  paymentType: z.enum(['monthly', 'annual']).default(CLUB_PLAN_PAYMENT_TYPE),
});

const updateMemberSchema = z.object({
  fullName: z.string().min(3).max(200).optional(),
  // Admins fix wrong emails and CPFs; the service refuses both when the editor
  // is the member themselves, since an email change requires verification.
  email: z.string().email().optional(),
  cpf: z.string().length(11).refine(isValidCPF, { message: 'CPF inválido' }).optional(),
  phone: optionalPhone,
  photoUrl: z.string().optional(),
  plan: z.enum(['club']).optional(),
  status: z.enum(['active', 'pending', 'inactive', 'expired']).optional(),
  paymentType: z.enum(['monthly', 'annual']).optional(),
  startDate: z.string().optional(),
  expiryDate: z.string().optional(),
  pendingPayment: z.any().optional(),
  subscriptionId: z.string().nullable().optional(),
  subscriptionStatus: z.string().nullable().optional(),
  autoRenewal: z.boolean().optional(),
  activatedAt: z.string().nullable().optional(),
  activatedByPayment: z.string().nullable().optional(),
}).strict();

// Validated query schema for member list
const listQuerySchema = z.object({
  status: z.enum(['active', 'pending', 'inactive', 'expired']).optional(),
  plan: z.enum(['club']).optional(),
  paymentType: z.enum(['monthly', 'annual']).optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sort: z.enum(['created_at', 'full_name', 'expiry_date']).default('created_at'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

// GET /members — list all (admin/seller). Supports server-side filtering, search, sort, pagination.
memberRouter.get('/', requireRole('admin', 'seller'), defaultLimiter, async (req, res, next) => {
  try {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parâmetros de consulta inválidos', details: parsed.error.flatten().fieldErrors });
      return;
    }
    const result = await memberService.listMembers(parsed.data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /members/me — own member profile
memberRouter.get('/me', async (req, res, next) => {
  try {
    const member = await memberService.getMemberByUserId(req.user!.userId);
    if (!member) {
      res.status(404).json({ error: 'Membro não encontrado' });
      return;
    }
    res.json(member);
  } catch (err) {
    next(err);
  }
});

// GET /members/me/card-token — short-lived token for the owner's QR
memberRouter.get('/me/card-token', async (req, res, next) => {
  try {
    const member = await memberService.getMemberByUserId(req.user!.userId);
    if (!member) {
      res.status(404).json({ error: 'Membro não encontrado' });
      return;
    }
    res.set('Cache-Control', 'no-store');
    res.json({ memberId: member.id, ...issueCardToken(member.id) });
  } catch (err) {
    next(err);
  }
});

// GET /members/me/activity — the owner's own timeline (no details, no staff data)
memberRouter.get('/me/activity', async (req, res, next) => {
  try {
    const member = await memberService.getMemberByUserId(req.user!.userId);
    if (!member) {
      res.status(404).json({ error: 'Membro não encontrado' });
      return;
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    res.json(await logService.getMemberActivity(member.id, limit));
  } catch (err) {
    next(err);
  }
});

// GET /members/count
memberRouter.get('/count', requireRole('admin', 'seller'), async (_req, res, next) => {
  try {
    const count = await memberService.getMembersCount();
    res.json({ count });
  } catch (err) {
    next(err);
  }
});

// GET /members/by-cpf/:cpf
memberRouter.get('/by-cpf/:cpf', requireRole('admin', 'seller'), async (req, res, next) => {
  try {
    const member = await memberService.getMemberByCpf(req.params.cpf as string);
    if (!member) {
      res.status(404).json({ error: 'Membro não encontrado' });
      return;
    }
    res.json(member);
  } catch (err) {
    next(err);
  }
});

// GET /members/:id
memberRouter.get('/:id', async (req, res, next) => {
  try {
    const member = await memberService.getMemberById(req.params.id as string);
    if (!member) {
      res.status(404).json({ error: 'Membro não encontrado' });
      return;
    }
    // Members can only see their own profile
    if (req.user!.role === 'member' && member.userId !== req.user!.userId) {
      res.status(403).json({ error: 'Acesso negado' });
      return;
    }
    res.json(member);
  } catch (err) {
    next(err);
  }
});

// GET /members/:id/payments — admin/seller only
memberRouter.get('/:id/payments', requireRole('admin', 'seller'), async (req, res, next) => {
  try {
    const result = await paymentService.getPayments({ memberId: req.params.id as string, limit: 50 });
    res.json(result);
  } catch (err) { next(err); }
});

// GET /members/:id/subscription — admin/seller only
memberRouter.get('/:id/subscription', requireRole('admin', 'seller'), async (req, res, next) => {
  try {
    const result = await query(
      'SELECT * FROM subscriptions WHERE member_id = $1 ORDER BY created_at DESC LIMIT 1',
      [req.params.id]
    );
    res.json(result.rows[0] || null);
  } catch (err) { next(err); }
});

// POST /members — self-register (member → own user_id) or admin/seller creates third-party member
// (creates a login user for the email, never binds to the admin's user_id).
memberRouter.post('/', validate(createMemberSchema), async (req, res, next) => {
  try {
    const role = req.user!.role;
    if (role === 'member') {
      const member = await memberService.createMember(req.user!.userId, req.body);
      res.status(201).json(member);
      return;
    }
    if (role === 'admin' || role === 'seller') {
      const member = await memberService.createMemberByStaff(req.body, req.user!.userId);
      res.status(201).json(member);
      return;
    }
    res.status(403).json({ error: 'Acesso negado', code: 'FORBIDDEN' });
  } catch (err) {
    next(err);
  }
});

// PATCH /members/:id — update
// Members can patch their own record (self-editable fields only — enforced in service)
// Admins/sellers can patch any record (full field set)
memberRouter.patch('/:id', validate(updateMemberSchema), async (req, res, next) => {
  try {
    const existing = await memberService.getMemberById(req.params.id as string);
    if (!existing) {
      res.status(404).json({ error: 'Membro não encontrado', code: 'MEMBER_NOT_FOUND' });
      return;
    }

    // Authorization:
    // - admin/seller: full access
    // - member: only own record
    // - other roles: forbidden
    if (req.user!.role === 'member') {
      if (existing.userId !== req.user!.userId) {
        res.status(403).json({ error: 'Acesso negado', code: 'FORBIDDEN' });
        return;
      }
    } else if (!['admin', 'seller'].includes(req.user!.role)) {
      res.status(403).json({ error: 'Acesso negado', code: 'FORBIDDEN' });
      return;
    }

    const updated = await memberService.updateMember(req.params.id as string, req.body, req.user!.role, req.user!.userId);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});
