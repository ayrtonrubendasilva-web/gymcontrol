import app from "./app.js";
import config from "./config.js";
import prisma from "./lib/prisma.js";
import { syncAllMembersBilling } from "./lib/billing.js";
import { ensureInitialCleanup } from "./lib/initialCleanup.js";

// Sincroniza la regla de cobro mensual al arrancar (por si el servidor estuvo
// detenido cuando cambió el día) y luego periódicamente sin depender del admin.
async function syncBillingSafe() {
  try {
    await syncAllMembersBilling();
  } catch (err) {
    console.error("✖ Error al sincronizar estados de cobro:", err?.message || err);
  }
}

// Limpieza inicial de datos (idempotente, una sola vez por base).
await ensureInitialCleanup();

await syncBillingSafe();
const billingTimer = setInterval(syncBillingSafe, 5 * 60 * 1000);
billingTimer.unref?.();

const server = app.listen(config.port, () => {
  console.log(`✔ GYMCONTROL escuchando en http://localhost:${config.port}`);
});

async function shutdown(signal) {
  console.log(`\n${signal} recibido. Cerrando servidor…`);
  clearInterval(billingTimer);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // Fuerza el cierre si algo queda colgado.
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
