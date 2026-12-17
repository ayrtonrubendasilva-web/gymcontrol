-- ─────────────────────────────────────────────────────────────
-- Limpieza total para comenzar a cargar datos reales.
--
-- Esta migración se ejecuta UNA sola vez por base de datos.
-- Elimina socios, profesores, pagos, asistencias, evaluaciones,
-- comunicados, planes y rutinas de prueba, y deja un único
-- administrador con el celular 3754469446.
--
-- El PIN inicial se entrega aparte al administrador y se exige
-- cambiarlo en el primer ingreso.
-- ─────────────────────────────────────────────────────────────

-- 1. Datos dependientes de usuarios / catálogos.
DELETE FROM "Announcement";
DELETE FROM "Payment";
DELETE FROM "Attendance";
DELETE FROM "Evaluation";
DELETE FROM "MemberExercise";
DELETE FROM "MemberRoutineDay";
DELETE FROM "Exercise";
DELETE FROM "RoutineDay";
DELETE FROM "Routine";
DELETE FROM "Plan";

-- 2. Dejar un único administrador y configurar su acceso.
DO $$
DECLARE
  admin_id INTEGER;
BEGIN
  SELECT id
    INTO admin_id
    FROM "User"
   WHERE role = 'ADMIN'
   ORDER BY id ASC
   LIMIT 1;

  IF admin_id IS NULL THEN
    -- Caso excepcional: no había ningún administrador.
    DELETE FROM "User";

    INSERT INTO "User" (
      "phone",
      "pinHash",
      "role",
      "name",
      "dni",
      "status",
      "deactivatedManually",
      "loginAttempts",
      "mustChangePin",
      "createdAt",
      "updatedAt"
    ) VALUES (
      '3754469446',
      '$2a$10$UaVG2acs79ZSaylVH9OIOev2rilPt7dwUN.On7bJtI8QouBPX1OBi',
      'ADMIN',
      'Administrador',
      '00000000',
      'ACTIVE',
      false,
      0,
      true,
      NOW(),
      NOW()
    )
    RETURNING id INTO admin_id;
  ELSE
    -- Eliminar todos los demás usuarios (socios, profesores y admins extra).
    DELETE FROM "User" WHERE id <> admin_id;

    UPDATE "User"
       SET "phone" = '3754469446',
           "pinHash" = '$2a$10$UaVG2acs79ZSaylVH9OIOev2rilPt7dwUN.On7bJtI8QouBPX1OBi',
           "status" = 'ACTIVE',
           "deactivatedManually" = false,
           "loginAttempts" = 0,
           "lockedUntil" = NULL,
           "mustChangePin" = true,
           "updatedAt" = NOW()
     WHERE id = admin_id;
  END IF;
END $$;
