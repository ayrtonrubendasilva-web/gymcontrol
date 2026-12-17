import { ApiError } from "../lib/http.js";

export function notFound(req, _res, next) {
  next(new ApiError(404, `Ruta no encontrada: ${req.method} ${req.originalUrl}`));
}

const FIELD_LABELS = {
  phone: "celular",
  dni: "DNI",
  name: "nombre",
  User_phone_key: "celular",
  User_dni_key: "DNI",
};

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  // Errores conocidos de Prisma (sin exponer nombres técnicos).
  if (err?.code === "P2002") {
    const raw = Array.isArray(err.meta?.target)
      ? err.meta.target.join(", ")
      : err.meta?.target || "";
    const label =
      Object.entries(FIELD_LABELS).find(([key]) => raw.includes(key))?.[1] || "dato";
    return res
      .status(409)
      .json({ ok: false, error: `Ya existe un registro con ese ${label}.` });
  }
  if (err?.code === "P2003") {
    return res.status(409).json({
      ok: false,
      error: "No se puede eliminar: hay datos que dependen de este registro.",
    });
  }
  if (err?.code === "P2025") {
    return res.status(404).json({ ok: false, error: "Registro no encontrado." });
  }

  const status = err?.status || 500;
  const message =
    status >= 500
      ? "Ocurrió un error interno. Intentá nuevamente en unos minutos."
      : err?.message || "No se pudo completar la operación.";

  if (status >= 500) {
    console.error("✖ Error:", err);
  }

  return res.status(status).json({
    ok: false,
    error: message,
    ...(err?.details ? { details: err.details } : {}),
  });
}
