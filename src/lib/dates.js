// ── Helpers de fechas (solo fecha, sin problemas de zona horaria) ──
// Todas las fechas "de negocio" se guardan como string ISO YYYY-MM-DD.
// Las fechas y horas se calculan siempre en la zona horaria de Argentina.

const pad = (n) => String(n).padStart(2, "0");

export const APP_TIMEZONE = process.env.APP_TIMEZONE || "America/Argentina/Buenos_Aires";

const dateParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return { year: get("year"), month: get("month"), day: get("day") };
};

// Fecha de hoy en Argentina (independiente de la zona horaria del servidor).
export function todayISO(date = new Date()) {
  const { year, month, day } = dateParts(date);
  return `${year}-${month}-${day}`;
}

// Hora actual en Argentina "HH:MM" (formato 24h).
export function nowTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get("hour")}:${get("minute")}`;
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

export function diffDaysISO(fromISO, toISO) {
  const a = new Date(`${fromISO}T00:00:00Z`);
  const b = new Date(`${toISO}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}
