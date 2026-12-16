import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, badRequest, conflict } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeAttendance } from "../lib/serialize.js";
import { todayISO, formatClock } from "../lib/dates.js";

const router = Router();

const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

// ── Listar asistencias ──────────────────────────────────────
router.get(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER", "MEMBER"),
  asyncHandler(async (req, res) => {
    const { date, memberId, q } = req.query;
    const where = {};

    if (req.user.role === "MEMBER") {
      where.userId = req.user.id;
    } else if (memberId) {
      where.userId = Number(memberId);
    }
    if (date) where.date = date;
    if (q && req.user.role !== "MEMBER") {
      where.user = {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { dni: { contains: q, mode: "insensitive" } },
        ],
      };
    }

    const list = await prisma.attendance.findMany({
      where,
      include: { user: true },
      orderBy: [{ date: "desc" }, { time: "desc" }],
      take: 500,
    });
    return res.json({ ok: true, data: list.map(serializeAttendance) });
  }),
);

// ── Registrar asistencia manual (admin/profesor, por DNI) ────
const manualSchema = z.object({
  dni: z.string().min(6).optional(),
  userId: z.number().int().positive().optional(),
  time: z.string().optional(),
});

router.post(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(manualSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    let member = null;
    if (d.userId) {
      member = await prisma.user.findUnique({ where: { id: d.userId } });
    } else if (d.dni) {
      member = await prisma.user.findFirst({
        where: { dni: d.dni.replace(/\D/g, ""), role: "MEMBER" },
      });
    }
    if (!member) throw badRequest("No se encontró un socio con ese DNI");

    const date = todayISO();
    const existing = await prisma.attendance.findUnique({
      where: { userId_date: { userId: member.id, date } },
    });
    if (existing) throw conflict("La asistencia de este socio ya está registrada hoy");

    const attendance = await prisma.attendance.create({
      data: {
        userId: member.id,
        date,
        time: formatClock(d.time) || nowTime(),
        method: "MANUAL",
      },
      include: { user: true },
    });
    return res.status(201).json({ ok: true, data: serializeAttendance(attendance) });
  }),
);

// ── Registro propio del socio (acceso con QR) ───────────────
router.post(
  "/self",
  requireAuth,
  requireRole("MEMBER"),
  asyncHandler(async (req, res) => {
    const date = todayISO();
    const existing = await prisma.attendance.findUnique({
      where: { userId_date: { userId: req.user.id, date } },
    });
    if (existing) throw conflict("Ya registraste tu asistencia hoy");

    const attendance = await prisma.attendance.create({
      data: {
        userId: req.user.id,
        date,
        time: nowTime(),
        method: "QR",
      },
      include: { user: true },
    });
    return res.status(201).json({ ok: true, data: serializeAttendance(attendance) });
  }),
);

export default router;
