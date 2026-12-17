import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, badRequest, notFound, conflict } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializePayment } from "../lib/serialize.js";
import { todayISO, toISODate } from "../lib/dates.js";
import {
  defaultBillingMonthFor,
  findOverlappingPayment,
  getBillingStartMonth,
  isValidMonthKey,
  lockMemberBilling,
  monthIndex,
  monthLabel,
  paymentBillingMonth,
  paymentCoveredMonths,
  periodFromBillingMonth,
  syncAllMembersBilling,
  syncMemberBillingInTx,
} from "../lib/billing.js";

const router = Router();

const METHOD = ["MERCADO_PAGO", "TRANSFER", "CASH", "OTHER_WALLET"];
const STATUS = ["PAID", "PENDING", "PENDING_CONFIRMATION", "OVERDUE", "REJECTED"];
const BLOCKING_STATUSES = ["PAID", "PENDING", "PENDING_CONFIRMATION"];
const billingMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El período debe tener formato AAAA-MM");

const paidPaymentsSelect = {
  id: true,
  date: true,
  status: true,
  cycles: true,
  billingMonth: true,
  periodStart: true,
  periodEnd: true,
};

function overlapError(overlap) {
  const label = monthLabel(overlap.month) || "ese período";
  if (overlap.payment.status === "PAID") {
    return conflict(`Ya existe un pago confirmado para ${label}.`);
  }
  return conflict(
    `Ya existe un pago pendiente de confirmación para ${label}. Confirmalo o rechazalo antes de registrar otro.`,
  );
}

async function findActiveOverlap(tx, userId, billingMonth, cycles, excludeId = null) {
  const active = await tx.payment.findMany({
    where: {
      userId,
      status: { in: BLOCKING_STATUSES },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: {
      id: true,
      status: true,
      cycles: true,
      billingMonth: true,
      periodStart: true,
      date: true,
    },
  });
  return findOverlappingPayment(active, billingMonth, cycles, excludeId);
}

function validateBillingMonth(month, member, today, { allowBeforeStart = false } = {}) {
  if (!isValidMonthKey(month)) throw badRequest("El período a abonar no es válido");
  const startMonth = getBillingStartMonth(member, member.payments || [], today);
  if (!allowBeforeStart && monthIndex(month) < monthIndex(startMonth)) {
    throw badRequest("El período no puede ser anterior al alta del socio");
  }
}

async function getMemberForBilling(tx, userId) {
  return tx.user.findUnique({
    where: { id: userId },
    include: {
      plan: true,
      payments: { where: { status: "PAID" }, select: paidPaymentsSelect },
    },
  });
}

// ── Listar cobros (admin) con filtros por socio/DNI/fechas ──
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    await syncAllMembersBilling();
    const { memberId, status, from, to, dni, q } = req.query;

    const where = {};
    if (memberId) where.userId = Number(memberId);
    if (status && STATUS.includes(status)) where.status = status;
    if (from) where.date = { ...(where.date || {}), gte: toISODate(from) };
    if (to) where.date = { ...(where.date || {}), lte: toISODate(to) };
    if (dni || q) {
      where.user = {
        OR: [
          ...(dni ? [{ dni: { contains: dni, mode: "insensitive" } }] : []),
          ...(q ? [{ name: { contains: q, mode: "insensitive" } }] : []),
        ],
      };
    }

    const today = todayISO();
    const payments = await prisma.payment.findMany({
      where,
      include: { user: true },
      orderBy: [{ date: "desc" }, { id: "desc" }],
    });
    return res.json({ ok: true, data: payments.map((p) => serializePayment(p, today)) });
  }),
);

// ── Cobros del socio autenticado ────────────────────────────
router.get(
  "/mine",
  requireAuth,
  requireRole("MEMBER"),
  asyncHandler(async (req, res) => {
    const today = todayISO();
    await syncMemberBillingInTx(prisma, req.user.id, today);
    const payments = await prisma.payment.findMany({
      where: { userId: req.user.id },
      include: { user: true },
      orderBy: [{ date: "desc" }, { id: "desc" }],
    });
    return res.json({ ok: true, data: payments.map((p) => serializePayment(p, today)) });
  }),
);

// ── Registrar cobro (admin) ─────────────────────────────────
const createSchema = z.object({
  userId: z.number().int().positive(),
  amount: z.number().nonnegative().optional(),
  method: z.enum(METHOD),
  status: z.enum(STATUS).optional().default("PENDING_CONFIRMATION"),
  note: z.string().optional().nullable(),
  cycles: z.number().int().min(1).max(12).optional().default(1),
  date: z.string().optional(),
  billingMonth: billingMonthSchema.optional(),
});

