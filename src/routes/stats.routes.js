import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { todayISO } from "../lib/dates.js";
import { computeMemberBilling, syncAllMembersBilling } from "../lib/billing.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  requireRole("ADMIN", "TEACHER"),
  asyncHandler(async (_req, res) => {
    await syncAllMembersBilling();
    const today = todayISO();
    const monthStart = `${today.slice(0, 7)}-01`;

    const [members, plans, payments, pending, overduePay, attendancesToday, teachers] =
      await Promise.all([
        prisma.user.findMany({
          where: { role: "MEMBER" },
          include: {
            plan: true,
            payments: {
              where: { status: "PAID" },
              select: {
                id: true,
                date: true,
                status: true,
                cycles: true,
                billingMonth: true,
                periodStart: true,
                periodEnd: true,
              },
            },
          },
        }),
        prisma.plan.count(),
        prisma.payment.findMany({
          where: { status: "PAID", date: { gte: monthStart, lte: today } },
        }),
        prisma.payment.findMany({
          where: { status: { in: ["PENDING_CONFIRMATION", "PENDING"] } },
        }),
        prisma.payment.findMany({ where: { status: "OVERDUE" } }),
        prisma.attendance.count({ where: { date: today } }),
        prisma.user.count({ where: { role: "TEACHER" } }),
      ]);

    const byStatus = {
      "Al día": 0,
      "Cuota pendiente": 0,
      "Cuota vencida": 0,
      Inactivo: 0,
      "Sin plan": 0,
    };
    let overdueMembersAmount = 0;
    let overdueMembersCount = 0;
    for (const m of members) {
      const state = computeMemberBilling(m, m.payments || [], today);
      byStatus[state.membershipStatus] = (byStatus[state.membershipStatus] || 0) + 1;
      if (state.overdueCount > 0) {
        overdueMembersCount += 1;
        overdueMembersAmount += state.overdueAmount;
      }
    }

    const sum = (arr) => arr.reduce((acc, p) => acc + Number(p.amount), 0);

    return res.json({
      ok: true,
      data: {
        today,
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
          overdueMembersAmount,
          overdueMembersCount,
        },
        attendance: { today: attendancesToday },
      },
    });
  }),
);

export default router;
