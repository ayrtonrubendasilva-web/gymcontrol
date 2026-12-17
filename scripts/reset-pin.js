// ─────────────────────────────────────────────────────────────
// Reinicia el PIN de un usuario (recuperación desde el servidor).
// Útil si un administrador pierde su PIN y no puede iniciar sesión.
//
// Uso (dentro del contenedor):
//   node scripts/reset-pin.js <celular> [pin]
//   docker compose exec app node scripts/reset-pin.js 1150000000
// ─────────────────────────────────────────────────────────────
import "dotenv/config";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const normalizePhone = (raw) =>
  String(raw || "").replace(/\D/g, "").replace(/^0+/, "");

const generatePin = (length = 6) =>
  crypto.randomInt(0, 10 ** length).toString().padStart(length, "0");

async function main() {
  const phone = normalizePhone(process.argv[2]);
  const pin = process.argv[3] || generatePin();

  if (!phone) {
    console.error("Uso: node scripts/reset-pin.js <celular> [pin]");
    process.exit(1);
  }

  if (!/^\d{6,12}$/.test(pin)) {
    console.error("✖ El PIN debe contener solo números (entre 6 y 12 dígitos).");
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { phone } });
  if (!user) {
    console.error(`✖ No existe un usuario con el celular ${phone}.`);
    process.exit(1);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { pinHash: await bcrypt.hash(String(pin), 10), mustChangePin: true },
  });

  console.log(`✔ PIN de ${user.name} reiniciado a: ${pin}`);
  console.log("  El usuario deberá cambiarlo en su próximo ingreso.");
}

main()
  .catch((e) => {
    console.error("✖ Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
