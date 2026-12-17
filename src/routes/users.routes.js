import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { normalizePhone, generatePin, hashPin } from "../lib/auth.js";
import { asyncHandler, validate, badRequest } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeUser } from "../lib/serialize.js";
import { todayISO, toISODate } from "../lib/dates.js";
import {
  USER_BILLING_INCLUDE,
  computeMemberBilling,
  periodFromBillingMonth,
  syncAllMembersBilling,
  syncMemberBillingInTx,
} from "../lib/billing.js";

const router = Router();

const MEMBER_DERIVED_STATUSES = [
  "Al día",
  "Cuota pendiente",
  "Cuota vencida",
  "Inactivo",
  "Sin plan",
];

// Los profesores no pueden ver el celular de los socios (ni abrir su WhatsApp).
function redactPhoneForTeacher(actorRole, payload) {
  if (actorRole === "TEACHER" && payload && payload.role === "MEMBER") {
    return { ...payload, phone: null };
  }
  return payload;
}

// ── Listar usuarios ─────────────────────────────────────────
// Admin ve todos los roles; Profesor solo socios.
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  asyncHandler(async (req, res) => {
    await syncAllMembersBilling();
    const today = todayISO();
    const { role, status, planId, q } = req.query;

    const where = {};
    if (req.user.role === "TEACHER") {
      where.role = "MEMBER";
    } else if (role && ["ADMIN", "TEACHER", "MEMBER"].includes(role)) {
      where.role = role;
    }
    if (planId) where.planId = Number(planId);
    if (status === "ACTIVE" || status === "INACTIVE") where.status = status;
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { dni: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }

    let users = await prisma.user.findMany({
      where,
      include: USER_BILLING_INCLUDE,
      orderBy: { name: "asc" },
    });

    // Filtros por estado de membresía en español.
    if (MEMBER_DERIVED_STATUSES.includes(status)) {
      users = users.filter((u) => serializeUser(u, today).membershipStatus === status);
    }

    return res.json({
      ok: true,
      data: users.map((u) => redactPhoneForTeacher(req.user.role, serializeUser(u, today))),
    });
  }),
);

// ── Crear usuario (admin) ───────────────────────────────────
const createSchema = z.object({
  name: z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres"),
  dni: z.string().min(4, "DNI inválido"),
  phone: z.string().optional().nullable(),
  role: z.enum(["MEMBER", "TEACHER"]),
  planId: z.number().int().positive().optional().nullable(),
  routineId: z.number().int().positive().optional().nullable(),
  specialty: z.string().optional().nullable(),
  joinedAt: z.string().optional().nullable(),
});

router.post(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const dni = normalizePhone(d.dni);
    const phone = normalizePhone(d.phone);

    if (dni.length < 4) throw badRequest("DNI inválido");
    if (d.role === "TEACHER" && phone.length < 6) {
      throw badRequest("El celular es obligatorio para profesores");
    }
    if (d.role === "MEMBER" && phone && phone.length < 6) {
      throw badRequest("Celular inválido");
    }

    // PIN inicial aleatorio y seguro. Se muestra una sola vez al admin.
    const pin = generatePin(6);
    const today = todayISO();

    const data = {
      name: d.name.trim(),
      dni,
      phone: phone || null,
      role: d.role,
      specialty: d.role === "TEACHER" ? d.specialty?.trim() || null : null,
      pinHash: await hashPin(pin),
      mustChangePin: true,
      joinedAt: toISODate(d.joinedAt) || today,
    };

    if (d.role === "MEMBER") {
      data.planId = d.planId ?? null;
      data.routineId = d.routineId ?? null;
      if (d.planId) {
        const plan = await prisma.plan.findUnique({ where: { id: d.planId } });
        if (!plan) throw badRequest("Plan inválido");
      }
      // El período y el estado se calculan automáticamente según la regla mensual.
      data.periodStart = null;
      data.periodEnd = null;
    }

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data });
      if (d.role === "MEMBER" && d.planId) {
        // El alta de un socio implica el pago de su primera cuota: se registra
        // automáticamente como PAGADO y su próximo vencimiento queda el mes siguiente.
        const plan = await tx.plan.findUnique({ where: { id: d.planId } });
        const month = today.slice(0, 7);
        const period = periodFromBillingMonth(month, 1);
        await tx.payment.create({
          data: {
            userId: user.id,
            amount: plan.price,
            date: today,
            method: "CASH",
            status: "PAID",
            note: "Primera cuota (alta de socio)",
            cycles: 1,
            billingMonth: month,
            periodStart: period.start,
            periodEnd: period.end,
            credited: true,
          },
        });
      }
      if (d.role === "MEMBER") {
        await syncMemberBillingInTx(tx, user.id, today);
      }
      return user;
    });

    const user = await prisma.user.findUnique({
      where: { id: created.id },
      include: USER_BILLING_INCLUDE,
    });
    return res.status(201).json({ ok: true, data: { user: serializeUser(user, today), pin } });
  }),
);

