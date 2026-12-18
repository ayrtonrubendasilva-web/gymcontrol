import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import config from "./config.js";
import { notFound, errorHandler } from "./middleware/error.js";

import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/users.routes.js";
import planRoutes from "./routes/plans.routes.js";
import routineRoutes from "./routes/routines.routes.js";
import paymentRoutes from "./routes/payments.routes.js";
import attendanceRoutes from "./routes/attendance.routes.js";
import evaluationRoutes from "./routes/evaluations.routes.js";
import announcementRoutes from "./routes/announcements.routes.js";
import statsRoutes from "./routes/stats.routes.js";
import reportsRoutes from "./routes/reports.routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");

const app = express();

app.disable("x-powered-by");

app.use(
  helmet({
    // El despliegue actual es HTTP (sin TLS): el navegador ignora esta cabecera
    // y la marca como error en consola. Cuando haya HTTPS se puede reactivar.
    crossOriginOpenerPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "https://fonts.googleapis.com"],
        imgSrc: ["'self'", "data:", "blob:"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        // La app se sirve por HTTP (sin TLS); no forzar el upgrade a HTTPS.
        upgradeInsecureRequests: null,
      },
    },
  }),
);

if (config.corsOrigin) {
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
}

app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(morgan(config.env === "development" ? "dev" : "combined"));

// ── API ─────────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/plans", planRoutes);
app.use("/api/routines", routineRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/evaluations", evaluationRoutes);
app.use("/api/announcements", announcementRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/reports", reportsRoutes);

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "gymcontrol" }));

// ── Frontend estático (SPA) ─────────────────────────────────
// La app es estática y liviana: evitar que el navegador retenga versiones
// viejas de HTML/JS/CSS después de cada deploy.
const noStore = (res, filePath) => {
  if (/\.(html|js|css)$/i.test(filePath)) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  }
};
app.use(express.static(publicDir, { setHeaders: noStore }));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api")) return next();
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.sendFile(path.join(publicDir, "index.html"));
});

// ── Manejo de errores ───────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

export default app;
