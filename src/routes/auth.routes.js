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
import { todayISO } from "../lib/dates.js";
import { USER_BILLING_INCLUDE, syncMemberBillingInTx } from "../lib/billing.js";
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
  pin: z
    .string()
    .regex(/^\d{4,12}$/, "El PIN debe contener solo números (4 a 12 dígitos)"),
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
      include: USER_BILLING_INCLUDE,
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

    const today = todayISO();

    // Un socio con cuota vencida puede iniciar sesión para ver su estado y pagar.
    // Solo se bloquea la baja manual (o cuentas inactivas de admin/profesor).
    if (user.role === "MEMBER") {
      await syncMemberBillingInTx(prisma, user.id, today);
    }
    const fresh = await prisma.user.findUnique({
      where: { id: user.id },
      include: USER_BILLING_INCLUDE,
    });
    if (fresh.deactivatedManually || (fresh.role !== "MEMBER" && fresh.status === "INACTIVE")) {
      return res.status(403).json({
        ok: false,
        error: "Tu cuenta está dada de baja. Comunicate con la administración.",
      });
    }

    // Reset de contador de intentos.
    await prisma.user.update({
      where: { id: fresh.id },
      data: { loginAttempts: 0, lockedUntil: null },
    });

    const token = signToken(fresh);
    res.cookie(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      // El cookie es "secure" solo si la conexión es HTTPS.
      // Sobre HTTP (servidor actual sin TLS) debe ir sin ese flag,
      // si no el navegador no lo guarda y "no hay sesión iniciada".
      secure: req.secure,
      maxAge: parseInt(config.jwtExpires) * 3600000,
    });

    return res.json({ ok: true, data: serializeUser(fresh, today) });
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
    const today = todayISO();
    if (req.user.role === "MEMBER") {
      await syncMemberBillingInTx(prisma, req.user.id, today);
    }
    const fresh = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: USER_BILLING_INCLUDE,
    });
    return res.json({ ok: true, data: serializeUser(fresh, today) });
  }),
);

const changePinSchema = z.object({
  currentPin: z
    .string()
    .regex(/^\d{4,12}$/, "PIN actual inválido")
    .optional()
    .nullable(),
  newPin: z
    .string()
    .regex(/^\d{6,12}$/, "El nuevo PIN debe tener entre 6 y 12 dígitos numéricos"),
});

// Cambiar el PIN (cualquier rol autenticado).
// - Primer ingreso (mustChangePin): ya se autenticó al iniciar sesión, así que
//   solo se pide el PIN nuevo (sin reingresar el actual).
// - Cambio voluntario: se exige el PIN actual por seguridad.
router.post(
  "/change-pin",
  requireAuth,
  validate(changePinSchema),
  asyncHandler(async (req, res) => {
    const forced = req.user.mustChangePin;
    if (!forced) {
      if (!req.validated.currentPin) throw badRequest("Ingresá tu PIN actual");
      const ok = await verifyPin(req.validated.currentPin, req.user.pinHash);
      if (!ok) {
        return res.status(401).json({ ok: false, error: "PIN actual incorrecto" });
      }
      if (req.validated.newPin === req.validated.currentPin) {
        throw badRequest("El nuevo PIN debe ser distinto del actual");
      }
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
