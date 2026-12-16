import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { normalizePhone, generatePin, hashPin } from "../lib/auth.js";
import { asyncHandler, validate, badRequest, forbidden } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeUser } from "../lib/serialize.js";
import { todayISO, addDaysISO, toISODate, membershipStatus } from "../lib/dates.js";

const router = Router();

// ── Listar usuarios ─────────────────────────────────────────
// Admin ve todos los roles; Profesor solo socios.
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  asyncHandler(async (req, res) => {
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
      include: { plan: true, routine: true },
      orderBy: { name: "asc" },
    });

    // Filtros derivados: "Activo", "Por vencer", "Vencido".
    if (status === "Activo" || status === "Por vencer" || status === "Vencido") {
      users = users.filter((u) => membershipStatus(u) === status);
    }

    return res.json({ ok: true, data: users.map(serializeUser) });
  }),
);

// ── Crear usuario (admin) ───────────────────────────────────
const createSchema = z.object({
  name: z.string().min(2),
  dni: z.string().min(7),
  phone: z.string().min(6),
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

    if (dni.length < 4) return res.status(400).json({ ok: false, error: "DNI inválido" });

    // PIN inicial aleatorio y seguro. Se muestra una sola vez al admin.
    const pin = generatePin(6);

    const data = {
      name: d.name.trim(),
      dni,
      phone,
      role: d.role,
      specialty: d.role === "TEACHER" ? d.specialty?.trim() || null : null,
      pinHash: await hashPin(pin),
      mustChangePin: true,
      joinedAt: toISODate(d.joinedAt) || todayISO(),
    };

    if (d.role === "MEMBER") {
      data.planId = d.planId ?? null;
      data.routineId = d.routineId ?? null;
      if (d.planId) {
        const plan = await prisma.plan.findUnique({ where: { id: d.planId } });
        if (plan) {
          data.periodStart = todayISO();
          data.periodEnd = addDaysISO(todayISO(), plan.durationDays);
        }
      }
    }

    const user = await prisma.user.create({ data, include: { plan: true, routine: true } });
    return res.status(201).json({ ok: true, data: { user: serializeUser(user), pin } });
  }),
);

// ── Obtener un usuario ──────────────────────────────────────
router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    // Un socio solo puede ver su propia ficha.
    if (req.user.role === "MEMBER" && req.user.id !== id) return res.status(403).json({ ok: false, error: "No autorizado" });
    const user = await prisma.user.findUnique({ where: { id }, include: { plan: true, routine: true } });
    if (!user) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });
    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// ── Editar usuario (admin) ──────────────────────────────────
const updateSchema = z.object({
  name: z.string().min(2).optional(),
  dni: z.string().min(7).optional(),
  phone: z.string().min(6).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  planId: z.number().int().positive().nullable().optional(),
  routineId: z.number().int().positive().nullable().optional(),
  specialty: z.string().nullable().optional(),
  joinedAt: z.string().optional().nullable(),
  periodStart: z.string().optional().nullable(),
  periodEnd: z.string().optional().nullable(),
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
    if (d.phone !== undefined) data.phone = normalizePhone(d.phone);
    if (d.status !== undefined) data.status = d.status;
    if (d.routineId !== undefined) data.routineId = d.routineId;
    if (d.specialty !== undefined) data.specialty = d.specialty?.trim() || null;
    if (d.joinedAt !== undefined) data.joinedAt = toISODate(d.joinedAt) || null;

    if (d.dni !== undefined) {
      // El DNI es solo un identificador; NO se usa para derivar el PIN.
      data.dni = normalizePhone(d.dni);
    }

    // Cambio de plan: se recalcula el período (empieza hoy + días del plan)
    // salvo que el admin indique fechas explícitas.
    const planChanged = d.planId !== undefined && d.planId !== existing.planId;
    if (d.planId !== undefined) {
      data.planId = d.planId;
      if (planChanged && d.periodStart === undefined && d.periodEnd === undefined) {
        const plan = d.planId ? await prisma.plan.findUnique({ where: { id: d.planId } }) : null;
        if (plan) {
          data.periodStart = todayISO();
          data.periodEnd = addDaysISO(todayISO(), plan.durationDays);
        } else {
          data.periodStart = null;
          data.periodEnd = null;
        }
      }
    }

    if (d.periodStart !== undefined) data.periodStart = toISODate(d.periodStart) || null;
    if (d.periodEnd !== undefined) data.periodEnd = toISODate(d.periodEnd) || null;

    const user = await prisma.user.update({ where: { id }, data, include: { plan: true, routine: true } });
    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// ── Baja (soft delete) ──────────────────────────────────────
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = await prisma.user.update({
      where: { id },
      data: { status: "INACTIVE" },
      include: { plan: true, routine: true },
    });
    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// ── Reactivar ───────────────────────────────────────────────
router.post(
  "/:id/reactivate",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = await prisma.user.update({
      where: { id },
      data: { status: "ACTIVE" },
      include: { plan: true, routine: true },
    });
    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// ── Resetear PIN (admin): genera uno nuevo o usa el indicado ──
const resetPinSchema = z.object({
  newPin: z.string().min(4).max(20).optional(),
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
    if (req.user.role === "MEMBER" && req.user.id !== id) return res.status(403).json({ ok: false, error: "No autorizado" });

    const user = await prisma.user.findUnique({
      where: { id },
      include: { routine: { include: { days: { include: { exercises: true } } } }, customRoutineDays: { include: { exercises: true } } },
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
                exercises: [...d.exercises].sort((a, b) => a.order - b.order).map((e) => ({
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
          exercises: [...d.exercises].sort((a, b) => a.order - b.order).map((e) => ({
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
      include: { routine: true },
    });
    return res.json({ ok: true, data: serializeUser(updated) });
  }),
);

export default router;
