import { prisma } from "../lib/prisma.js";
import { verifyToken, AUTH_COOKIE } from "../lib/auth.js";
import { unauthorized, forbidden } from "../lib/http.js";
import config from "../config.js";

// Requiere sesión: lee el JWT de la cookie y carga el usuario.
export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE];
    if (!token) return next(unauthorized("No hay sesión iniciada"));

    let payload;
    try {
      payload = verifyToken(token);
    } catch {
      return next(unauthorized("Sesión vencida o inválida"));
    }

    // Límite absoluto de sesión (8 horas desde el ingreso), incluso para
    // tokens emitidos antes de que rigiera el máximo actual.
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iat && nowSec - payload.iat > config.jwtExpiresHours * 3600) {
      return next(unauthorized("Sesión vencida o inválida"));
    }

    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
    if (!user) return next(unauthorized("Usuario inexistente"));

    // La baja manual bloquea la sesión. Un socio con cuota vencida puede seguir
    // usando la app para consultar su estado y regularizar el pago.
    if (user.deactivatedManually || (user.role !== "MEMBER" && user.status === "INACTIVE")) {
      return next(forbidden("Tu cuenta está dada de baja"));
    }

    // Mientras el PIN sea el inicial (mustChangePin), solo se permite
    // consultar la sesión y cambiarlo. Así el cambio es obligatorio
    // también a nivel API y no solo en la interfaz.
    if (user.mustChangePin && !req.originalUrl.startsWith("/api/auth/")) {
      return next(forbidden("Debés cambiar tu PIN inicial antes de continuar"));
    }

    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

// Restringe el acceso a uno o más roles.
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) {
      return next(forbidden());
    }
    next();
  };
}
