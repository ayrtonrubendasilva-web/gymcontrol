-- Nuevo método de pago "Transferencia" y autor de rutinas.
-- Migración aditiva: no elimina datos.

-- Método de pago por transferencia bancaria.
ALTER TYPE "PaymentMethod" ADD VALUE 'TRANSFER';

-- Autor de cada rutina (admin o profesor) para mostrarlo en la interfaz.
ALTER TABLE "Routine" ADD COLUMN "authorRole" TEXT;
ALTER TABLE "Routine" ADD COLUMN "authorName" TEXT;

-- Las rutinas existentes (creadas por el seed / admin) se marcan como del admin.
UPDATE "Routine"
SET "authorRole" = 'ADMIN',
    "authorName" = 'Administrador'
WHERE "authorRole" IS NULL;
