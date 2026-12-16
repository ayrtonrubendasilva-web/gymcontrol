import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { todayISO, membershipStatus } from "../lib/dates.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  asyncHandler(async (_req, res) => {
    const today = todayISO();
    const monthStart = `${today.slice(0, 7)}-01`;

    const [members, plans, payments, pending, overduePay, attendancesToday, teachers] =
      await Promise.all([
        prisma.user.findMany({ where: { role: "MEMBER" }, include: { plan: true } }),
        prisma.plan.count(),
        prisma.payment.findMany({
          where: { status: "PAID", date: { gte: monthStart, lte: today } },
        }),
        prisma.payment.findMany({ where: { status: "PENDING_CONFIRMATION" } }),
        prisma.payment.findMany({ where: { status: "OVERDUE" } }),
        prisma.attendance.count({ where: { date: today } }),
        prisma.user.count({ where: { role: "TEACHER" } }),
      ]);

    const byStatus = {
      Activo: 0,
      "Por vencer": 0,
      Vencido: 0,
      Inactivo: 0,
    };
    for (const m of members) byStatus[membershipStatus(m)] += 1;

    const sum = (arr) => arr.reduce((acc, p) => acc + Number(p.amount), 0);

    return res.json({
      ok: true,
      data: {
        members: {
          total: members.length,
          ...byStatus,
        },
        teachers: teachers,
        plans: plans,
        payments: {
          collectedThisMonth: sum(payments),
          collectedCount: payments.length,
          pendingConfirmation: sum(pending),
          pendingCount: pending.length,
          overdue: sum(overduePay),
          overdueCount: overduePay.length,
        },
        attendance: { today: attendancesToday },
      },
    });
  }),
);

export default router;
