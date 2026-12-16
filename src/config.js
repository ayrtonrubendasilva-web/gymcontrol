import "dotenv/config";

const port = parseInt(process.env.PORT || "3000", 10);
const jwtExpiresHours = parseInt(process.env.JWT_EXPIRES_HOURS || "12", 10);

const config = {
  port,
  env: process.env.NODE_ENV || "development",
  jwtSecret:
    process.env.JWT_SECRET ||
    (config?.env === "production" ? "" : "dev-inseguro-cambiar"),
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
