// ── Reglas de cobro mensual del gimnasio (zona horaria de Argentina) ──
// La cuota de cada mes se abona entre el día 1 y el 10.
// - Día 1 al 10: si la cuota del mes aún no está paga, el socio permanece
//   ACTIVO en período de gracia (siempre que no tenga meses anteriores impagos).
// - Día 11 en adelante: si la cuota del mes no está paga, pasa a INACTIVO.
// - Un pago confirmado (PAID) cubre uno o más meses consecutivos y reactiva
//   automáticamente al socio si regulariza toda la deuda.
import { prisma } from "./prisma.js";
import { todayISO } from "./dates.js";

const pad = (n) => String(n).padStart(2, "0");

export const USER_BILLING_INCLUDE = {
  plan: true,
  routine: true,
  customRoutineDays: { select: { id: true }, take: 1 },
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
    orderBy: { date: "asc" },
  },
};

export function isValidMonthKey(value) {
  if (!/^\d{4}-\d{2}$/.test(String(value || ""))) return false;
  const m = Number(String(value).slice(5, 7));
  return m >= 1 && m <= 12;
}

export function monthOf(dateISO) {
  const s = String(dateISO || "");
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : "";
}

export function monthIndex(monthKey) {
  const [y, m] = String(monthKey).split("-").map(Number);
  return y * 12 + (m - 1);
}

export function monthKeyFromIndex(index) {
  const y = Math.floor(index / 12);
  const m = index % 12;
  return `${y}-${pad(m + 1)}`;
}

export function addMonths(monthKey, count) {
  return monthKeyFromIndex(monthIndex(monthKey) + Number(count || 0));
}

export function monthStartISO(monthKey) {
  return `${monthKey}-01`;
}

