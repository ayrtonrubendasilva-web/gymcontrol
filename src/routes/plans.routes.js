import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, badRequest } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializePlan } from "../lib/serialize.js";

const router = Router();

// Listar planes (cualquier rol autenticado).
router.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const plans = await prisma.plan.findMany({
      include: { users: { select: { id: true } } },
      orderBy: { name: "asc" },
    });
    return res.json({ ok: true, data: plans.map(serializePlan) });
  }),
);

const planSchema = z.object({
  name: z.string().min(2),
  price: z.number().nonnegative(),
  durationDays: z.number().int().positive().default(30),
  desc: z.string().optional().nullable(),
  active: z.boolean().optional().default(true),
});

// Crear plan (admin).
router.post(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  validate(planSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const plan = await prisma.plan.create({
      data: {
        name: d.name.trim(),
        price: d.price,
        durationDays: d.durationDays,
        desc: d.desc?.trim() || null,
        active: d.active,
      },
      include: { users: true },
    });
    return res.status(201).json({ ok: true, data: serializePlan(plan) });
  }),
);

const updatePlanSchema = planSchema.partial();

// Editar plan (admin).
router.patch(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  validate(updatePlanSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = req.validated;
    const data = {};
    if (d.name !== undefined) data.name = d.name.trim();
    if (d.price !== undefined) data.price = d.price;
    if (d.durationDays !== undefined) data.durationDays = d.durationDays;
    if (d.desc !== undefined) data.desc = d.desc?.trim() || null;
    if (d.active !== undefined) data.active = d.active;

    const plan = await prisma.plan.update({ where: { id }, data, include: { users: true } });
    return res.json({ ok: true, data: serializePlan(plan) });
  }),
);

// Eliminar plan (admin). Si tiene socios, exige reasignarlos a otro plan.
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const reassignTo = req.query.reassignTo ? Number(req.query.reassignTo) : null;

    const plan = await prisma.plan.findUnique({ where: { id }, include: { users: true } });
    if (!plan) return res.status(404).json({ ok: false, error: "Plan no encontrado" });

    if (plan.users.length > 0) {
      if (!reassignTo || reassignTo === id) {
        return res.status(409).json({
          ok: false,
          error: "Este plan tiene socios asignados. Reasignalos a otro plan antes de eliminarlo.",
          data: { memberCount: plan.users.length },
        });
      }
      const target = await prisma.plan.findUnique({ where: { id: reassignTo } });
      if (!target) return res.status(400).json({ ok: false, error: "Plan de destino inválido" });

      await prisma.user.updateMany({
        where: { planId: id },
        data: { planId: reassignTo },
      });
    }

    await prisma.plan.delete({ where: { id } });
    return res.json({ ok: true, data: { deleted: true, reassigned: plan.users.length } });
  }),
);

export default router;
