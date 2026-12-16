import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, badRequest, notFound } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializePayment } from "../lib/serialize.js";
import { todayISO, addDaysISO, toISODate } from "../lib/dates.js";
import { creditPaymentIfNeeded } from "../lib/billing.js";

const router = Router();

const METHOD = ["MERCADO_PAGO", "CASH", "OTHER_WALLET"];
const STATUS = ["PAID", "PENDING", "PENDING_CONFIRMATION", "OVERDUE", "REJECTED"];

// ── Listar cobros (admin) con filtros por socio/DNI/fechas ──
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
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

    const payments = await prisma.payment.findMany({
      where,
      include: { user: true },
      orderBy: [{ date: "desc" }, { id: "desc" }],
    });
    return res.json({ ok: true, data: payments.map(serializePayment) });
  }),
);

// ── Cobros del socio autenticado ────────────────────────────
router.get(
  "/mine",
  requireAuth,
  requireRole("MEMBER"),
  asyncHandler(async (req, res) => {
    const payments = await prisma.payment.findMany({
      where: { userId: req.user.id },
      include: { user: true },
      orderBy: [{ date: "desc" }, { id: "desc" }],
    });
    return res.json({ ok: true, data: payments.map(serializePayment) });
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
});

router.post(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const member = await prisma.user.findUnique({
      where: { id: d.userId },
      include: { plan: true },
    });
    if (!member) throw notFound("Socio no encontrado");
    if (member.role !== "MEMBER") throw badRequest("El usuario no es un socio");

    const plan = member.plan;
    const cycles = d.cycles;
    const amount = d.amount ?? (plan ? Number(plan.price) * cycles : 0);

    const payment = await prisma.payment.create({
      data: {
        userId: member.id,
        amount,
        date: toISODate(d.date) || todayISO(),
        method: d.method,
        status: d.status,
        note: d.note?.trim() || null,
        cycles,
        credited: false,
      },
    });

    if (d.status === "PAID") {
      await creditPaymentIfNeeded(payment.id);
    }

    const fresh = await prisma.payment.findUnique({
      where: { id: payment.id },
      include: { user: true },
    });
    return res.status(201).json({ ok: true, data: serializePayment(fresh) });
  }),
);

// ── Informar pago (socio) ───────────────────────────────────
const mineSchema = z.object({
  method: z.enum(METHOD),
  cycles: z.number().int().min(1).max(6).optional().default(1),
  note: z.string().optional().nullable(),
});

router.post(
  "/mine",
  requireAuth,
  requireRole("MEMBER"),
  validate(mineSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, include: { plan: true } });

    const plan = user.plan;
    const amount = plan ? Number(plan.price) * d.cycles : 0;

    // Mercado Pago es simulado: se acredita al instante.
    // Efectivo / otra billetera: queda pendiente de confirmación del admin.
    const status = d.method === "MERCADO_PAGO" ? "PAID" : "PENDING_CONFIRMATION";

    const payment = await prisma.payment.create({
      data: {
        userId: req.user.id,
        amount,
        date: todayISO(),
        method: d.method,
        status,
        note: d.note?.trim() || null,
        cycles: d.cycles,
        credited: false,
      },
    });

    if (status === "PAID") {
      await creditPaymentIfNeeded(payment.id);
    }

    const fresh = await prisma.payment.findUnique({
      where: { id: payment.id },
      include: { user: true },
    });
    return res.status(201).json({ ok: true, data: serializePayment(fresh) });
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

    const payment = await prisma.payment.findUnique({ where: { id }, include: { user: true } });
    if (!payment) throw notFound("Cobro no encontrado");

    const data = {};
    if (d.amount !== undefined) data.amount = d.amount;
    if (d.method !== undefined) data.method = d.method;
    if (d.status !== undefined) data.status = d.status;
    if (d.note !== undefined) data.note = d.note?.trim() || null;
    if (d.cycles !== undefined) data.cycles = d.cycles;
    if (d.date !== undefined) data.date = toISODate(d.date) || payment.date;

    const cycles = d.cycles ?? payment.cycles;

    // Cambio de plan: recalcula importe (precio nuevo × cuotas) y período.
    if (d.planId !== undefined && d.planId !== payment.user.planId) {
      const plan = await prisma.plan.findUnique({ where: { id: d.planId } });
      if (!plan) throw badRequest("Plan inválido");
      data.amount = d.amount ?? Number(plan.price) * cycles;
      data.credited = false;
      await prisma.user.update({
        where: { id: payment.userId },
        data: {
          planId: plan.id,
          periodStart: todayISO(),
          periodEnd: addDaysISO(todayISO(), plan.durationDays * cycles),
        },
      });
    }

    await prisma.payment.update({ where: { id }, data });

    // Si quedó como Pagado y no acreditó, acredita ahora.
    const shouldCredit = (d.status ?? payment.status) === "PAID";
    if (shouldCredit) {
      const p = await prisma.payment.findUnique({ where: { id } });
      if (p && !p.credited) await creditPaymentIfNeeded(id);
    }

    const fresh = await prisma.payment.findUnique({ where: { id }, include: { user: true } });
    return res.json({ ok: true, data: serializePayment(fresh) });
  }),
);

// ── Confirmar pago pendiente (admin): acredita las cuotas ───
router.post(
  "/:id/confirm",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const payment = await prisma.payment.findUnique({ where: { id }, include: { user: true } });
    if (!payment) throw notFound("Cobro no encontrado");

    if (!["PENDING_CONFIRMATION", "PENDING"].includes(payment.status)) {
      throw badRequest("Solo se pueden confirmar pagos pendientes");
    }

    await prisma.payment.update({ where: { id }, data: { status: "PAID" } });
    await creditPaymentIfNeeded(id);

    const fresh = await prisma.payment.findUnique({ where: { id }, include: { user: true } });
    return res.json({ ok: true, data: serializePayment(fresh) });
  }),
);

// ── Rechazar pago (admin): queda en el historial, no cancela deuda ──
router.post(
  "/:id/reject",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const payment = await prisma.payment.findUnique({ where: { id } });
    if (!payment) throw notFound("Cobro no encontrado");

    const updated = await prisma.payment.update({
      where: { id },
      data: { status: "REJECTED" },
      include: { user: true },
    });
    return res.json({ ok: true, data: serializePayment(updated) });
  }),
);

export default router;
