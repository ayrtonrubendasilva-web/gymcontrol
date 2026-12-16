// ── Utilidades HTTP: errores, async handler y validación con zod ──

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message, details) => new ApiError(400, message, details);
export const unauthorized = (message = "No autorizado") => new ApiError(401, message);
export const forbidden = (message = "No tenés permiso para esta acción") =>
  new ApiError(403, message);
export const notFound = (message = "Recurso no encontrado") => new ApiError(404, message);
export const conflict = (message) => new ApiError(409, message);

// Envuelve un handler async para capturar errores automáticamente.
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// Valida req.body con un esquema zod y devuelve los datos parseados.
export function validate(schema, source = "body") {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      return next(badRequest("Datos inválidos", details));
    }
    req.validated = result.data;
    next();
  };
}

export function sendOk(res, data) {
  return res.json({ ok: true, data });
}
