// ── Serializadores: convierten registros de Prisma a la forma que usa el front ──
import { todayISO } from "./dates.js";
import { computeMemberBilling, paymentPeriod } from "./billing.js";

const money = (n) => Number(n ?? 0);

export function serializeUser(user, today = todayISO()) {
  if (!user) return null;
  const base = {
    id: user.id,
    name: user.name,
    dni: user.dni,
    phone: user.phone || null,
    role: user.role,
    status: user.status,
    deactivatedManually: Boolean(user.deactivatedManually),
    specialty: user.specialty || null,
    planId: user.planId,
    planName: user.plan?.name || null,
    joinedAt: user.joinedAt,
    routineId: user.routineId,
    routineName: user.routine?.name || (user.customRoutineDays?.length ? "Personalizada" : null),
    customRoutine: Boolean(user.customRoutineDays?.length),
    mustChangePin: user.mustChangePin,
    createdAt: user.createdAt,
  };

  if (user.role !== "MEMBER") {
    return {
      ...base,
      membershipStatus: user.status === "INACTIVE" ? "Inactivo" : "Activo",
      periodStart: user.periodStart,
      periodEnd: user.periodEnd,
      feeStatus: null,
      feeStatusLabel: null,
    };
  }

  const billing = computeMemberBilling(user, user.payments || [], today);
  return {
    ...base,
    ...billing,
    // La UI muestra siempre los textos en español; los códigos quedan solo para lógica interna.
    status: billing.effectiveStatus,
  };
}

export function serializePlan(plan) {
  if (!plan) return null;
  return {
    id: plan.id,
    name: plan.name,
    price: money(plan.price),
    durationDays: plan.durationDays,
    desc: plan.desc,
    active: plan.active,
    memberCount: plan.users?.length ?? 0,
  };
}

export function serializePayment(p, today = todayISO()) {
  if (!p) return null;
  const period = paymentPeriod(p, today);
  return {
    id: p.id,
    userId: p.userId,
    memberId: p.userId,
    memberName: p.user?.name || "Socio eliminado",
    memberDni: p.user?.dni || null,
    memberPhone: p.user?.phone || null,
    amount: money(p.amount),
    date: p.date,
    method: p.method,
    status: p.status,
    note: p.note,
    cycles: p.cycles,
    billingMonth: period.billingMonth,
    periodStart: period.start,
    periodEnd: period.end,
    credited: p.credited,
  };
}

export function serializeExercise(ex) {
  return {
    id: ex.id,
    name: ex.name,
    sets: ex.sets,
    reps: ex.reps,
    restSeconds: ex.restSeconds,
    order: ex.order,
  };
}

export function serializeRoutine(r, { withDays = true } = {}) {
  if (!r) return null;
  const out = {
    id: r.id,
    name: r.name,
    desc: r.desc,
    authorRole: r.authorRole || null,
    authorName: r.authorName || null,
  };
  if (withDays && r.days) {
    out.days = r.days.map((d) => ({
      id: d.id,
      day: d.day,
      exercises: (d.exercises || []).sort((a, b) => a.order - b.order).map(serializeExercise),
    }));
  }
  return out;
}

export function serializeAttendance(a, { hidePhone = false } = {}) {
  if (!a) return null;
  return {
    id: a.id,
    userId: a.userId,
    memberId: a.userId,
    memberName: a.user?.name || "Socio eliminado",
    memberDni: a.user?.dni || null,
    memberPhone: hidePhone ? null : a.user?.phone || null,
    date: a.date,
    time: a.time,
    method: a.method,
  };
}

export function serializeEvaluation(e, { hidePhone = false } = {}) {
  if (!e) return null;
  return {
    id: e.id,
    userId: e.userId,
    memberId: e.userId,
    memberName: e.user?.name || "Socio eliminado",
    memberDni: e.user?.dni || null,
    memberPhone: hidePhone ? null : e.user?.phone || null,
    date: e.date,
    weight: e.weight,
    height: e.height,
    bodyFat: e.bodyFat,
    waist: e.waist,
    notes: e.notes,
  };
}

export function serializeAnnouncement(a) {
  if (!a) return null;
  return {
    id: a.id,
    title: a.title,
    text: a.text,
    audience: a.audience,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    createdAt: a.createdAt,
    authorName: a.author?.name || null,
  };
}