// ── Obtener un usuario ──────────────────────────────────────
router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    // Un socio solo puede ver su propia ficha.
    if (req.user.role === "MEMBER" && req.user.id !== id) {
      return res.status(403).json({ ok: false, error: "No autorizado" });
    }
    await syncAllMembersBilling();
    const today = todayISO();
    const user = await prisma.user.findUnique({ where: { id }, include: USER_BILLING_INCLUDE });
    if (!user) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });
    return res.json({ ok: true, data: redactPhoneForTeacher(req.user.role, serializeUser(user, today)) });
  }),
);

// ── Editar usuario (admin) ──────────────────────────────────
const updateSchema = z.object({
  name: z.string().trim().min(2).optional(),
  dni: z.string().min(4).optional(),
  phone: z.string().optional().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  planId: z.number().int().positive().nullable().optional(),
  routineId: z.number().int().positive().nullable().optional(),
  specialty: z.string().nullable().optional(),
  joinedAt: z.string().optional().nullable(),
});

router.patch(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });

    const d = req.validated;
    const data = {};

    if (d.name !== undefined) data.name = d.name.trim();
    if (d.phone !== undefined) {
      const phone = normalizePhone(d.phone);
      if (existing.role === "MEMBER") {
        if (phone && phone.length < 6) throw badRequest("Celular inválido");
        data.phone = phone || null;
      } else {
        if (phone.length < 6) throw badRequest("El celular es obligatorio");
        data.phone = phone;
      }
    }
    if (d.status !== undefined) {
      if (existing.role === "MEMBER") {
        // Para socios, el estado se rige por la regla de pago. Un cambio manual
        // equivale a dar de baja o rehabilitar la cuenta (baja manual).
        data.deactivatedManually = d.status === "INACTIVE";
      } else {
        data.status = d.status;
      }
    }
    if (d.routineId !== undefined) data.routineId = d.routineId;
    if (d.specialty !== undefined) data.specialty = d.specialty?.trim() || null;
    if (d.joinedAt !== undefined) data.joinedAt = toISODate(d.joinedAt) || null;

    if (d.dni !== undefined) {
      // El DNI es solo un identificador; NO se usa para derivar el PIN.
      const dni = normalizePhone(d.dni);
      if (dni.length < 4) throw badRequest("DNI inválido");
      data.dni = dni;
    }

    if (d.planId !== undefined) {
      if (d.planId !== null && d.planId !== existing.planId) {
        const plan = await prisma.plan.findUnique({ where: { id: d.planId } });
        if (!plan) throw badRequest("Plan inválido");
      }
      data.planId = d.planId;
    }

    await prisma.user.update({ where: { id }, data });
    const today = todayISO();
    if (existing.role === "MEMBER") {
      await syncMemberBillingInTx(prisma, id, today);
    }
    const user = await prisma.user.findUnique({ where: { id }, include: USER_BILLING_INCLUDE });
    return res.json({ ok: true, data: serializeUser(user, today) });
  }),
);

// ── Baja (soft delete / baja manual) ────────────────────────
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });
    const data =
      existing.role === "MEMBER"
        ? { deactivatedManually: true, status: "INACTIVE" }
        : { status: "INACTIVE" };
    await prisma.user.update({ where: { id }, data });
    const user = await prisma.user.findUnique({ where: { id }, include: USER_BILLING_INCLUDE });
    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// ── Reactivar cuenta / quitar baja manual ───────────────────
