-- Reglas de cobro mensual (días 1 al 10), teléfono opcional para socios
-- y trazabilidad del período abonado. Migración aditiva: no elimina datos.

-- El teléfono es opcional para socios (PostgreSQL permite múltiples NULL en UNIQUE).
ALTER TABLE "User" ALTER COLUMN "phone" DROP NOT NULL;

-- Distingue una baja manual del administrador de la mora automática.
ALTER TABLE "User" ADD COLUMN "deactivatedManually" BOOLEAN NOT NULL DEFAULT false;

-- Período mensual que cubre cada cobro.
ALTER TABLE "Payment" ADD COLUMN "billingMonth" TEXT;
ALTER TABLE "Payment" ADD COLUMN "periodStart" TEXT;
ALTER TABLE "Payment" ADD COLUMN "periodEnd" TEXT;

-- Completar pagos existentes a partir de su fecha (sin modificarlos ni borrarlos).
UPDATE "Payment"
SET "billingMonth" = substring("date" from 1 for 7)
WHERE "billingMonth" IS NULL
  AND "date" ~ '^[0-9]{4}-[0-9]{2}';

UPDATE "Payment"
SET "periodStart" = "billingMonth" || '-01'
WHERE "periodStart" IS NULL
  AND "billingMonth" IS NOT NULL;

UPDATE "Payment"
SET "periodEnd" = to_char(
      (
        date_trunc('month', to_date("billingMonth" || '-01', 'YYYY-MM-DD'))
        + interval '1 month' * GREATEST("cycles", 1)
        - interval '1 day'
      ),
      'YYYY-MM-DD'
    )
WHERE "periodEnd" IS NULL
  AND "billingMonth" IS NOT NULL;

CREATE INDEX "Payment_userId_billingMonth_idx" ON "Payment"("userId", "billingMonth");

-- Los socios que ya estaban INACTIVE antes de esta regla se conservan como baja manual
-- para no reactivarlos por error durante la sincronización automática.
UPDATE "User"
SET "deactivatedManually" = true
WHERE "role" = 'MEMBER' AND "status" = 'INACTIVE';
