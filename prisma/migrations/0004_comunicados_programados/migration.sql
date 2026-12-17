-- Programación de comunicados (visible desde / hasta). Migración aditiva.
ALTER TABLE "Announcement" ADD COLUMN "startsAt" TIMESTAMP(3);
ALTER TABLE "Announcement" ADD COLUMN "endsAt" TIMESTAMP(3);
