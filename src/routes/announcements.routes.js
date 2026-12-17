import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate, notFound } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { serializeAnnouncement } from "../lib/serialize.js";
import { computeMemberBilling } from "../lib/billing.js";
import { todayISO } from "../lib/dates.js";

const router = Router();

// Determina si un comunicado aplica a un usuario.
function appliesTo(announcement, user) {
  const a = announcement.audience;
  if (a === "all") return true;
  if (a === "expired") {
    const billing = computeMemberBilling(user, user.payments || [], todayISO());
    return billing.feeStatus === "VENCIDA";
  }
  if (a.startsWith("plan:")) return user.plan?.name === a.slice(5);
  if (a.startsWith("member:")) return String(user.id) === a.slice(7);
  return false;
}

// Indica si el comunicado está dentro de su ventana de publicación.
function isActive(announcement, now = new Date()) {
  if (announcement.startsAt && now < new Date(announcement.startsAt)) return false;
  if (announcement.endsAt && now > new Date(announcement.endsAt)) return false;
  return true;
}

// Convierte una fecha opcional en Date o null (ignora valores inválidos).
function toDateOrNull(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Listar comunicados.
// Admin/profesor ven todos (incluidos los programados); el socio ve solo
// los que le corresponden y están en su ventana de publicación.
router.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const list = await prisma.announcement.findMany({
      include: { author: true },
      orderBy: { createdAt: "desc" },
    });
    let result = list;
    if (_req.user.role === "MEMBER") {
      const user = await prisma.user.findUnique({
        where: { id: _req.user.id },
        include: {
          plan: true,
          payments: {
            where: { status: "PAID" },
            select: { id: true, date: true, status: true, cycles: true, billingMonth: true, periodStart: true, periodEnd: true },
          },
        },
      });
      result = list.filter((a) => appliesTo(a, user) && isActive(a));
    }
    return res.json({ ok: true, data: result.map(serializeAnnouncement) });
  }),
);

const announcementSchema = z.object({
  title: z.string().min(2),
  text: z.string().min(2),
  audience: z.string().min(1),
  startsAt: z.string().optional().nullable(),
  endsAt: z.string().optional().nullable(),
});

// Crear comunicado (solo admin).
router.post(
  "/",
  requireAuth,
  requireRole("ADMIN"),
  validate(announcementSchema),
  asyncHandler(async (req, res) => {
    const d = req.validated;
    const announcement = await prisma.announcement.create({
      data: {
        title: d.title.trim(),
        text: d.text.trim(),
        audience: d.audience,
        authorId: req.user.id,
        startsAt: toDateOrNull(d.startsAt),
        endsAt: toDateOrNull(d.endsAt),
      },
      include: { author: true },
    });
    return res.status(201).json({ ok: true, data: serializeAnnouncement(announcement) });
  }),
);

// Eliminar comunicado (solo admin).
router.delete(
  "/:id",
  requireAuth,
  requireRole("ADMIN"),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await prisma.announcement.findUnique({ where: { id } });
    if (!existing) throw notFound("Comunicado no encontrado");
    await prisma.announcement.delete({ where: { id } });
    return res.json({ ok: true, data: { deleted: true } });
  }),
);

export default router;
