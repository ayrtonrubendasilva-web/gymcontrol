# GYMCONTROL

Sistema de gestión de gimnasios. Versión de producción: API REST (Node.js + Express + Prisma), base de datos PostgreSQL y una SPA (HTML/CSS/JS) servida por el mismo backend.

- **Acceso:** celular + PIN (secreto, hasheado y modificable).
- **Roles:** Administrador, Profesor y Socio.
- **Sin correos electrónicos:** toda la identificación es por celular.

---

## Requisitos

- **Node.js 20+** (solo si corrés fuera de Docker).
- **PostgreSQL** (en Dokploy, como servicio aparte).
- **Docker + Docker Compose** (despliegue en Dokploy).

---

## Estructura

```
GYMCONTROL/
├── prisma/
│   ├── schema.prisma          # modelo de datos
│   ├── seed.js                # planes, rutinas y primer admin (PIN seguro)
│   └── migrations/            # migración SQL inicial
├── src/
│   ├── server.js              # arranque
│   ├── app.js                 # express + rutas + estáticos
│   ├── config.js              # variables de entorno
│   ├── lib/                   # prisma, auth, fechas, facturación, etc.
│   ├── middleware/            # auth (JWT) y manejo de errores
│   └── routes/                # auth, users, plans, routines, payments, attendance, evaluations, announcements, stats
├── public/                    # frontend (SPA)
├── Dockerfile
├── docker-compose.yml
├── .env.example               # plantilla (sí se versiona)
└── .env                       # tus valores reales (NO se versiona)
```

---

## Variables de entorno

Todas las credenciales van en `.env` (no en el código). Plantilla: `.env.example`.

| Variable | Descripción |
|---|---|
| `DATABASE_URL` | `postgresql://USUARIO:CLAVE@HOST:5432/base?schema=public` |
| `JWT_SECRET` | Secreto para firmar tokens. `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_HOURS` | Duración de la sesión (horas). Por defecto `12`. |
| `SEED_ADMIN_NAME` | Admin |
| `SEED_ADMIN_PHONE` | 3754410115 |
| `SEED_ADMIN_DNI` | 48652553 |
| `SEED_ADMIN_PIN` | *(opcional)* PIN inicial fijo. Si se deja vacío, el seed genera uno aleatorio seguro. |

### Conexión a tu PostgreSQL (Dokploy)

- Host: `gym-thunder-kyzcla`
- Puerto: `5432`
- Base: `thunder_db`
- Usuario: `administrador`
- Contraseña: **configurarla de forma segura** (secreto en Dokploy, no en texto plano en el repo).

---

## Proceso de inicialización segura (primer administrador)

1. Completá en el `.env` (o como secretos de Dokploy) `SEED_ADMIN_NAME`, `SEED_ADMIN_PHONE` y `SEED_ADMIN_DNI`.
2. Al arrancar el contenedor se ejecuta el seed:
   - Crea los planes y rutinas base.
   - Crea el administrador con un **PIN inicial seguro** (aleatorio de 6 dígitos, o el que fijes en `SEED_ADMIN_PIN`).
   - Imprime el PIN **una sola vez** en el log del deploy.
3. En el **primer ingreso**, el sistema obliga al administrador a **cambiar el PIN**.

> Si no configuraste `SEED_ADMIN_PHONE`/`SEED_ADMIN_DNI`, el seed crea planes y rutinas pero **omite** al administrador (lo indica en el log). Completá los valores y volvé a correr el seed:
> `docker compose exec app npx prisma db seed`

### Recuperar un PIN perdido (desde el servidor)

Si un administrador pierde su PIN y no puede entrar, ejecutá dentro del contenedor:

```bash
docker compose exec app node scripts/reset-pin.js <celular>
# ejemplo:
docker compose exec app node scripts/reset-pin.js 1150000000
```

Esto genera un PIN nuevo (o podés indicarlo como tercer argumento) y lo imprime. El usuario deberá cambiarlo en su próximo ingreso.

---

## Migraciones y seed (base vacía)

La base de datos llega **vacía**; el proyecto crea las tablas con Prisma:

```bash
npx prisma migrate deploy   # crea las tablas (migración inicial)
npx prisma db seed          # planes + rutinas + admin inicial
```

