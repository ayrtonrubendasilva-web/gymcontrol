// ─────────────────────────────────────────────────────────────
// Limpieza inicial de datos (se ejecuta UNA sola vez por base).
//
// Se corre al arrancar el servidor para no depender de que el
// hosting ejecute `prisma migrate deploy` antes de levantar la app.
// Deja un único administrador con el celular 3754469446 y su PIN
// inicial; el resto de los datos se elimina.
// ─────────────────────────────────────────────────────────────
import { prisma } from "./prisma.js";

const MARKER_KEY = "initial_cleanup_0005";
const ADMIN_PHONE = "3754469446";
const ADMIN_PIN_HASH =
  "$2a$10$UaVG2acs79ZSaylVH9OIOev2rilPt7dwUN.On7bJtI8QouBPX1OBi";

export async function ensureInitialCleanup() {
  try {
    // Tabla de marcas internas. Es aditiva y no afecta los datos del gimnasio.
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "AppMaintenance" (
        "key" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "AppMaintenance_pkey" PRIMARY KEY ("key")
      )
    `);

    const applied = await prisma.$transaction(
      async (tx) => {
        const marker = await tx.$queryRawUnsafe(
          `SELECT "key" FROM "AppMaintenance" WHERE "key" = $1 LIMIT 1`,
          MARKER_KEY,
        );
        if (Array.isArray(marker) && marker.length > 0) return false;

        // 1. Borrar datos dependientes y catálogos de prueba.
        await tx.announcement.deleteMany();
        await tx.payment.deleteMany();
        await tx.attendance.deleteMany();
        await tx.evaluation.deleteMany();
        await tx.memberExercise.deleteMany();
        await tx.memberRoutineDay.deleteMany();
        await tx.exercise.deleteMany();
        await tx.routineDay.deleteMany();
        await tx.routine.deleteMany();
        await tx.plan.deleteMany();

        // 2. Dejar un único administrador configurado.
        const admin = await tx.user.findFirst({
          where: { role: "ADMIN" },
          orderBy: { id: "asc" },
        });

        if (!admin) {
          await tx.user.deleteMany();
          await tx.user.create({
            data: {
              phone: ADMIN_PHONE,
              pinHash: ADMIN_PIN_HASH,
              role: "ADMIN",
              name: "Administrador",
              dni: "00000000",
              status: "ACTIVE",
              deactivatedManually: false,
              loginAttempts: 0,
              mustChangePin: true,
            },
          });
        } else {
          await tx.user.deleteMany({ where: { id: { not: admin.id } } });
          await tx.user.update({
            where: { id: admin.id },
            data: {
              phone: ADMIN_PHONE,
              pinHash: ADMIN_PIN_HASH,
              status: "ACTIVE",
              deactivatedManually: false,
              loginAttempts: 0,
              lockedUntil: null,
              mustChangePin: true,
            },
          });
        }

        // 3. Marcar como aplicada dentro de la misma transacción.
        await tx.$executeRawUnsafe(
          `INSERT INTO "AppMaintenance" ("key") VALUES ($1) ON CONFLICT ("key") DO NOTHING`,
          MARKER_KEY,
        );
        return true;
      },
      { maxWait: 10000, timeout: 30000 },
    );

    if (applied) {
      console.log("✔ Limpieza inicial de datos aplicada (una sola vez).");
    } else {
      console.log("✓ Limpieza inicial ya aplicada; se omite.");
    }
  } catch (err) {
    // No se corta el arranque: si falla, se reintenta en el próximo reinicio.
    console.error("✖ Error en la limpieza inicial:", err?.message || err);
  }
}