export function monthEndISO(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthKey}-${pad(lastDay)}`;
}

// Fecha límite de pago del mes (día 10).
export function monthDueDateISO(monthKey) {
  return `${monthKey}-10`;
}

export function monthLabel(monthKey) {
  if (!isValidMonthKey(monthKey)) return "";
  const [y, m] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("es-AR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function paymentBillingMonth(payment, fallbackToday = todayISO()) {
  const candidates = [
    payment?.billingMonth,
    monthOf(payment?.periodStart),
    monthOf(payment?.date),
  ];
  for (const c of candidates) if (isValidMonthKey(c)) return c;
  return monthOf(fallbackToday);
}

export function paymentCoveredMonths(payment, fallbackToday = todayISO()) {
  const first = paymentBillingMonth(payment, fallbackToday);
  const count = Math.max(1, Number(payment?.cycles || 1));
  return Array.from({ length: count }, (_, i) => addMonths(first, i));
}

export function periodFromBillingMonth(billingMonth, cycles = 1) {
  const months = Math.max(1, Number(cycles || 1));
  return {
    start: monthStartISO(billingMonth),
    end: monthEndISO(addMonths(billingMonth, months - 1)),
    lastMonth: addMonths(billingMonth, months - 1),
  };
}

export function paymentPeriod(payment, fallbackToday = todayISO()) {
  const first = paymentBillingMonth(payment, fallbackToday);
  const months = Math.max(1, Number(payment?.cycles || 1));
  return {
    billingMonth: first,
    cycles: months,
    start: monthStartISO(first),
    end: monthEndISO(addMonths(first, months - 1)),
    lastMonth: addMonths(first, months - 1),
  };
}

export function getBillingStartMonth(user, paidPayments = [], today = todayISO()) {
  const currentMonth = monthOf(today);
  const candidates = [monthOf(user?.joinedAt), monthOf(user?.periodStart)];
  for (const c of candidates) {
    if (isValidMonthKey(c) && monthIndex(c) <= monthIndex(currentMonth)) return c;
  }
  const paidMonths = paidPayments
    .filter((p) => !p.status || p.status === "PAID")
    .flatMap((p) => paymentCoveredMonths(p, today))
    .sort();
  if (paidMonths.length && monthIndex(paidMonths[0]) <= monthIndex(currentMonth)) {
    return paidMonths[0];
  }
  return currentMonth;
}

// Calcula todo el estado de cobro de un socio a partir de sus pagos confirmados.
export function computeMemberBilling(user, paidPayments = [], today = todayISO()) {
  const safeToday = /^\d{4}-\d{2}-\d{2}$/.test(String(today || "")) ? today : todayISO();
  const currentMonth = monthOf(safeToday);
  const day = Number(safeToday.slice(8, 10));
  const startMonth = getBillingStartMonth(user, paidPayments, safeToday);

  const paidMonths = new Set();
  for (const p of paidPayments) {
    if (p.status && p.status !== "PAID") continue;
    for (const m of paymentCoveredMonths(p, safeToday)) paidMonths.add(m);
  }

  // Meses impagos desde el alta del socio hasta el mes actual.
  const unpaidMonths = [];
  const startIdx = monthIndex(startMonth);
  const currentIdx = monthIndex(currentMonth);
  for (let i = startIdx; i <= currentIdx; i++) {
    const m = monthKeyFromIndex(i);
    if (!paidMonths.has(m)) unpaidMonths.push(m);
  }

  const overdueMonths = unpaidMonths.filter(
    (m) => monthIndex(m) < currentIdx || (m === currentMonth && day >= 11),
  );
  const hasOverdue = overdueMonths.length > 0;

  const paidIdx = [...paidMonths].map(monthIndex).sort((a, b) => a - b);
  const latestPaidIdx = paidIdx.length ? paidIdx[paidIdx.length - 1] : null;

  // Próximo mes a abonar: el impago más antiguo o el mes siguiente al último pago.
  const nextDueMonth =
    unpaidMonths[0] || (latestPaidIdx !== null ? monthKeyFromIndex(latestPaidIdx + 1) : currentMonth);

  let periodStart = null;
  let periodEnd = null;
  if (latestPaidIdx !== null) {
    let runStart = latestPaidIdx;
    while (paidMonths.has(monthKeyFromIndex(runStart - 1))) runStart -= 1;
    periodStart = monthStartISO(monthKeyFromIndex(runStart));
    periodEnd = monthDueDateISO(monthKeyFromIndex(latestPaidIdx + 1));
  }

  const paidWithDates = paidPayments
    .filter((p) => !p.status || p.status === "PAID")
    .map((p) => p.date)
    .filter(Boolean)
    .sort();
  const lastPaymentDate = paidWithDates.length ? paidWithDates[paidWithDates.length - 1] : null;

  const hasPlan = Boolean(user?.planId);
  const manuallyDeactivated = Boolean(user?.deactivatedManually);
  const feeAmount = hasPlan ? Number(user?.plan?.price || 0) : null;

  let feeStatus = "AL_DIA";
  if (!hasPlan) feeStatus = "SIN_PLAN";
  else if (unpaidMonths.length === 0) feeStatus = "AL_DIA";
  else if (hasOverdue) feeStatus = "VENCIDA";
  else feeStatus = "PENDIENTE";

  const FEE_LABEL = {
    AL_DIA: "Al día",
    PENDIENTE: "Cuota pendiente",
    VENCIDA: "Cuota vencida",
    SIN_PLAN: "Sin plan",
  };

  let effectiveStatus;
  let membershipStatus;
  let accessAllowed = false;
  let accessReason = null;
  let accessMessage = null;

  if (manuallyDeactivated) {
    effectiveStatus = "INACTIVE";
    membershipStatus = "Inactivo";
    accessReason = "SOCIO INACTIVO";
    accessMessage = "Socio inactivo. La administración debe rehabilitar la cuenta.";
  } else if (!hasPlan) {
    effectiveStatus = "INACTIVE";
    membershipStatus = "Sin plan";
    accessReason = "SIN PLAN ASIGNADO";
    accessMessage = "El socio no tiene un plan asignado.";
  } else if (feeStatus === "VENCIDA") {
    effectiveStatus = "INACTIVE";
    membershipStatus = "Cuota vencida";
    accessReason = "CUOTA VENCIDA";
    accessMessage = "Cuota vencida. Regularizá el pago para ingresar.";
  } else {
    effectiveStatus = "ACTIVE";
    membershipStatus = FEE_LABEL[feeStatus];
    accessAllowed = true;
    if (feeStatus === "PENDIENTE") {
      accessMessage = "Cuota pendiente dentro del período de gracia (hasta el día 10).";
    }
  }

  return {
    today: safeToday,
    currentMonth,
    day,
    billingStartMonth: startMonth,
    feeStatus,
    feeStatusLabel: FEE_LABEL[feeStatus],
    membershipStatus,
    effectiveStatus,
    manuallyDeactivated,
    hasPlan,
    feeAmount,
    paidCurrentMonth: paidMonths.has(currentMonth),
    paidMonths: [...paidMonths].sort(),
    unpaidMonths,
    overdueMonths,
    unpaidCount: unpaidMonths.length,
    overdueCount: overdueMonths.length,
    debtAmount: feeAmount != null ? feeAmount * unpaidMonths.length : 0,
    overdueAmount: feeAmount != null ? feeAmount * overdueMonths.length : 0,
    oldestUnpaidMonth: unpaidMonths[0] || null,
    nextDueMonth,
    nextDueDate: monthDueDateISO(nextDueMonth),
    periodStart,
    periodEnd,
    lastPaymentDate,
    accessAllowed,
    accessReason,
    accessMessage,
  };
}

// Datos que se actualizan en User para mantener la BD sincronizada con la regla.
export function billingUserUpdate(user, today = todayISO()) {
  const state = computeMemberBilling(user, user.payments || [], today);
  return {
    state,
    update: {
      status: state.effectiveStatus,
      periodStart: state.periodStart,
      periodEnd: state.periodEnd,
    },
  };
}

function needsUserUpdate(user, update) {
  return (
    user.status !== update.status ||
    (user.periodStart || null) !== (update.periodStart || null) ||
    (user.periodEnd || null) !== (update.periodEnd || null)
  );
}

// Sincroniza un socio dentro de una transacción existente.
export async function syncMemberBillingInTx(tx, userId, today = todayISO()) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    include: USER_BILLING_INCLUDE,
  });
  if (!user || user.role !== "MEMBER") return user;
  const { update } = billingUserUpdate(user, today);
  await tx.user.update({ where: { id: userId }, data: update });
  return { ...user, ...update };
}

// Sincroniza todos los socios (al iniciar, periódicamente y antes de consultar).
export async function syncAllMembersBilling(today = todayISO()) {
  const members = await prisma.user.findMany({
    where: { role: "MEMBER" },
    include: USER_BILLING_INCLUDE,
  });
  let changed = 0;
  for (const member of members) {
    const { update } = billingUserUpdate(member, today);
    if (needsUserUpdate(member, update)) {
      await prisma.user.update({ where: { id: member.id }, data: update });
      changed += 1;
    }
  }
  return changed;
}

// Bloqueo por socio para evitar pagos duplicados en solicitudes concurrentes.
export async function lockMemberBilling(tx, userId) {
  // $executeRaw (no $queryRaw): pg_advisory_xact_lock devuelve "void", que
  // Prisma no puede deserializar como columna de resultado.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(CAST(${userId} AS BIGINT))`;
}