El `Dockerfile` ejecuta ambos automáticamente al arrancar (el seed es idempotente).

---

## Despliegue en Dokploy (Docker Compose)

1. En Dokploy, creá un servicio **Docker Compose** apuntando a este repo.
2. Configurá las variables de entorno del servicio (o secretos):
   - `DATABASE_URL`, `JWT_SECRET`, y opcionalmente las de seed.
3. Desplegá. El contenedor:
   - aplica migraciones,
   - ejecuta el seed,
   - escucha en el puerto **3000**.

> La base de datos es un servicio aparte en Dokploy. La app se conecta por su host interno (`gym-thunder-kyzcla`). Asegurate de que ambos servicios estén en la misma red interna de Dokploy.

---

## Primer acceso

1. Abrí `http://TU_DOMINIO`.
2. Ingresá con el **celular** del administrador y el **PIN inicial** (del log del seed).
3. Te pedirá **cambiar el PIN** en el primer ingreso.
4. Desde el panel creás socios y profesores; cada uno recibe su **PIN inicial** (se muestra una sola vez) y deberá cambiarlo al entrar.

---

## Roles y permisos

| Acción | Admin | Profesor | Socio |
|---|---|---|---|
| Socios / profesores (CRUD + reset PIN) | ✅ | ✅ (solo socios) | ❌ |
| Planes | ✅ | ❌ | ❌ |
| Cobros (registrar, confirmar, editar) | ✅ | ❌ | ❌ |
| Pagar / informar pago | ❌ | ❌ | ✅ (propio) |
| Asistencias | ✅ (por DNI) | ✅ (por DNI) | ✅ (propia, 1 por día) |
| Rutinas | ✅ | ✅ | ✅ (solo ver la suya) |
| Evaluaciones | ✅ | ✅ | ❌ (ve las suyas) |
| Comunicados | ✅ (crear) | ✅ (ver) | ✅ (ver los suyos) |

---

## API (resumen)

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/login` | Login `{ phone, pin }` (cookie httpOnly) |
| POST | `/api/auth/logout` | Cierra sesión |
| GET | `/api/auth/me` | Usuario actual |
| POST | `/api/auth/change-pin` | Cambiar PIN `{ currentPin, newPin }` |
| GET/POST | `/api/users` | Listar / crear socios y profesores |
| PATCH/DELETE | `/api/users/:id` | Editar / dar de baja |
| POST | `/api/users/:id/reactivate` | Reactivar |
| POST | `/api/users/:id/reset-pin` | Resetear PIN (admin) `{ newPin? }` |
| GET/PUT | `/api/users/:id/routine` | Rutina asignada + días personalizados |
| GET/POST | `/api/plans` | Planes |
| PATCH/DELETE | `/api/plans/:id` | Editar / eliminar (con reasignación) |
| GET/POST | `/api/routines` | Rutinas |
| GET/POST | `/api/payments` | Cobros (admin) |
| GET/POST | `/api/payments/mine` | Cobros del socio |
| PATCH | `/api/payments/:id` | Editar cobro |
| POST | `/api/payments/:id/confirm` | Confirmar pendiente (acredita días) |
| POST | `/api/payments/:id/reject` | Rechazar |
| GET/POST | `/api/attendance` | Asistencias |
| POST | `/api/attendance/self` | Registro propio del socio |
| GET/POST | `/api/evaluations` | Evaluaciones |
| GET/POST | `/api/announcements` | Comunicados |
| GET | `/api/stats` | Métricas del dashboard |

---

## Notas de seguridad

- El PIN se guarda **hasheado** con bcrypt. El acceso por PIN tiene bloqueo tras 5 intentos fallidos y rate-limit en el login.
- El PIN inicial es **aleatorio y seguro** (6 dígitos), se muestra una sola vez y se **fuerza su cambio** en el primer ingreso.
- La contraseña de la base de datos debe configurarse como **secreto** (Dokploy), nunca en el repositorio.
- Las fechas "de negocio" se guardan como `YYYY-MM-DD` (sin zona horaria) para evitar errores de fecha.
- Mercado Pago está **simulado** (se acredita al instante). Efectivo y otras billeteras quedan **pendientes de confirmación** del administrador.
