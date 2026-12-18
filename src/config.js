import "dotenv/config";

const port = parseInt(process.env.PORT || "3000", 10);
const env = process.env.NODE_ENV || "development";

// Duración máxima de una sesión: 8 horas. Aunque el entorno pida más,
// el servidor lo limita para proteger las cuentas.
const requestedJwtHours = parseInt(process.env.JWT_EXPIRES_HOURS || "8", 10);
const jwtExpiresHours = Math.min(
  8,
  Math.max(1, Number.isFinite(requestedJwtHours) ? requestedJwtHours : 8),
);

const config = {
  port,
  env,
  jwtSecret:
    process.env.JWT_SECRET ||
    (env === "production" ? "" : "dev-inseguro-cambiar"),
  jwtExpiresHours,
  jwtExpires: `${jwtExpiresHours}h`,
  corsOrigin: process.env.CORS_ORIGIN || "",
  databaseUrl: process.env.DATABASE_URL || "",
};

if (!config.databaseUrl) {
  console.warn(
    "⚠  DATABASE_URL no está definida. Copiá .env.example a .env y completá la conexión a PostgreSQL.",
  );
}
if (config.env === "production" && !process.env.JWT_SECRET) {
  console.warn("⚠  JWT_SECRET no está definido en producción. Generá un secreto seguro.");
}

export default config;