router.post(
  "/:id/reactivate",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });
    if (existing.role === "MEMBER") {
      await prisma.user.update({ where: { id }, data: { deactivatedManually: false } });
      // La regla de pagos vuelve a decidir si queda activo o con cuota vencida.
      await syncMemberBillingInTx(prisma, id, todayISO());
    } else {
      await prisma.user.update({ where: { id }, data: { status: "ACTIVE" } });
    }
    const user = await prisma.user.findUnique({ where: { id }, include: USER_BILLING_INCLUDE });
    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// ── Resetear PIN (admin): genera uno nuevo o usa el indicado ──
const resetPinSchema = z.object({
  newPin: z
    .string()
    .regex(/^\d{6,12}$/, "El PIN debe tener entre 6 y 12 dígitos numéricos")
    .optional(),
});

router.post(
  "/:id/reset-pin",
  requireAuth,
  requireRole("ADMIN"),
  validate(resetPinSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });

    const pin = req.validated.newPin || generatePin(6);
    await prisma.user.update({
      where: { id },
      data: { pinHash: await hashPin(pin), mustChangePin: true },
    });

    return res.json({ ok: true, data: { pin } });
  }),
);

// ── Rutina asignada + personalización por día ───────────────
router.get(
  "/:id/routine",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (req.user.role === "MEMBER" && req.user.id !== id) {
      return res.status(403).json({ ok: false, error: "No autorizado" });
    }

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        routine: { include: { days: { include: { exercises: true } } } },
        customRoutineDays: { include: { exercises: true } },
      },
    });
    if (!user) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });

    return res.json({
      ok: true,
      data: {
        routineId: user.routineId,
        routine: user.routine
          ? {
              id: user.routine.id,
              name: user.routine.name,
              desc: user.routine.desc,
              days: user.routine.days.map((d) => ({
                day: d.day,
                exercises: [...d.exercises]
                  .sort((a, b) => a.order - b.order)
                  .map((e) => ({
                    name: e.name,
                    sets: e.sets,
                    reps: e.reps,
                    restSeconds: e.restSeconds,
                  })),
              })),
            }
          : null,
        customDays: user.customRoutineDays.map((d) => ({
          day: d.day,
          exercises: [...d.exercises]
            .sort((a, b) => a.order - b.order)
            .map((e) => ({
              name: e.name,
              sets: e.sets,
              reps: e.reps,
              restSeconds: e.restSeconds,
            })),
        })),
      },
    });
  }),
);

const routineAssignSchema = z.object({
  routineId: z.number().int().positive().nullable().optional(),
  days: z
    .array(
      z.object({
        day: z.string().min(1),
        exercises: z
          .array(
            z.object({
              name: z.string().min(1),
              sets: z.string().optional().default("3"),
              reps: z.string().optional().default("10"),
              restSeconds: z.number().int().nonnegative().optional().default(60),
            }),
          )
          .optional()
          .default([]),
      }),
    )
    .optional()
    .default([]),
});

// Asignar rutina y personalizar días (admin/profesor; un socio no puede editarla).
router.put(
  "/:id/routine",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(routineAssignSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });
    if (user.role !== "MEMBER") return res.status(400).json({ ok: false, error: "Solo aplica a socios" });

    const d = req.validated;

    await prisma.$transaction(async (tx) => {
      if (d.routineId !== undefined) {
        await tx.user.update({ where: { id }, data: { routineId: d.routineId } });
      }
      if (d.days !== undefined && d.days.length >= 0) {
        await tx.memberRoutineDay.deleteMany({ where: { userId: id } });
        for (const day of d.days) {
          await tx.memberRoutineDay.create({
            data: {
              userId: id,
              day: day.day,
              exercises: {
                create: (day.exercises || []).map((e, i) => ({
                  name: e.name,
                  sets: e.sets,
                  reps: e.reps,
                  restSeconds: e.restSeconds,
                  order: i,
                })),
              },
            },
          });
        }
      }
    });

    const updated = await prisma.user.findUnique({
      where: { id },
      include: USER_BILLING_INCLUDE,
    });
    return res.json({ ok: true, data: redactPhoneForTeacher(req.user.role, serializeUser(updated)) });
  }),
);

export default router;
