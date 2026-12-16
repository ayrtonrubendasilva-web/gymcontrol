import { prisma } from "../lib/prisma.js";
import { verifyToken, AUTH_COOKIE } from "../lib/auth.js";
import { unauthorized, forbidden } from "../lib/http.js";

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

    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
    if (!user) return next(unauthorized("Usuario inexistente"));

    if (user.status === "INACTIVE") {
      return next(forbidden("Tu cuenta está dada de baja"));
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
