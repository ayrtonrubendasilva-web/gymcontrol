// ─────────────────────────────────────────────────────────────
// GYMCONTROL - Seed inicial
// Crea planes, rutinas y el primer administrador.
// NO crea socios/profesores de demostración.
// ─────────────────────────────────────────────────────────────
import "dotenv/config";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const normalizePhone = (raw) =>
  String(raw || "").replace(/\D/g, "").replace(/^0+/, "");

// PIN numérico aleatorio y seguro.
const generatePin = (length = 6) =>
  crypto.randomInt(0, 10 ** length).toString().padStart(length, "0");

// "4 x 10" -> { sets: "4", reps: "10" }; "90 seg" -> 90
function parseExercise([name, setsReps, rest]) {
  const [sets = "3", reps = "10"] = String(setsReps || "3 x 10")
    .split("x")
    .map((s) => s.trim());
  const restSeconds = parseInt(String(rest || "60").replace(/\D/g, ""), 10) || 60;
  return { name, sets, reps, restSeconds };
}

const PLANS = [
  { name: "Musculación", price: 18000, durationDays: 30, desc: "Sala de musculación y cardio" },
  { name: "Funcional", price: 22000, durationDays: 30, desc: "Clases funcionales ilimitadas" },
  { name: "Premium", price: 28000, durationDays: 30, desc: "Acceso total + seguimiento" },
  { name: "Full Access", price: 35000, durationDays: 30, desc: "Todas las actividades del club" },
];

const ROUTINES = [
  {
    name: "Fuerza e hipertrofia",
    desc: "Plan de adaptación progresiva",
    exercises: [
      ["Sentadilla libre", "4 x 10", "90 seg"],
      ["Press banca", "4 x 8", "90 seg"],
      ["Remo con barra", "3 x 12", "60 seg"],
      ["Plancha abdominal", "3 x 45 seg", "45 seg"],
    ],
  },
  {
    name: "Full body inicial",
    desc: "Base técnica para comenzar",
    exercises: [
      ["Goblet squat", "3 x 12", "60 seg"],
      ["Push ups", "3 x 10", "60 seg"],
      ["Remo TRX", "3 x 12", "60 seg"],
    ],
  },
  {
    name: "Potencia y movilidad",
    desc: "Rendimiento atlético",
    exercises: [
      ["Kettlebell swing", "4 x 12", "60 seg"],
      ["Zancadas", "3 x 10", "60 seg"],
      ["Hip mobility", "3 x 45 seg", "30 seg"],
    ],
  },
];

async function main() {
  // Los planes y rutinas base se crean SOLO en el primer arranque (BD vacía).
  // Así, si el administrador elimina un plan o una rutina, no vuelve a
  // aparecer en cada despliegue.
  console.log("▶ Sembrando planes…");
  if ((await prisma.plan.count()) === 0) {
    for (const plan of PLANS) {
      await prisma.plan.upsert({
        where: { name: plan.name },
        update: {},
        create: plan,
      });
    }
  } else {
    console.log("  ✓ Ya existen planes; se omiten para no recrear los eliminados.");
  }

  console.log("▶ Sembrando rutinas…");
  if ((await prisma.routine.count()) === 0) {
    for (const routine of ROUTINES) {
      await prisma.routine.create({
        data: {
          name: routine.name,
          desc: routine.desc,
          authorRole: "ADMIN",
          authorName: process.env.SEED_ADMIN_NAME || "Administrador",
          days: {
            create: [
              {
                day: "Día 1",
                exercises: {
                  create: routine.exercises.map((ex, i) => ({
                    ...parseExercise(ex),
                    order: i,
                  })),
                },
              },
            ],
          },
        },
      });
    }
  } else {
    console.log("  ✓ Ya existen rutinas; se omiten para no recrear las eliminadas.");
  }

  const name = process.env.SEED_ADMIN_NAME || "Administrador";
  const dni = normalizePhone(process.env.SEED_ADMIN_DNI || "");
  const phone = normalizePhone(process.env.SEED_ADMIN_PHONE || "");

  if (!phone || !dni || dni.length < 4) {
    console.warn(
      "⚠  No se creó el administrador: configurá SEED_ADMIN_PHONE y SEED_ADMIN_DNI (mín. 4 dígitos) en el .env y volvé a ejecutar el seed.",
    );
  } else {
    const existing = await prisma.user.findUnique({ where: { phone } });
    if (existing) {
      console.log(`✓ El administrador con celular ${phone} ya existe; se omite.`);
    } else {
      // PIN inicial seguro: usa SEED_ADMIN_PIN si está definido; si no, genera uno aleatorio.
      const pin =
        (process.env.SEED_ADMIN_PIN && String(process.env.SEED_ADMIN_PIN).trim()) ||
        generatePin();
      const pinHash = await bcrypt.hash(pin, 10);

      await prisma.user.create({
        data: {
          phone,
          dni,
          name,
          role: "ADMIN",
          pinHash,
          mustChangePin: true,
        },
      });

      console.log("✔ Administrador creado");
      console.log(`   Celular: ${phone}`);
      console.log(`   DNI: ${dni}`);
      console.log(`   PIN INICIAL: ${pin}   ← guardalo ahora; se exige cambiarlo en el primer ingreso.`);
    }
  }

  console.log("✔ Seed completado.");
}

main()
  .catch((e) => {
    console.error("✖ Error en el seed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
