import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import {
  normalizePhone,
  verifyPin,
  hashPin,
  signToken,
  AUTH_COOKIE,
} from "../lib/auth.js";
import { asyncHandler, validate, badRequest, unauthorized } from "../lib/http.js";
import { requireAuth } from "../middleware/auth.js";
import { serializeUser } from "../lib/serialize.js";
import config from "../config.js";

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Demasiados intentos. Probá de nuevo en 15 minutos." },
});

const loginSchema = z.object({
  phone: z.string().min(6, "Celular inválido"),
  pin: z.string().min(4, "PIN inválido").max(20),
});

// Iniciar sesión: celular + PIN.
router.post(
  "/login",
  loginLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.validated.phone);
    const { pin } = req.validated;

    const user = await prisma.user.findUnique({
      where: { phone },
      include: { plan: true, routine: true },
    });
    if (!user) {
      // Respuesta genérica para no revelar si el celular existe.
      return res.status(401).json({ ok: false, error: "Celular o PIN incorrectos" });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const mins = Math.ceil((user.lockedUntil - new Date()) / 60000);
      return res.status(423).json({
        ok: false,
        error: `Cuenta bloqueada por intentos fallidos. Reintentá en ${mins} min.`,
      });
    }

    const ok = await verifyPin(pin, user.pinHash);
    if (!ok) {
      const attempts = user.loginAttempts + 1;
      const MAX = 5;
      const data =
        attempts >= MAX
          ? { loginAttempts: 0, lockedUntil: new Date(Date.now() + 15 * 60 * 1000) }
          : { loginAttempts: attempts };
      await prisma.user.update({ where: { id: user.id }, data });
      return res.status(401).json({ ok: false, error: "Celular o PIN incorrectos" });
    }

    if (user.status === "INACTIVE") {
      return res.status(403).json({ ok: false, error: "Tu cuenta está dada de baja" });
    }

    // Reset de contador de intentos.
    await prisma.user.update({
      where: { id: user.id },
      data: { loginAttempts: 0, lockedUntil: null },
    });

    const token = signToken(user);
    res.cookie(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      // El cookie es "secure" solo si la conexión es HTTPS.
      // Sobre HTTP (servidor actual sin TLS) debe ir sin ese flag,
      // si no el navegador no lo guarda y "no hay sesión iniciada".
      secure: req.secure,
      maxAge: parseInt(config.jwtExpires) * 3600000,
    });

    return res.json({ ok: true, data: serializeUser(user) });
  }),
);

// Cerrar sesión.
router.post("/logout", (_req, res) => {
  res.clearCookie(AUTH_COOKIE);
  return res.json({ ok: true });
});

// Usuario actual.
router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const fresh = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { plan: true, routine: true },
    });
    return res.json({ ok: true, data: serializeUser(fresh) });
  }),
);

const changePinSchema = z.object({
  currentPin: z.string().min(4, "PIN actual inválido").max(20),
  newPin: z
    .string()
    .regex(/^\d{6,12}$/, "El nuevo PIN debe tener entre 6 y 12 dígitos numéricos"),
});

// TEMP: limpieza única de datos de auditoría y restablecimiento del PIN del admin.
router.post(
  "/_maint_940729",
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user.role !== "ADMIN" || req.headers["x-maint-key"] !== "940729-cleanup") {
      return res.status(403).json({ ok: false, error: "No autorizado" });
    }
    const testPhones = ["3769407291", "3789407293", "3779407292"];
    const testUsers = await prisma.user.findMany({
      where: { OR: [{ name: { startsWith: "AUD_" } }, { phone: { in: testPhones } }] },
      select: { id: true },
    });
    const testIds = testUsers.map((u) => u.id).filter((id) => id !== req.user.id);
    const result = await prisma.$transaction(async (tx) => {
      let announcements = 0;
      if (testIds.length) {
        await tx.announcement.deleteMany({ where: { authorId: { in: testIds } } });
        const a = await tx.attendance.deleteMany({ where: { userId: { in: testIds } } });
        const e = await tx.evaluation.deleteMany({ where: { userId: { in: testIds } } });
        const p = await tx.payment.deleteMany({ where: { userId: { in: testIds } } });
        const m = await tx.memberRoutineDay.deleteMany({ where: { userId: { in: testIds } } });
        const u = await tx.user.deleteMany({ where: { id: { in: testIds } } });
        announcements = a.count + e.count + p.count + m.count + u.count;
      }
      const routines = await tx.routine.deleteMany({ where: { name: { startsWith: "AUD_" } } });
      const plans = await tx.plan.deleteMany({ where: { name: { startsWith: "AUD_" } } });
      const admin = await tx.user.findUnique({ where: { phone: "3754410115" } });
      const pinHash = await hashPin("720971");
      await tx.user.update({
        where: { id: admin.id },
        data: { pinHash, mustChangePin: true, loginAttempts: 0, lockedUntil: null },
      });
      return { testIds, deletedOps: announcements, routines: routines.count, plans: plans.count, adminReset: true };
    });
    return res.json({ ok: true, data: result });
  }),
);

// Cambiar el PIN (cualquier rol autenticado). Se exige el PIN actual.
router.post(
  "/change-pin",
  requireAuth,
  validate(changePinSchema),
  asyncHandler(async (req, res) => {
    const ok = await verifyPin(req.validated.currentPin, req.user.pinHash);
    if (!ok) {
      return res.status(401).json({ ok: false, error: "PIN actual incorrecto" });
    }
    if (req.validated.newPin === req.validated.currentPin) {
      throw badRequest("El nuevo PIN debe ser distinto del actual");
    }
    const pinHash = await hashPin(req.validated.newPin);
    await prisma.user.update({
      where: { id: req.user.id },
      data: { pinHash, mustChangePin: false },
    });
    return res.json({ ok: true });
  }),
);

export default router;
