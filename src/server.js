import app from "./app.js";
import config from "./config.js";
import prisma from "./lib/prisma.js";

const server = app.listen(config.port, () => {
  console.log(`✔ GYMCONTROL escuchando en http://localhost:${config.port}`);
});

async function shutdown(signal) {
  console.log(`\n${signal} recibido. Cerrando servidor…`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  // Fuerza el cierre si algo queda colgado.
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
