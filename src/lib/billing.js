// ── Lógica de facturación / cobertura de membresía ──
import { prisma } from "./prisma.js";
import { todayISO, addDaysISO } from "./dates.js";

// Calcula el nuevo período de cobertura al acreditar `cycles` cuotas del plan.
// - Si la cobertura sigue vigente, se acumula desde el vencimiento actual.
// - Si está vencida (o no tiene), arranca desde hoy.
export function computeCoverage(user, plan, cycles = 1) {
  const today = todayISO();
  const days = (plan.durationDays || 30) * Number(cycles || 1);
  const end = user.periodEnd;
  const stillValid = end && end >= today;
  if (stillValid) {
    return {
      periodStart: user.periodStart || today,
      periodEnd: addDaysISO(end, days),
    };
  }
  return { periodStart: today, periodEnd: addDaysISO(today, days) };
}

// Extiende la cobertura de un usuario (acredita días) y devuelve el usuario actualizado.
export async function extendCoverage(userId, planId, cycles = 1) {
  const [user, plan] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.plan.findUnique({ where: { id: planId } }),
  ]);
  if (!user || !plan) throw new Error("Usuario o plan no encontrado");
  const { periodStart, periodEnd } = computeCoverage(user, plan, cycles);
  return prisma.user.update({
    where: { id: userId },
    data: { periodStart, periodEnd },
  });
}

// Acredita las cuotas de un cobro si corresponde (una sola vez por cobro).
export async function creditPaymentIfNeeded(paymentId) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { user: true },
  });
  if (!payment || payment.credited) return payment;

  const plan = await prisma.plan.findUnique({ where: { id: payment.user.planId } });
  if (!plan) return payment;

  await extendCoverage(payment.userId, plan.id, payment.cycles);

  return prisma.payment.update({
    where: { id: paymentId },
    data: { credited: true },
    include: { user: true },
  });
}