router.post(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const today = todayISO();

    // Lectura previa (fuera del lock) para resolver el período por defecto.
    const pre = await getMemberForBilling(prisma, d.userId);
    if (!pre) throw notFound("Socio no encontrado");
    if (pre.role !== "MEMBER") throw badRequest("El usuario no es un socio");
    if (!pre.plan) throw badRequest("El socio no tiene un plan asignado");
    const requestedMonth = d.billingMonth || defaultBillingMonthFor(pre, pre.payments, today);

    const created = await prisma.$transaction(async (tx) => {
      await lockMemberBilling(tx, d.userId);
      const member = await getMemberForBilling(tx, d.userId);
      if (!member) throw notFound("Socio no encontrado");
      if (member.role !== "MEMBER") throw badRequest("El usuario no es un socio");
      if (!member.plan) throw badRequest("El socio no tiene un plan asignado");

      validateBillingMonth(requestedMonth, member, today);
      const overlap = await findActiveOverlap(tx, member.id, requestedMonth, d.cycles);
      if (overlap) throw overlapError(overlap);

      const period = periodFromBillingMonth(requestedMonth, d.cycles);
      const amount = d.amount ?? Number(member.plan.price) * d.cycles;
      const isPaid = d.status === "PAID";

      const payment = await tx.payment.create({
        data: {
          userId: member.id,
          amount,
          date: toISODate(d.date) || today,
          method: d.method,
          status: d.status,
          note: d.note?.trim() || null,
          cycles: d.cycles,
          billingMonth: requestedMonth,
          periodStart: period.start,
          periodEnd: period.end,
          credited: isPaid,
        },
      });

      if (isPaid) await syncMemberBillingInTx(tx, member.id, today);
      return tx.payment.findUnique({ where: { id: payment.id }, include: { user: true } });
    });

    return res.status(201).json({ ok: true, data: serializePayment(created, today) });
  }),
);

// ── Informar pago (socio) ───────────────────────────────────
const mineSchema = z.object({
  method: z.enum(METHOD),
  cycles: z.number().int().min(1).max(6).optional().default(1),
  note: z.string().optional().nullable(),
  billingMonth: billingMonthSchema.optional(),
});

router.post(
  "/mine",
  requireAuth,
  requireRole("MEMBER"),
  validate(mineSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const today = todayISO();

    const pre = await getMemberForBilling(prisma, req.user.id);
    if (!pre) throw notFound("Socio no encontrado");
    if (!pre.plan) throw badRequest("No tenés un plan asignado. Comunicate con administración.");
    const requestedMonth = d.billingMonth || defaultBillingMonthFor(pre, pre.payments, today);

    const created = await prisma.$transaction(async (tx) => {
      await lockMemberBilling(tx, req.user.id);
      const member = await getMemberForBilling(tx, req.user.id);
      if (!member || !member.plan) throw badRequest("No tenés un plan asignado");

      validateBillingMonth(requestedMonth, member, today);
      const overlap = await findActiveOverlap(tx, member.id, requestedMonth, d.cycles);
      if (overlap) throw overlapError(overlap);

      // Mercado Pago es simulado: se acredita al instante.
      // Efectivo / otra billetera: queda pendiente de confirmación del admin.
      const status = d.method === "MERCADO_PAGO" ? "PAID" : "PENDING_CONFIRMATION";
      const period = periodFromBillingMonth(requestedMonth, d.cycles);
      const amount = Number(member.plan.price) * d.cycles;

      const payment = await tx.payment.create({
        data: {
          userId: member.id,
          amount,
          date: today,
          method: d.method,
          status,
          note: d.note?.trim() || null,
          cycles: d.cycles,
          billingMonth: requestedMonth,
          periodStart: period.start,
          periodEnd: period.end,
          credited: status === "PAID",
        },
      });

      if (status === "PAID") await syncMemberBillingInTx(tx, member.id, today);
      return tx.payment.findUnique({ where: { id: payment.id }, include: { user: true } });
    });

    return res.status(201).json({ ok: true, data: serializePayment(created, today) });
  }),
);

// ── Editar cobro (admin) ────────────────────────────────────
const editSchema = z.object({
  amount: z.number().nonnegative().optional(),
  method: z.enum(METHOD).optional(),
  status: z.enum(STATUS).optional(),
  note: z.string().nullable().optional(),
  cycles: z.number().int().min(1).max(12).optional(),
  date: z.string().optional(),
  billingMonth: billingMonthSchema.optional(),
  planId: z.number().int().positive().optional(),
});

