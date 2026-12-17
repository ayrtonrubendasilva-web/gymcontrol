import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, badRequest, conflict, forbidden } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeAttendance, serializeUser } from "../lib/serialize.js";
import { todayISO, nowTime, formatClock } from "../lib/dates.js";
import { syncMemberBillingInTx } from "../lib/billing.js";

const router = Router();

const digits = (value) => String(value || "").replace(/\D/g, "");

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
    const hidePhone = req.user.role === "TEACHER";
    return res.json({ ok: true, data: list.map((a) => serializeAttendance(a, { hidePhone })) });
  }),
);

// Evalúa el acceso real de un socio por DNI contra la base de datos.
async function evaluateAccess(dniRaw, today) {
  const dni = digits(dniRaw);
  if (dni.length < 4 || dni.length > 15) throw badRequest("DNI inválido");

  let member = await prisma.user.findUnique({ where: { dni } });
  if (!member || member.role !== "MEMBER") return null;

  // Sincroniza el estado real del socio antes de decidir el acceso.
  await syncMemberBillingInTx(prisma, member.id, today);
  member = await prisma.user.findUnique({
    where: { id: member.id },
    include: { plan: true, payments: { where: { status: "PAID" }, orderBy: { date: "asc" } } },
  });
  return serializeUser(member, today);
}

async function ensureAttendance(memberId, today, time) {
  const existing = await prisma.attendance.findUnique({
    where: { userId_date: { userId: memberId, date: today } },
    include: { user: true },
  });
  if (existing) return { attendance: existing, alreadyRegistered: true };

  try {
    const attendance = await prisma.attendance.create({
      data: {
        userId: memberId,
        date: today,
        time: time || nowTime(),
        method: "MANUAL",
      },
      include: { user: true },
    });
    return { attendance, alreadyRegistered: false };
  } catch (err) {
    // Consulta simultánea (doble Enter): la restricción única evita duplicar.
    if (err?.code === "P2002") {
      const attendance = await prisma.attendance.findUnique({
        where: { userId_date: { userId: memberId, date: today } },
        include: { user: true },
      });
      return { attendance, alreadyRegistered: true };
    }
    throw err;
  }
}

function publicAccessData(member, step, { hidePhone = false } = {}) {
  return {
    result: step.result,
    message: step.message,
    reason: step.reason,
    detail: step.detail,
    date: step.date,
    time: step.time,
    dni: member?.dni || null,
    member: member
      ? {
          id: member.id,
          name: member.name,
          dni: member.dni,
          phone: hidePhone ? null : member.phone,
          planName: member.planName,
          status: member.status, // ACTIVO / INACTIVO
          membershipStatus: member.membershipStatus,
          feeStatus: member.feeStatus,
          feeStatusLabel: member.feeStatusLabel,
          feeAmount: member.feeAmount,
          lastPaymentDate: member.lastPaymentDate,
          nextDueDate: member.nextDueDate,
          unpaidCount: member.unpaidCount,
          debtAmount: member.debtAmount,
          periodStart: member.periodStart,
          periodEnd: member.periodEnd,
          accessAllowed: member.accessAllowed,
          accessReason: member.accessReason,
        }
      : null,
    attendance: step.attendance ? serializeAttendance(step.attendance, { hidePhone }) : null,
    alreadyRegistered: Boolean(step.alreadyRegistered),
  };
}

// ── Control de acceso por DNI (recepción: admin/profesor) ───
// Valida en backend, registra la asistencia solo si el acceso es permitido
// y evita duplicados para el mismo socio en el día.
const accessSchema = z.object({
  dni: z.string().min(4, "DNI inválido").max(20, "DNI inválido"),
});

router.post(
  "/access",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  validate(accessSchema),
  asyncHandler(async (req, res) => {
    const today = todayISO();
    const time = nowTime();
    const member = await evaluateAccess(req.validated.dni, today);

    if (!member) {
      return res.json({
        ok: true,
        data: {
          result: "NOT_FOUND",
          message: "SOCIO NO ENCONTRADO",
          reason: null,
          detail: `No existe un socio con el DNI ${digits(req.validated.dni)}. Verificá el número o pedí el alta en administración.`,
          date: today,
          time,
          dni: digits(req.validated.dni),
          member: null,
          attendance: null,
          alreadyRegistered: false,
        },
      });
    }

    if (!member.accessAllowed) {
      return res.json({
        ok: true,
        data: publicAccessData(
          member,
          {
            result: "DENIED",
            message: "ACCESO DENEGADO",
            reason: member.accessReason || "SOCIO INACTIVO",
            detail: member.accessMessage,
            date: today,
            time,
          },
          { hidePhone: req.user.role === "TEACHER" },
        ),
      });
    }

    const { attendance, alreadyRegistered } = await ensureAttendance(member.id, today, time);
    const detail = alreadyRegistered
      ? `La asistencia de hoy ya estaba registrada a las ${attendance.time}.`
      : `Asistencia registrada a las ${attendance.time}.`;

    return res.json({
      ok: true,
      data: publicAccessData(
        member,
        {
          result: "ALLOWED",
          message: "ACCESO PERMITIDO",
          reason: null,
          detail,
          date: today,
          time: attendance.time,
          attendance,
          alreadyRegistered,
        },
        { hidePhone: req.user.role === "TEACHER" },
      ),
    });
  }),
);

// ── Registrar asistencia (compatibilidad, misma validación que /access) ──
const manualSchema = z.object({
  dni: z.string().min(4).optional(),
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
    let dni = d.dni;
    if (!dni && d.userId) {
      const u = await prisma.user.findUnique({ where: { id: d.userId } });
      if (!u) throw badRequest("No se encontró un socio con ese DNI");
      dni = u.dni;
    }
    if (!dni) throw badRequest("Ingresá el DNI del socio");

    const today = todayISO();
    const member = await evaluateAccess(dni, today);
    if (!member) throw badRequest("SOCIO NO ENCONTRADO");

    if (!member.accessAllowed) {
      throw forbidden(
        `ACCESO DENEGADO: ${member.accessReason || "SOCIO INACTIVO"}. ${member.accessMessage || ""}`.trim(),
      );
    }

    const requestedTime = d.time ? formatClock(d.time) : "";
    if (requestedTime && requestedTime !== "—" && !/^\d{2}:\d{2}$/.test(requestedTime)) {
      throw badRequest("Hora inválida");
    }

    const { attendance, alreadyRegistered } = await ensureAttendance(
      member.id,
      today,
      requestedTime || undefined,
    );
    if (alreadyRegistered) throw conflict("La asistencia de este socio ya está registrada hoy");
    return res.status(201).json({
      ok: true,
      data: serializeAttendance(attendance, { hidePhone: req.user.role === "TEACHER" }),
    });
  }),
);

// ── Registro propio del socio: deshabilitado ────────────────
// El ingreso se registra exclusivamente por DNI en recepción.
router.post(
  "/self",
  requireAuth,
  requireRole("MEMBER"),
  asyncHandler(async (_req, _res) => {
    throw forbidden(
      "El ingreso se registra exclusivamente por DNI en recepción. Presentá tu DNI al ingresar.",
    );
  }),
);

export default router;
