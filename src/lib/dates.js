// ── Helpers de fechas (solo fecha, sin problemas de zona horaria) ──
// Todas las fechas "de negocio" se guardan como string ISO YYYY-MM-DD.

const pad = (n) => String(n).padStart(2, "0");

// Fecha de hoy en la zona horaria local del servidor.
export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Suma (o resta) días a una fecha ISO.
export function addDaysISO(iso, days) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days || 0)));
  return dt.toISOString().slice(0, 10);
}

// ISO "2026-12-15" -> "15/12/2026"
export function toDisplayDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-");
  return `${d}/${m}/${y}`;
}

// "15/12/2026" -> "2026-12-15" (acepta también ISO)
export function toISODate(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [d, m, y] = s.split("/");
  if (!y || !m || !d) return "";
  return `${y}-${pad(parseInt(m, 10))}-${pad(parseInt(d, 10))}`;
}

// Normaliza una hora libre tipo "1717" o "7:5" a "HH:MM".
export function formatClock(value) {
  const raw = String(value || "").trim();
  if (!raw) return "—";
  if (/^\d{1,2}:\d{1,2}$/.test(raw)) {
    const [h, m] = raw.split(":");
    return `${pad(parseInt(h, 10))}:${pad(parseInt(m, 10))}`;
  }
  if (/^\d{3,4}$/.test(raw)) {
    const digits = raw.padStart(4, "0");
    return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  }
  return raw;
}

// Estado de membresía derivado (no se guarda en BD).
// Devuelve "Activo" | "Por vencer" | "Vencido" | "Inactivo".
export function membershipStatus(user) {
  if (user.status === "INACTIVE") return "Inactivo";
  const end = user.periodEnd;
  if (!end) return "Activo";
  const today = todayISO();
  const daysLeft = diffDaysISO(today, end);
  if (daysLeft < 0) return "Vencido";
  if (daysLeft <= 5) return "Por vencer";
  return "Activo";
}

export function diffDaysISO(fromISO, toISO) {
  const a = new Date(`${fromISO}T00:00:00Z`);
  const b = new Date(`${toISO}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}
