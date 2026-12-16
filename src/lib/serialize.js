// ── Serializadores: convierten registros de Prisma a la forma que usa el front ──
import { membershipStatus } from "./dates.js";

const money = (n) => Number(n ?? 0);

export function serializeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    dni: user.dni,
    phone: user.phone,
    role: user.role,
    status: user.status,
    membershipStatus: membershipStatus(user),
    specialty: user.specialty || null,
    planId: user.planId,
    planName: user.plan?.name || null,
    joinedAt: user.joinedAt,
    periodStart: user.periodStart,
    periodEnd: user.periodEnd,
    routineId: user.routineId,
    routineName: user.routine?.name || null,
    mustChangePin: user.mustChangePin,
    createdAt: user.createdAt,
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

export function serializePayment(p) {
  if (!p) return null;
  return {
    id: p.id,
    userId: p.userId,
    memberId: p.userId,
    memberName: p.user?.name || "Socio eliminado",
    memberDni: p.user?.dni || null,
    amount: money(p.amount),
    date: p.date,
    method: p.method,
    status: p.status,
    note: p.note,
    cycles: p.cycles,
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
  const out = { id: r.id, name: r.name, desc: r.desc };
  if (withDays && r.days) {
    out.days = r.days.map((d) => ({
      id: d.id,
      day: d.day,
      exercises: (d.exercises || []).sort((a, b) => a.order - b.order).map(serializeExercise),
    }));
  }
  return out;
}

export function serializeAttendance(a) {
  if (!a) return null;
  return {
    id: a.id,
    userId: a.userId,
    memberId: a.userId,
    memberName: a.user?.name || "Socio eliminado",
    memberDni: a.user?.dni || null,
    date: a.date,
    time: a.time,
    method: a.method,
  };
}

export function serializeEvaluation(e) {
  if (!e) return null;
  return {
    id: e.id,
    userId: e.userId,
    memberId: e.userId,
    memberName: e.user?.name || "Socio eliminado",
    memberDni: e.user?.dni || null,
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
    createdAt: a.createdAt,
    authorName: a.author?.name || null,
  };
}