router.patch(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  validate(editSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = req.validated;
    const today = todayISO();

    const updated = await prisma.$transaction(async (tx) => {
      const pre = await tx.payment.findUnique({ where: { id } });
      if (!pre) throw notFound("Cobro no encontrado");
      await lockMemberBilling(tx, pre.userId);

      const payment = await tx.payment.findUnique({ where: { id } });
      if (!payment) throw notFound("Cobro no encontrado");
      const member = await getMemberForBilling(tx, payment.userId);
      if (!member) throw notFound("Socio no encontrado");

      const currentMonth = paymentBillingMonth(payment, today);
      const newMonth = d.billingMonth ?? currentMonth;
      const newCycles = d.cycles ?? payment.cycles;
      const newStatus = d.status ?? payment.status;
      validateBillingMonth(newMonth, member, today, {
        allowBeforeStart: newMonth === currentMonth,
      });

      if (BLOCKING_STATUSES.includes(newStatus)) {
        const overlap = await findActiveOverlap(tx, member.id, newMonth, newCycles, id);
        if (overlap) throw overlapError(overlap);
      }

      const period = periodFromBillingMonth(newMonth, newCycles);
      const data = {
        method: d.method ?? payment.method,
        status: newStatus,
        note: d.note !== undefined ? d.note?.trim() || null : payment.note,
        cycles: newCycles,
        date: d.date !== undefined ? toISODate(d.date) || payment.date : payment.date,
        billingMonth: newMonth,
        periodStart: period.start,
        periodEnd: period.end,
        credited: newStatus === "PAID",
      };

      // Cambio de plan: recalcula el importe (precio nuevo × cuotas).
      if (d.planId !== undefined && d.planId !== member.planId) {
        const plan = await tx.plan.findUnique({ where: { id: d.planId } });
        if (!plan) throw badRequest("Plan inválido");
        await tx.user.update({ where: { id: member.id }, data: { planId: plan.id } });
        data.amount = d.amount ?? Number(plan.price) * newCycles;
      } else if (d.amount !== undefined) {
        data.amount = d.amount;
      }

      await tx.payment.update({ where: { id }, data });
      await syncMemberBillingInTx(tx, member.id, today);
      return tx.payment.findUnique({ where: { id }, include: { user: true } });
    });

    return res.json({ ok: true, data: serializePayment(updated, today) });
  }),
);

// ── Confirmar pago pendiente (admin): acredita las cuotas ───
router.post(
  "/:id/confirm",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const today = todayISO();

    const fresh = await prisma.$transaction(async (tx) => {
      const pre = await tx.payment.findUnique({ where: { id } });
      if (!pre) throw notFound("Cobro no encontrado");
      await lockMemberBilling(tx, pre.userId);

      const payment = await tx.payment.findUnique({ where: { id }, include: { user: true } });
      if (!payment) throw notFound("Cobro no encontrado");
      if (!["PENDING_CONFIRMATION", "PENDING"].includes(payment.status)) {
        throw badRequest("Solo se pueden confirmar pagos pendientes");
      }

      const month = paymentBillingMonth(payment, today);
      const overlap = await findActiveOverlap(tx, payment.userId, month, payment.cycles, id);
      if (overlap) {
        if (overlap.payment.status === "PAID") throw overlapError(overlap);
        throw conflict(
          `Ya existe otro pago pendiente para ${monthLabel(overlap.month) || "ese período"}. Rechazalo antes de confirmar este.`,
        );
      }

      const period = periodFromBillingMonth(month, payment.cycles);
      await tx.payment.update({
        where: { id },
        data: {
          status: "PAID",
          billingMonth: month,
          periodStart: period.start,
          periodEnd: period.end,
          credited: true,
        },
      });
      await syncMemberBillingInTx(tx, payment.userId, today);
      return tx.payment.findUnique({ where: { id }, include: { user: true } });
    });

    return res.json({ ok: true, data: serializePayment(fresh, today) });
  }),
);

// ── Rechazar pago (admin): queda en el historial, no cancela deuda ──
router.post(
  "/:id/reject",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const today = todayISO();

    const updated = await prisma.$transaction(async (tx) => {
      const pre = await tx.payment.findUnique({ where: { id } });
      if (!pre) throw notFound("Cobro no encontrado");
      await lockMemberBilling(tx, pre.userId);
      const payment = await tx.payment.findUnique({ where: { id } });
      if (!payment) throw notFound("Cobro no encontrado");
      if (payment.status === "PAID") {
        throw badRequest("No se puede rechazar un pago ya confirmado. Editalo si necesitás corregirlo.");
      }
      await tx.payment.update({
        where: { id },
        data: { status: "REJECTED", credited: false },
      });
      await syncMemberBillingInTx(tx, payment.userId, today);
      return tx.payment.findUnique({ where: { id }, include: { user: true } });
    });

    return res.json({ ok: true, data: serializePayment(updated, today) });
  }),
);

export default router;