export function monthsOverlap(monthA, cyclesA, monthB, cyclesB) {
  const a1 = monthIndex(monthA);
  const a2 = a1 + Math.max(1, Number(cyclesA || 1)) - 1;
  const b1 = monthIndex(monthB);
  const b2 = b1 + Math.max(1, Number(cyclesB || 1)) - 1;
  if (a2 < b1 || b2 < a1) return null;
  return monthKeyFromIndex(Math.max(a1, b1));
}

// Busca un pago activo (confirmado o pendiente) que se superponga con el período pedido.
export function findOverlappingPayment(payments, billingMonth, cycles, excludeId = null) {
  for (const p of payments) {
    if (excludeId && p.id === excludeId) continue;
    if (!["PAID", "PENDING", "PENDING_CONFIRMATION"].includes(p.status)) continue;
    const overlap = monthsOverlap(
      paymentBillingMonth(p),
      Math.max(1, Number(p.cycles || 1)),
      billingMonth,
      cycles,
    );
    if (overlap) return { payment: p, month: overlap };
  }
  return null;
}

export function defaultBillingMonthFor(user, paidPayments = [], today = todayISO()) {
  const state = computeMemberBilling(user, paidPayments, today);
  return state.oldestUnpaidMonth || state.nextDueMonth || state.currentMonth;
}
