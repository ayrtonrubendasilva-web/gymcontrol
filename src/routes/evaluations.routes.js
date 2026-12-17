import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, notFound } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeEvaluation } from "../lib/serialize.js";
import { todayISO, toISODate } from "../lib/dates.js";

const router = Router();

// Listar evaluaciones (socio ve solo las suyas).
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER", "MEMBER"),
  asyncHandler(async (req, res) => {
    const where = {};
    if (req.user.role === "MEMBER") {
      where.userId = req.user.id;
    } else if (req.query.memberId) {
      where.userId = Number(req.query.memberId);
    }
    const list = await prisma.evaluation.findMany({
      where,
      include: { user: true },
      orderBy: { date: "desc" },
    });
    const hidePhone = req.user.role === "TEACHER";
    return res.json({ ok: true, data: list.map((e) => serializeEvaluation(e, { hidePhone })) });
  }),
);

const evaluationSchema = z.object({
  userId: z.number().int().positive(),
  date: z.string().optional(),
  weight: z.number().nonnegative().optional().nullable(),
  height: z.number().nonnegative().optional().nullable(),
  bodyFat: z.number().nonnegative().optional().nullable(),
  waist: z.number().nonnegative().optional().nullable(),
  notes: z.string().optional().nullable(),
});

// Crear evaluación (admin/profesor).
router.post(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(evaluationSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const member = await prisma.user.findUnique({ where: { id: d.userId } });
    if (!member) throw notFound("Socio no encontrado");

    const evaluation = await prisma.evaluation.create({
      data: {
        userId: d.userId,
        date: toISODate(d.date) || todayISO(),
        weight: d.weight ?? null,
        height: d.height ?? null,
        bodyFat: d.bodyFat ?? null,
        waist: d.waist ?? null,
        notes: d.notes?.trim() || null,
      },
      include: { user: true },
    });
    return res
      .status(201)
      .json({ ok: true, data: serializeEvaluation(evaluation, { hidePhone: req.user.role === "TEACHER" }) });
  }),
);

const updateSchema = evaluationSchema.partial();

// Editar evaluación (admin/profesor).
router.patch(
  "/:id",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = req.validated;
    const data = {};
    if (d.date !== undefined) data.date = toISODate(d.date) || todayISO();
    if (d.weight !== undefined) data.weight = d.weight;
    if (d.height !== undefined) data.height = d.height;
    if (d.bodyFat !== undefined) data.bodyFat = d.bodyFat;
    if (d.waist !== undefined) data.waist = d.waist;
    if (d.notes !== undefined) data.notes = d.notes?.trim() || null;

    const evaluation = await prisma.evaluation.update({
      where: { id },
      data,
      include: { user: true },
    });
    return res.json({
      ok: true,
      data: serializeEvaluation(evaluation, { hidePhone: req.user.role === "TEACHER" }),
    });
  }),
);

// Eliminar evaluación (admin/profesor).
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await prisma.evaluation.delete({ where: { id } });
    return res.json({ ok: true, data: { deleted: true } });
  }),
);

export default router;
