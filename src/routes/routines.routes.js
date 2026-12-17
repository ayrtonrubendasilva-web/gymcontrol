import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, notFound } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeRoutine } from "../lib/serialize.js";

const router = Router();

const exerciseSchema = z.object({
  name: z.string().min(1),
  sets: z.string().optional().default("3"),
  reps: z.string().optional().default("10"),
  restSeconds: z.number().int().nonnegative().optional().default(60),
});

const daySchema = z.object({
  day: z.string().min(1),
  exercises: z.array(exerciseSchema).optional().default([]),
});

const routineSchema = z.object({
  name: z.string().min(2),
  desc: z.string().optional().nullable(),
  days: z.array(daySchema).optional().default([]),
});

// Listar rutinas.
router.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const routines = await prisma.routine.findMany({
      include: { days: { include: { exercises: true } } },
      orderBy: { name: "asc" },
    });
    return res.json({ ok: true, data: routines.map((r) => serializeRoutine(r)) });
  }),
);

// Crear rutina (admin/profesor).
router.post(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(routineSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const routine = await prisma.routine.create({
      data: {
        name: d.name.trim(),
        desc: d.desc?.trim() || null,
        authorRole: req.user.role,
        authorName: req.user.name,
        days: {
          create: d.days.map((day) => ({
            day: day.day,
            exercises: {
              create: day.exercises.map((e, i) => ({
                name: e.name,
                sets: e.sets,
                reps: e.reps,
                restSeconds: e.restSeconds,
                order: i,
              })),
            },
          })),
        },
      },
      include: { days: { include: { exercises: true } } },
    });
    return res.status(201).json({ ok: true, data: serializeRoutine(routine) });
  }),
);

// Obtener una rutina.
router.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const routine = await prisma.routine.findUnique({
      where: { id },
      include: { days: { include: { exercises: true } } },
    });
    if (!routine) throw notFound("Rutina no encontrada");
    return res.json({ ok: true, data: serializeRoutine(routine) });
  }),
);

// Editar rutina (admin/profesor).
router.patch(
  "/:id",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(routineSchema.partial()),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = req.validated;
    const data = {};
    if (d.name !== undefined) data.name = d.name.trim();
    if (d.desc !== undefined) data.desc = d.desc?.trim() || null;

    await prisma.$transaction(async (tx) => {
      await tx.routine.update({ where: { id }, data });
      if (d.days !== undefined) {
        await tx.routineDay.deleteMany({ where: { routineId: id } });
        for (const day of d.days) {
          await tx.routineDay.create({
            data: {
              routineId: id,
              day: day.day,
              exercises: {
                create: day.exercises.map((e, i) => ({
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

    const routine = await prisma.routine.findUnique({
      where: { id },
      include: { days: { include: { exercises: true } } },
    });
    return res.json({ ok: true, data: serializeRoutine(routine) });
  }),
);

// Eliminar rutina (admin).
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await prisma.routine.delete({ where: { id } });
    return res.json({ ok: true, data: { deleted: true } });
  }),
);

export default router;
