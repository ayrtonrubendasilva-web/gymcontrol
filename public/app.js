// ─────────────────────────────────────────────────────────────
// GYMCONTROL — Frontend (SPA)
// Consume la API REST (Express + PostgreSQL) del mismo servidor.
// Acceso: celular + PIN personal.
// ─────────────────────────────────────────────────────────────

/* ============================ API ============================ */
const api = {
  async request(method, url, body) {
    const opts = { method, headers: {}, credentials: "same-origin" };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch {
      throw new Error("No se pudo conectar con el servidor");
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* respuesta vacía */
    }
    if (!res.ok) {
      const err = new Error(data?.error || `Error ${res.status}`);
      err.status = res.status;
      err.details = data?.details;
      throw err;
    }
    return data?.data;
  },
  get: (url) => api.request("GET", url),
  post: (url, body) => api.request("POST", url, body),
  put: (url, body) => api.request("PUT", url, body),
  patch: (url, body) => api.request("PATCH", url, body),
  del: (url) => api.request("DELETE", url),
};

/* ========================== Helpers ========================== */
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }));

const money = (n) => "$ " + Number(n || 0).toLocaleString("es-AR");

const initials = (s) =>
  String(s || "")
    .split(" ")
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

// Los PIN son siempre numéricos: limpia cualquier letra o símbolo mientras
// se escribe y limita la longitud. Evita que el usuario pueda enviar texto.
function onlyDigitsInput(input, maxLength = 12) {
  if (!input) return;
  input.setAttribute("inputmode", "numeric");
  input.setAttribute("pattern", "[0-9]*");
  if (maxLength) input.maxLength = maxLength;
  input.addEventListener("input", () => {
    const cleaned = maxLength
      ? input.value.replace(/\D/g, "").slice(0, maxLength)
      : input.value.replace(/\D/g, "");
    if (cleaned !== input.value) input.value = cleaned;
  });
}

// ISO "2026-12-15" -> "15/12/2026"
const fmtDate = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).split("-");
  if (!d) return iso;
  return `${d}/${m}/${y}`;
};
// "15/12/2026" -> "2026-12-15"
const toISO = (v) => {
  const s = String(v || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [d, m, y] = s.split("/");
  if (!y || !m || !d) return "";
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
};
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
// ISO datetime -> "17/12/2026 14:30"
const fmtDateTime = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const PAY_STATUS = {
  PAID: "Pagado",
  PENDING: "Pendiente",
  PENDING_CONFIRMATION: "Pendiente de confirmación",
  OVERDUE: "Vencido",
  REJECTED: "Rechazado",
};
const PAY_METHOD = {
  MERCADO_PAGO: "Mercado Pago",
  TRANSFER: "Transferencia",
  CASH: "Efectivo",
  OTHER_WALLET: "Otra billetera",
};
const PAY_METHOD_OPTIONS = [
  { value: "MERCADO_PAGO", label: "Mercado Pago" },
  { value: "TRANSFER", label: "Transferencia" },
  { value: "CASH", label: "Efectivo" },
  { value: "OTHER_WALLET", label: "Otra billetera" },
];
const PAY_STATUS_OPTIONS = [
  { value: "PAID", label: "Pagado" },
  { value: "PENDING_CONFIRMATION", label: "Pendiente de confirmación" },
  { value: "OVERDUE", label: "Vencido" },
  { value: "REJECTED", label: "Rechazado" },
];
const MEMBER_STATUSES = ["Al día", "Cuota pendiente", "Cuota vencida", "Inactivo", "Sin plan"];
const ROLE_LABEL = { ADMIN: "Administrador", TEACHER: "Profesor", MEMBER: "Socio" };

const badge = (label, cls) => `<span class="badge ${cls}">${esc(label)}</span>`;

function statusBadge(user) {
  const label = user.membershipStatus || (user.status === "INACTIVE" ? "Inactivo" : "Activo");
  const map = {
    "Al día": "active",
    Activo: "active",
    "Cuota pendiente": "warning",
    "Cuota vencida": "expired",
    Vencido: "expired",
    Inactivo: "inactive",
    "Sin plan": "info",
  };
  return badge(label, map[label] || "info");
}

function payStatusBadge(status) {
  const map = {
    PAID: "paid",
    PENDING: "pending",
    PENDING_CONFIRMATION: "pending",
    OVERDUE: "expired",
    REJECTED: "rejected",
  };
  return badge(PAY_STATUS[status] || "Desconocido", map[status] || "info");
}

const methodLabel = (method) => PAY_METHOD[method] || "Otro";
const attendanceMethodLabel = (method) => (method === "QR" ? "Código QR" : "Recepción (DNI)");
const phoneLabel = (phone) => (phone ? String(phone) : "Sin teléfono");

function audienceLabel(audience) {
  const a = String(audience || "");
  if (a === "all") return "Todos los socios";
  if (a === "expired") return "Socios con cuota vencida";
  if (a.startsWith("plan:")) return `Socios del plan ${a.slice(5)}`;
  if (a.startsWith("member:")) {
    const m = state.members.find((x) => String(x.id) === a.slice(7));
    return m ? `Socio: ${m.name}` : "Socio específico";
  }
  return "Destinatarios generales";
}

// Estado y ventana de publicación de un comunicado.
function announcementStatus(a) {
  const now = Date.now();
  const start = a.startsAt ? new Date(a.startsAt).getTime() : null;
  const end = a.endsAt ? new Date(a.endsAt).getTime() : null;
  if (start && now < start) return { label: "Programado", cls: "warning", detail: `desde ${fmtDateTime(a.startsAt)}` };
  if (end && now > end) return { label: "Finalizado", cls: "inactive", detail: `hasta ${fmtDateTime(a.endsAt)}` };
  if (start || end) {
    const parts = [start ? `desde ${fmtDateTime(a.startsAt)}` : "", end ? `hasta ${fmtDateTime(a.endsAt)}` : ""].filter(Boolean);
    return { label: "Activo", cls: "paid", detail: parts.join(" · ") };
  }
  return { label: "Activo", cls: "paid", detail: "Siempre visible" };
}

// Número para wa.me: completa automáticamente el prefijo móvil de Argentina.
function whatsappNumber(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("549")) return d;
  if (d.startsWith("54")) {
    const rest = d.slice(2);
    if (rest.startsWith("9")) return `54${rest}`;
    if (rest.length === 10) return `549${rest}`;
    return d;
  }
  if (d.length === 10) return `549${d}`;
  return d;
}

// Botón de WhatsApp: abre wa.me sin mensaje automático; si no hay teléfono, avisa.
// Los profesores no ven el celular ni el botón de WhatsApp de los socios.
function waButton(member) {
  if (state.user?.role === "TEACHER") return "";
  const name = esc(member?.name || "socio");
  const num = whatsappNumber(member?.phone);
  if (num) {
    return `<a class="btn small wa-btn" href="https://wa.me/${esc(num)}" target="_blank" rel="noopener noreferrer" title="Abrir chat de WhatsApp" aria-label="WhatsApp de ${name}">WhatsApp</a>`;
  }
  return `<button type="button" class="btn small wa-btn" data-action="whatsapp-missing" data-name="${name}" title="Sin teléfono registrado" aria-label="WhatsApp de ${name}">WhatsApp</button>`;
}

// ── Períodos mensuales (para el modal de cobro) ──
const monthPad = (n) => String(n).padStart(2, "0");
function addMonthsKey(monthKey, count) {
  const [y, m] = String(monthKey).split("-").map(Number);
  const idx = y * 12 + (m - 1) + Number(count || 0);
  return `${Math.floor(idx / 12)}-${monthPad((idx % 12) + 1)}`;
}
function monthLabel(monthKey) {
  const [y, m] = String(monthKey || "").split("-").map(Number);
  if (!y || !m) return "—";
  const txt = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}
const monthStartISO = (monthKey) => `${monthKey}-01`;
function monthEndISO(monthKey) {
  const [y, m] = String(monthKey).split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthKey}-${monthPad(last)}`;
}
function billingMonthOptions(member, selected = null) {
  const current = member?.currentMonth || todayISO().slice(0, 7);
  let min = current;
  for (const c of [member?.billingStartMonth, member?.oldestUnpaidMonth, selected]) {
    if (c && /^\d{4}-\d{2}$/.test(c) && c < min) min = c;
  }
  let maxBase = current;
  for (const c of [member?.nextDueMonth, selected]) {
    if (c && /^\d{4}-\d{2}$/.test(c) && c > maxBase) maxBase = c;
  }
  const max = addMonthsKey(maxBase, 12);
  const out = [];
  for (let m = min; m <= max; m = addMonthsKey(m, 1)) out.push({ value: m, label: monthLabel(m) });
  return out;
}
function defaultBillingMonth(member) {
  return member?.oldestUnpaidMonth || member?.nextDueMonth || member?.currentMonth || todayISO().slice(0, 7);
}
function billingPeriodRange(monthKey, cycles = 1) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ""))) return "—";
  const start = monthStartISO(monthKey);
  const end = monthEndISO(addMonthsKey(monthKey, Math.max(1, Number(cycles || 1)) - 1));
  return `${fmtDate(start)} al ${fmtDate(end)}`;
}
function monthDiff(fromKey, toKey) {
  const [fy, fm] = String(fromKey || "").split("-").map(Number);
  const [ty, tm] = String(toKey || "").split("-").map(Number);
  if (!fy || !fm || !ty || !tm) return 0;
  return (ty - fy) * 12 + (tm - fm);
}
function monthShortLabel(monthKey) {
  const [y, m] = String(monthKey || "").split("-").map(Number);
  if (!y || !m) return monthKey || "";
  const txt = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, 1)))
    .replace(/\./g, "");
  return `${txt} ${String(y).slice(2)}`;
}
function compactMoney(n) {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) >= 1000000) {
    const m = (v / 1000000).toFixed(v % 1000000 === 0 ? 0 : 1).replace(".", ",");
    return `$${m}M`;
  }
  if (Math.abs(v) >= 1000) return `$${Math.round(v / 1000)}k`;
  return `$${v}`;
}
// Clase visual para el estado de cuota del socio.
function feeClass(m) {
  const f = m?.feeStatus || (m?.membershipStatus === "Al día" ? "AL_DIA" : "");
  if (f === "AL_DIA") return "ok";
  if (f === "PENDIENTE") return "warn";
  if (f === "VENCIDA") return "bad";
  return "muted";
}
const memberPhoneText = (m) => (m?.phone ? String(m.phone) : "Sin teléfono");
const canSeeMemberPhones = () => state.user?.role !== "TEACHER";
const memberContactText = (m) => {
  const base = `DNI ${esc(m?.dni || "—")}`;
  return canSeeMemberPhones() ? `${base} · ${esc(memberPhoneText(m))}` : base;
};
const routineAuthorLabel = (r) =>
  r?.authorRole === "TEACHER" ? `Profesor${r.authorName ? ` · ${r.authorName}` : ""}` : `Administrador${r.authorName ? ` · ${r.authorName}` : ""}`;

/* ===================== Estado global ========================= */
const state = {
  user: null,
  page: "dashboard",
  plans: [],
  routines: [],
  members: [],
  teachers: [],
  payments: [],
  attendance: [],
  evaluations: [],
  announcements: [],
  stats: null,
  myRoutine: null,
  chartFilter: "12",
};

/* =================== Toast / Modal / Confirm ================== */
function toast(msg, { undo } = {}) {
  const root = document.getElementById("toast-root");
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (undo) {
    el.classList.add("undo-toast");
    el.innerHTML = `<span>${esc(msg)}</span><button type="button">Deshacer</button>`;
    el.querySelector("button").onclick = () => {
      el.remove();
      undo();
    };
  }
  root.appendChild(el);
  setTimeout(() => el.remove(), undo ? 8000 : 3500);
}

function closeModal() {
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.remove());
}

function showModal(title, bodyHTML) {
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>${esc(title)}</h2><button class="close" data-close>×</button></div>${bodyHTML}</div></div>`,
  );
  const modal = document.querySelector(".modal-backdrop:last-child .modal");
  modal.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
  document.querySelector(".modal-backdrop:last-child").addEventListener("click", (e) => {
    if (e.target.classList.contains("modal-backdrop")) closeModal();
  });
  bindModalInteractions(modal);
  return modal;
}

// Interacciones propias de cada modal (previews en vivo, filas dinámicas, etc.).
// Se ejecutan al abrir el modal, porque recién ahí existen los elementos.
function bindModalInteractions(modal) {
  // Preview en vivo del modal de pago (admin)
  const payForm = modal.querySelector("#payment-form");
  if (payForm) {
    const fillMonths = (member, selected = null) => {
      const options = billingMonthOptions(member, selected);
      const wanted = selected && options.some((o) => o.value === selected) ? selected : defaultBillingMonth(member);
      payForm.billingMonth.innerHTML = options
        .map((o) => `<option value="${o.value}" ${o.value === wanted ? "selected" : ""}>${esc(o.label)}</option>`)
        .join("");
      payForm.billingMonth.value = wanted;
    };
    const update = () => {
      if (!payForm.billingMonth.options.length) fillMonths(null);
      const userId = Number(payForm.userId.value);
      const cycles = Math.max(1, Number(payForm.cycles.value) || 1);
      const month = payForm.billingMonth.value;
      const member = state.members.find((m) => m.id === userId);
      const plan = planOf(member);
      const price = Number(plan?.price || 0);
      const set = (sel, v) => { const el = modal.querySelector(sel); if (el) el.textContent = v; };
      set("#payment-plan-label", plan?.name || "Sin plan");
      set("#payment-plan-price", plan ? `${money(price)} por cuota` : "—");
      set("#payment-period", `${monthLabel(month)} · ${billingPeriodRange(month, cycles)}`);
      set("#payment-total-amount", money(price * cycles));
      const amt = payForm.querySelector('[name="amount"]');
      if (amt && !payForm.dataset.id) {
        amt.placeholder = `${price * cycles}`;
      }
    };
    fillMonths(state.members.find((m) => m.id === Number(payForm.userId.value)) || null);
    payForm.userId?.addEventListener("change", () => {
      const member = state.members.find((m) => m.id === Number(payForm.userId.value));
      fillMonths(member);
      update();
    });
    payForm.cycles?.addEventListener("change", update);
    payForm.billingMonth?.addEventListener("change", update);
    update();
  }

  // Preview en vivo del modal de pago (socio) y selector Informar pago / Mercado Pago.
  const myPayForm = modal.querySelector("#member-payment-form");
  if (myPayForm) {
    const update = () => {
      const cycles = Math.max(1, Number(myPayForm.cycles?.value) || 1);
      const month = myPayForm.billingMonth?.value || "";
      const plan = planOf(state.user);
      const price = Number(plan?.price || 0);
      const set = (sel, v) => { const el = modal.querySelector(sel); if (el) el.textContent = v; };
      set("#member-payment-price", plan ? `${money(price)} por cuota` : "—");
      set("#member-payment-period", month ? `${monthLabel(month)} · ${billingPeriodRange(month, cycles)}` : "—");
      set("#member-payment-total", money(price * cycles));
    };
    myPayForm.cycles?.addEventListener("change", update);
    myPayForm.billingMonth?.addEventListener("change", update);
    update();

    const modeButtons = [...myPayForm.querySelectorAll("[data-pay-mode]")];
    const modeInput = myPayForm.querySelector('[name="payMode"]');
    const informFields = myPayForm.querySelector("#pay-mode-inform-fields");
    const mpFields = myPayForm.querySelector("#pay-mode-mp-fields");
    const submitBtn = myPayForm.querySelector("#member-payment-submit");
    const setPayMode = (mode) => {
      const isMp = mode === "mp";
      if (modeInput) modeInput.value = isMp ? "mp" : "inform";
      modeButtons.forEach((b) => {
        const active = b.dataset.payMode === mode;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      if (informFields) informFields.hidden = isMp;
      if (mpFields) mpFields.hidden = !isMp;
      if (submitBtn) {
        submitBtn.disabled = isMp;
        submitBtn.textContent = isMp ? "Mercado Pago próximamente" : "Informar pago";
      }
    };
    modeButtons.forEach((b) => {
      b.onclick = () => setPayMode(b.dataset.payMode);
    });
    setPayMode("inform");
  }

  // Editor de rutinas: días dinámicos con ejercicios.
  if (modal.querySelector("#routine-days")) bindRoutineDays(modal);

  // Asignar / personalizar la rutina de un socio.
  const memberRoutineForm = modal.querySelector("#member-routine-form");
  if (memberRoutineForm) {
    const select = memberRoutineForm.querySelector("#member-routine-select");
    const customize = memberRoutineForm.querySelector("#member-routine-customize");
    const daysRoot = memberRoutineForm.querySelector("#routine-days");
    const editTemplateBtn = memberRoutineForm.querySelector("#member-routine-edit-template");
    const loadTemplate = () => {
      const routine = state.routines.find((r) => String(r.id) === String(select.value));
      const days = routine?.days?.length ? routine.days : [{ day: "Día 1", exercises: [] }];
      daysRoot.innerHTML = days.map((d) => routineDayBlock(d.day, d.exercises || [])).join("");
      bindRoutineDays(modal);
    };
    memberRoutineForm.querySelector("#member-routine-load-template").onclick = () => {
      customize.checked = false;
      loadTemplate();
    };
    select?.addEventListener("change", () => {
      customize.checked = false;
      if (editTemplateBtn) editTemplateBtn.disabled = !select.value;
      loadTemplate();
    });
    if (editTemplateBtn) {
      editTemplateBtn.onclick = () => {
        if (!select.value) return toast("Elegí una rutina primero");
        closeModal();
        routineModal(Number(select.value));
      };
    }
    // Si el profesor toca los días, se marca automáticamente como personalizada.
    memberRoutineForm.addEventListener("input", (e) => {
      if (e.target.closest("#routine-days")) customize.checked = true;
    });
    memberRoutineForm.addEventListener("click", (e) => {
      if (e.target.closest("#add-day, [data-add-ex], [data-remove-ex], [data-remove-day]")) {
        customize.checked = true;
      }
    });
  }

  // Comunicados: mostrar el selector de socio solo al elegir "Socio específico".
  const annForm = modal.querySelector("#announcement-form");
  if (annForm) {
    const sel = annForm.querySelector('[name="audience"]');
    const memberField = annForm.querySelector("#audience-member-field");
    const toggle = () => {
      if (memberField) memberField.style.display = sel.value === "member" ? "" : "none";
    };
    sel?.addEventListener("change", toggle);
    toggle();
  }
}

function bindRemoveEx(modal) {
  modal.querySelectorAll("#routine-exercises [data-remove-ex]").forEach((b) => {
    b.onclick = () => {
      const rows = modal.querySelectorAll("#routine-exercises .exercise-form-row");
      if (rows.length > 1) b.closest(".exercise-form-row").remove();
      else b.closest(".exercise-form-row").querySelector('[name="exName"]').value = "";
    };
  });
}

function confirmDialog({ title, message, confirmText = "Confirmar", danger = true }) {
  return new Promise((resolve) => {
    const modal = showModal(
      title,
      `<div class="confirmation-modal"><div class="confirmation-icon">!</div><p style="color:var(--muted);margin:0 0 20px">${esc(message)}</p><div class="modal-actions"><button class="btn" data-close>Cancelar</button><button class="btn ${danger ? "danger" : "primary"}" id="confirm-yes">${esc(confirmText)}</button></div></div>`,
    );
    modal.querySelector("#confirm-yes").onclick = () => {
      closeModal();
      resolve(true);
    };
    modal.querySelector("[data-close]").onclick = () => {
      closeModal();
      resolve(false);
    };
  });
}

/* ==================== Carga de datos ========================= */
async function loadAll() {
  const role = state.user.role;
  // Los endpoints críticos (socios, profesores, cobros, asistencias) deben fallar
  // en voz alta; los secundarios degradan sin romper la carga.
  const safe = (p, fallback) =>
    p.catch((err) => {
      if (err?.status === 401) throw err; // sesión vencida
      return fallback;
    });
  const [plans, routines] = await Promise.all([api.get("/api/plans"), api.get("/api/routines")]);
  state.plans = plans || [];
  state.routines = routines || [];

  if (role === "ADMIN") {
    const [members, teachers, payments, attendance, evaluations, announcements, stats] =
      await Promise.all([
        api.get("/api/users?role=MEMBER"),
        api.get("/api/users?role=TEACHER"),
        api.get("/api/payments"),
        api.get("/api/attendance"),
        safe(api.get("/api/evaluations"), []),
        safe(api.get("/api/announcements"), []),
        safe(api.get("/api/stats"), null),
      ]);
    Object.assign(state, { members, teachers, payments, attendance, evaluations, announcements, stats });
  } else if (role === "TEACHER") {
    const [members, attendance, evaluations, announcements, stats] = await Promise.all([
      api.get("/api/users"),
      api.get("/api/attendance"),
      safe(api.get("/api/evaluations"), []),
      safe(api.get("/api/announcements"), []),
      safe(api.get("/api/stats"), null),
    ]);
    Object.assign(state, { members, teachers: [], payments: [], attendance, evaluations, announcements, stats });
  } else {
    const [payments, attendance, evaluations, announcements, myRoutine, me] = await Promise.all([
      api.get("/api/payments/mine"),
      api.get("/api/attendance"),
      safe(api.get("/api/evaluations"), []),
      safe(api.get("/api/announcements"), []),
      api.get(`/api/users/${state.user.id}/routine`),
      api.get("/api/auth/me"),
    ]);
    state.user = me;
    Object.assign(state, { members: [], teachers: [], payments, attendance, evaluations, announcements, myRoutine });
  }
}

async function refresh() {
  await loadAll();
  render();
}

// Refresca solo las asistencias y actualiza los contadores visibles,
// sin recargar toda la página (usado para sincronizar la recepción con el panel).
async function refreshAttendanceOnly() {
  try {
    const attendance = await api.get("/api/attendance");
    state.attendance = attendance || [];
    if (["dashboard", "attendance", "my-attendance", "access"].includes(state.page)) {
      render();
    }
  } catch {
    /* ignorar errores transitorios */
  }
}

/* ====================== Navegación =========================== */
const NAV = {
  ADMIN: [
    ["dashboard", "⌂", "Panel general"],
    ["members", "♙", "Socios"],
    ["teachers", "♟", "Profesores"],
    ["payments", "$", "Cobros y vencimientos"],
    ["plans", "▦", "Planes"],
    ["routines", "◈", "Rutinas"],
    ["attendance", "✓", "Asistencias"],
    ["announcements", "✦", "Comunicados"],
    ["stats", "◒", "Estadísticas"],
    ["access", "⌁", "Control de acceso"],
  ],
  TEACHER: [
    ["dashboard", "⌂", "Panel general"],
    ["routines", "◈", "Rutinas"],
    ["members", "♙", "Socios y rutinas"],
    ["evaluations", "◒", "Evaluaciones"],
    ["access", "⌁", "Control de acceso"],
  ],
  MEMBER: [
    ["dashboard", "⌂", "Inicio"],
    ["membership", "◉", "Mi membresía"],
    ["my-payments", "$", "Mis pagos"],
    ["my-routine", "◈", "Mi rutina"],
    ["my-attendance", "✓", "Mis asistencias"],
    ["access", "⌁", "Mi acceso"],
  ],
};

/* ========================= Login ============================= */
function renderLogin(error) {
  pageCleanup.forEach((fn) => fn());
  pageCleanup = [];
  closeSidebar();
  document.body.classList.remove("reception-mode");
  const app = document.getElementById("app");
  app.innerHTML = `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-logo"><img src="logo.png" alt="GYMCONTROL" /></div>
        <h1>GYMCONTROL</h1>
        <p class="login-sub">Ingresá con tu celular y tu PIN</p>
        <form id="login-form" novalidate>
          <div class="field">
            <label>Celular</label>
            <input type="tel" name="phone" inputmode="numeric" maxlength="20" placeholder="Ej: 11 5320 4010" autocomplete="username" autofocus required />
          </div>
          <div class="field">
            <label>PIN</label>
            <input type="password" name="pin" inputmode="numeric" maxlength="12" pattern="[0-9]*" placeholder="Tu PIN (solo números)" autocomplete="current-password" required />
          </div>
          <button class="btn primary" type="submit">Ingresar</button>
          ${error ? `<div class="login-error">${esc(error)}</div>` : ""}
          <p class="login-hint">¿No tenés PIN? Pedíselo al administrador.</p>
        </form>
      </div>
    </div>`;
  onlyDigitsInput(document.querySelector('#login-form input[name="pin"]'), 12);
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    const phone = String(e.target.phone.value || "").replace(/\D/g, "");
    const pin = String(e.target.pin.value || "").trim();
    if (phone.length < 6) {
      renderLogin("Ingresá un celular válido.");
      return;
    }
    if (!pin) {
      renderLogin("Ingresá tu PIN.");
      return;
    }
    if (!/^\d{4,12}$/.test(pin)) {
      renderLogin("El PIN debe contener solo números (4 a 12 dígitos).");
      return;
    }
    btn.disabled = true;
    btn.textContent = "Ingresando…";
    try {
      state.user = await api.post("/api/auth/login", { phone, pin });
      if (state.user.mustChangePin) {
        renderChangePin();
        return;
      }
      await loadAll();
      enterApp("dashboard");
    } catch (err) {
      renderLogin(err.message);
    }
  });
}

function renderChangePin(error) {
  pageCleanup.forEach((fn) => fn());
  pageCleanup = [];
  closeSidebar();
  document.body.classList.remove("reception-mode");
  const app = document.getElementById("app");
  app.innerHTML = `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-logo"><img src="logo.png" alt="GYMCONTROL" /></div>
        <h1>Creá tu PIN</h1>
        <p class="login-sub">Elegí un PIN nuevo para tus próximos ingresos.</p>
        <form id="change-pin-form">
          <div class="field">
            <label>Nuevo PIN</label>
            <input type="password" name="newPin" inputmode="numeric" minlength="6" maxlength="12" pattern="[0-9]{6,12}" title="Entre 6 y 12 dígitos numéricos" placeholder="Entre 6 y 12 dígitos" autocomplete="new-password" required />
          </div>
          <div class="field">
            <label>Repetí el nuevo PIN</label>
            <input type="password" name="confirm" inputmode="numeric" minlength="6" maxlength="12" pattern="[0-9]{6,12}" title="Entre 6 y 12 dígitos numéricos" placeholder="Repetí el PIN" autocomplete="new-password" required />
          </div>
          <button class="btn primary" type="submit">Guardar PIN</button>
          ${error ? `<div class="login-error">${esc(error)}</div>` : ""}
        </form>
      </div>
    </div>`;
  onlyDigitsInput(document.querySelector('#change-pin-form input[name="newPin"]'), 12);
  onlyDigitsInput(document.querySelector('#change-pin-form input[name="confirm"]'), 12);
  document.getElementById("change-pin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!/^\d{6,12}$/.test(f.newPin.value)) {
      renderChangePin("El nuevo PIN debe tener entre 6 y 12 dígitos numéricos");
      return;
    }
    if (f.newPin.value !== f.confirm.value) {
      renderChangePin("Los PIN no coinciden");
      return;
    }
    try {
      await api.post("/api/auth/change-pin", { newPin: f.newPin.value });
      state.user = await api.get("/api/auth/me");
      await loadAll();
      enterApp("dashboard");
    } catch (err) {
      renderChangePin(err.message);
    }
  });
}

/* ========================== Shell ============================ */
function shell() {
  const role = state.user.role;
  const links = NAV[role] || [];
  return `<div class="app-shell">
    <aside class="sidebar" id="sidebar" aria-label="Menú principal">
      <button type="button" class="sidebar-close" id="sidebar-close" aria-label="Cerrar menú">✕</button>
      <div class="brand">
        <div class="brand-mark"><img src="logo.png" alt="GC" /></div>
        <div><b>GYMCONTROL</b><small>GESTIÓN INTELIGENTE</small></div>
      </div>
      <div class="nav-label">${role === "ADMIN" ? "Administración" : role === "TEACHER" ? "Área deportiva" : "Mi espacio"}</div>
      ${links.map((n) => `<button class="nav-btn ${state.page === n[0] ? "active" : ""}" data-page="${n[0]}"><span class="nav-icon">${n[1]}</span>${n[2]}</button>`).join("")}
      <div class="profile-switch">
        <small>${ROLE_LABEL[role]}</small>
        <div style="display:flex;align-items:center;gap:8px">
          <div class="avatar">${initials(state.user.name)}</div>
          <div><b style="font-size:12px">${esc(state.user.name)}</b><small>${esc(state.user.phone || "Sin teléfono")}</small></div>
        </div>
        <button class="btn small" data-action="change-pin" style="width:100%;margin-top:10px">Cambiar PIN</button>
        <button class="btn small" data-action="logout" style="width:100%;margin-top:8px">Cerrar sesión</button>
      </div>
    </aside>
    <div class="sidebar-backdrop" id="sidebar-backdrop" aria-hidden="true"></div>
    <main class="main">
      <header class="topbar">
        <div class="topbar-left"><button type="button" class="mobile-menu" id="mobile-menu" aria-label="Abrir menú" aria-controls="sidebar" aria-expanded="false">☰</button><span class="crumb">GYMCONTROL / <strong>${esc((links.find((x) => x[0] === state.page) || [])[2] || "Panel general")}</strong></span></div>
        <div class="top-actions">
          <button class="icon-btn" id="refresh-btn" data-action="refresh" title="Actualizar datos" aria-label="Actualizar datos">↻</button>
          <div class="user-chip"><div class="avatar">${initials(state.user.name)}</div><div><b>${esc(state.user.name)}</b><small>${ROLE_LABEL[role]}</small></div></div>
        </div>
      </header>
      <div class="content" id="content"></div>
    </main>
  </div>`;
}

function heading(eyebrow, title, sub, actions = "") {
  return `<div class="page-heading"><div><span class="eyebrow">${esc(eyebrow)}</span><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`;
}

function stat(label, value, foot, icon, cls = "") {
  return `<div class="stat-card"><div class="stat-top"><span>${esc(label)}</span><span class="stat-icon">${icon}</span></div><div class="stat-value ${cls}">${esc(value)}</div><div class="stat-foot">${esc(foot)}</div></div>`;
}

// Funciones de limpieza de la página actual (listeners globales, etc.).
let pageCleanup = [];

// ── Menú lateral en móvil/tablet ─────────────────────────────
function openSidebar() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;
  sidebar.classList.add("open");
  document.getElementById("sidebar-backdrop")?.classList.add("show");
  document.body.classList.add("sidebar-open");
  document.getElementById("mobile-menu")?.setAttribute("aria-expanded", "true");
}
function closeSidebar() {
  document.getElementById("sidebar")?.classList.remove("open");
  document.getElementById("sidebar-backdrop")?.classList.remove("show");
  document.body.classList.remove("sidebar-open");
  document.getElementById("mobile-menu")?.setAttribute("aria-expanded", "false");
}
function toggleSidebar() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;
  if (sidebar.classList.contains("open")) closeSidebar();
  else openSidebar();
}

// Muestra el panel autenticado: arma el shell (menú + topbar + #content) y renderiza la página.
// Se usa al iniciar sesión o al guardar el PIN inicial, cuando todavía está visible el login.
function enterApp(page = "dashboard") {
  state.page = page;
  closeSidebar();
  const app = document.getElementById("app");
  if (app) app.innerHTML = shell();
  render();
}

const render = () => {
  pageCleanup.forEach((fn) => fn());
  pageCleanup = [];
  const content = document.getElementById("content");
  if (!content) return;
  const reception = state.page === "access" && state.user?.role !== "MEMBER";
  document.body.classList.toggle("reception-mode", reception);
  content.innerHTML = PAGES[state.page] ? PAGES[state.page]() : "";
  updateNav();
  bindPage();
  if (reception) document.getElementById("access-dni")?.focus({ preventScroll: true });
};

// Mantiene sincronizado el menú lateral y el breadcrumb con la página actual.
function updateNav() {
  document.querySelectorAll(".nav-btn[data-page]").forEach((b) => {
    b.classList.toggle("active", b.dataset.page === state.page);
  });
  const crumb = document.querySelector(".crumb strong");
  if (crumb) {
    const links = NAV[state.user.role] || [];
    crumb.textContent = (links.find((x) => x[0] === state.page) || [])[2] || "Panel general";
  }
}

/* ======================== Páginas ============================ */
const PAGES = {};

function planOf(member) {
  return state.plans.find((p) => p.id === member.planId) || null;
}

/* ---------- Dashboard ---------- */
function dashboard() {
  const role = state.user.role;
  if (role === "ADMIN") return adminDashboard();
  if (role === "TEACHER") return teacherDashboard();
  return memberDashboard();
}

function barChart(items) {
  const max = Math.max(1, ...items.map(([, v]) => Number(v) || 0));
  return `<div class="chart">${items
    .map(([label, v, disp]) => {
      const h = Math.round((v / max) * 150);
      return `<div class="bar-wrap"><span class="bar-value">${esc(disp ?? String(v))}</span><div class="bar" style="height:${h}px"></div><small>${esc(label)}</small></div>`;
    })
    .join("")}</div>`;
}

// ── Gráfico de líneas: evolución mensual de cobros ──────────
// Destaca el primer registro y el más actual con colores, etiquetas y valores.
// Cada mes tiene su barra de color y se puede filtrar por rango o por año.
const MONTH_BAR_COLORS = [
  "#ff2d2d",
  "#ff7a45",
  "#ffb020",
  "#ffe14d",
  "#b6e84a",
  "#4ad66d",
  "#2dd4bf",
  "#38bdf8",
  "#5b8cff",
  "#8b5cf6",
  "#d946ef",
  "#ff5c8a",
];
const monthColor = (key) => {
  const m = Number(String(key || "").slice(5, 7));
  return MONTH_BAR_COLORS[(m >= 1 && m <= 12 ? m : 1) - 1];
};
const CHART_RANGES = [
  ["6", "6 meses"],
  ["12", "12 meses"],
  ["24", "24 meses"],
  ["all", "Todo"],
];

function monthlyRevenueEvolution() {
  const current = todayISO().slice(0, 7);
  const currentYear = Number(current.slice(0, 4));
  const byMonth = {};
  const keys = [];
  state.payments.forEach((p) => {
    if (p.status === "PAID") {
      const key = p.billingMonth || (p.date ? p.date.slice(0, 7) : "");
      if (/^\d{4}-\d{2}$/.test(key || "")) {
        byMonth[key] = (byMonth[key] || 0) + Number(p.amount || 0);
      }
    }
    if (p.date && /^\d{4}-\d{2}/.test(p.date)) keys.push(p.date.slice(0, 7));
  });
  state.members.forEach((m) => {
    if (m.joinedAt && /^\d{4}-\d{2}/.test(m.joinedAt)) keys.push(m.joinedAt.slice(0, 7));
  });
  Object.keys(byMonth).forEach((k) => keys.push(k));
  const valid = keys.filter((k) => k <= current).sort();
  if (!valid.length) {
    return { points: [], truncated: false, filter: state.chartFilter, years: [], subtitle: "" };
  }
  const earliest = valid[0];
  const firstYear = Math.min(Number(earliest.slice(0, 4)), currentYear);
  const years = [];
  for (let y = currentYear; y >= firstYear; y -= 1) years.push(y);

  const allowed = new Set([...CHART_RANGES.map(([v]) => v), ...years.map((y) => `year:${y}`)]);
  const filter = allowed.has(state.chartFilter) ? state.chartFilter : "12";
  state.chartFilter = filter;

  let start;
  let end;
  let subtitle;
  if (filter.startsWith("year:")) {
    const y = Number(filter.slice(5));
    start = `${y}-01`;
    end = y === currentYear ? current : `${y}-12`;
    subtitle = y === currentYear ? `Año ${y} · enero a la fecha` : `Año ${y} · enero a diciembre`;
  } else if (filter === "all") {
    start = earliest;
    end = current;
    subtitle = `Todo el historial · desde ${monthLabel(earliest)}`;
  } else {
    const months = Number(filter);
    start = addMonthsKey(current, -(months - 1));
    end = current;
    subtitle = `Últimos ${months} meses`;
  }
  if (start > end) start = end;
  const points = [];
  for (let m = start; m <= end; m = addMonthsKey(m, 1)) {
    points.push({
      key: m,
      label: monthShortLabel(m),
      fullLabel: monthLabel(m),
      value: Math.round(byMonth[m] || 0),
      color: monthColor(m),
    });
  }
  return { points, truncated: false, filter, years, subtitle };
}

function lineChart(points) {
  if (!points.length) {
    return `<div class="chart-empty">Sin registros todavía. Cuando cargues socios o cobros vas a ver la evolución acá.</div>`;
  }
  const W = 720;
  const H = 260;
  const padL = 66;
  const padR = 28;
  const padT = 54;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxRaw = Math.max(1, ...points.map((p) => Number(p.value) || 0));
  const mag = Math.pow(10, Math.floor(Math.log10(maxRaw)));
  const norm = maxRaw / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const max = niceNorm * mag;
  const n = points.length;
  const baseY = padT + plotH;
  const coords = points.map((p, i) => {
    const x = n === 1 ? padL + plotW / 2 : padL + (plotW * i) / (n - 1);
    const value = Number(p.value) || 0;
    const y = padT + plotH - (Math.max(0, value) / max) * plotH;
    return { ...p, x, y, value };
  });
  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${coords[n - 1].x.toFixed(1)},${baseY.toFixed(1)} L${coords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((frac) => {
      const y = baseY - frac * plotH;
      const label = frac === 0 ? "$0" : compactMoney(max * frac);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" class="lc-grid" /><text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="lc-axis">${esc(label)}</text>`;
    })
    .join("");

  const barW = Math.max(5, Math.min(30, (plotW / n) * 0.54));
  const bars = coords
    .map((c) => {
      if (c.value <= 0) return "";
      const h = Math.max(2, baseY - c.y);
      return `<rect x="${(c.x - barW / 2).toFixed(1)}" y="${(baseY - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" class="lc-bar" fill="${c.color}"><title>${esc(`${c.fullLabel}: ${money(c.value)}`)}</title></rect>`;
    })
    .join("");

  const step = n <= 12 ? 1 : Math.ceil(n / 8);
  const labelIndexes = new Set();
  for (let i = 0; i < n; i += step) labelIndexes.add(i);
  labelIndexes.add(n - 1);
  const xLabels = [...labelIndexes]
    .sort((a, b) => a - b)
    .map(
      (i) =>
        `<text x="${coords[i].x.toFixed(1)}" y="${H - 14}" text-anchor="middle" class="lc-axis" style="fill:${coords[i].color}">${esc(coords[i].label)}</text>`,
    )
    .join("");

  const circles = coords
    .map((c, i) => {
      const isFirst = i === 0;
      const isLast = i === n - 1;
      const cls = isFirst && isLast ? "both" : isFirst ? "first" : isLast ? "last" : "mid";
      const r = isFirst || isLast ? 6.5 : 4;
      const suffix =
        isFirst && isLast
          ? " · primer registro y más actual"
          : isFirst
            ? " · primer registro"
            : isLast
              ? " · más actual"
              : "";
      const style = cls === "mid" ? ` style="stroke:${c.color}"` : "";
      return `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${r}" class="lc-point ${cls}"${style}><title>${esc(`${c.fullLabel}: ${money(c.value)}${suffix}`)}</title></circle>`;
    })
    .join("");

  const first = coords[0];
  const last = coords[n - 1];
  const anchorFor = (c) => (c.x > W - padR - 62 ? "end" : c.x < padL + 62 ? "start" : "middle");
  let tags = "";
  if (n === 1) {
    tags = `<text x="${first.x.toFixed(1)}" y="${Math.max(16, first.y - 34).toFixed(1)}" text-anchor="${anchorFor(first)}" class="lc-tag current">Primer registro · actual</text>
      <text x="${first.x.toFixed(1)}" y="${Math.max(30, first.y - 20).toFixed(1)}" text-anchor="${anchorFor(first)}" class="lc-val">${esc(money(first.value))}</text>`;
  } else {
    const fy = Math.max(32, first.y - 22);
    const ly = Math.max(32, last.y - 22);
    tags = `<text x="${first.x.toFixed(1)}" y="${(fy - 13).toFixed(1)}" text-anchor="${anchorFor(first)}" class="lc-tag">Primer registro</text>
      <text x="${first.x.toFixed(1)}" y="${fy.toFixed(1)}" text-anchor="${anchorFor(first)}" class="lc-val">${esc(money(first.value))}</text>
      <text x="${last.x.toFixed(1)}" y="${(ly - 13).toFixed(1)}" text-anchor="${anchorFor(last)}" class="lc-tag current">Más actual</text>
      <text x="${last.x.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchorFor(last)}" class="lc-val">${esc(money(last.value))}</text>`;
  }

  return `<div class="line-chart-wrap">
    <svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución mensual de cobros: primer registro y más actual" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="lcArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ff2d2d" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#ff2d2d" stop-opacity="0" />
        </linearGradient>
      </defs>
      ${grid}
      <path d="${areaPath}" class="lc-area" />
      ${bars}
      <path d="${linePath}" class="lc-line" />
      ${xLabels}
      ${circles}
      ${tags}
    </svg>
  </div>`;
}

function lineChartCard() {
  const { points, filter, years, subtitle } = monthlyRevenueEvolution();
  const first = points[0];
  const last = points[points.length - 1];
  const change =
    first && last && first.value > 0
      ? Math.round(((last.value - first.value) / first.value) * 100)
      : null;
  const changeText =
    change === null ? "" : ` · ${change >= 0 ? "+" : ""}${change}% vs. primer registro`;
  const activeYear = filter.startsWith("year:") ? filter.slice(5) : "";
  return `<div class="card line-card">
    <div class="card-head">
      <div>
        <h3>Evolución mensual de cobros</h3>
        <span>${esc(subtitle)} · Primer registro vs. más actual${esc(changeText)}</span>
      </div>
      <div class="chart-legend">
        <span class="chart-chip"><i class="dot bar"></i>Barra por mes</span>
        <span class="chart-chip"><i class="dot first"></i>Primer registro</span>
        <span class="chart-chip"><i class="dot current"></i>Más actual</span>
      </div>
    </div>
    <div class="line-filters">
      <div class="range-chips" role="group" aria-label="Filtrar evolución por meses">
        ${CHART_RANGES.map(
          ([value, label]) =>
            `<button type="button" class="chip-btn ${filter === value ? "active" : ""}" data-chart-filter="${value}" aria-pressed="${filter === value}">${label}</button>`,
        ).join("")}
      </div>
      <div class="field line-year-field">
        <label for="line-year">Ver un año completo</label>
        <select id="line-year" class="input line-year" aria-label="Filtrar evolución por año">
          <option value="" ${activeYear ? "" : "selected"} disabled>Elegir año…</option>
          ${years
            .map(
              (y) =>
                `<option value="year:${y}" ${activeYear === String(y) ? "selected" : ""}>Año ${y} (enero–diciembre)</option>`,
            )
            .join("")}
        </select>
      </div>
    </div>
    ${
      points.length
        ? `<div class="chart-extremes">
      <div class="extreme first"><small>PRIMER REGISTRO</small><strong>${esc(first.fullLabel)}</strong><span>${money(first.value)}</span></div>
      <div class="extreme current"><small>MÁS ACTUAL</small><strong>${esc(last.fullLabel)}</strong><span>${money(last.value)}</span></div>
    </div>`
        : ""
    }
    ${lineChart(points)}
  </div>`;
}

function monthlyReportCard() {
  const current = todayISO().slice(0, 7);
  return `<div class="card report-card">
    <div class="card-head">
      <div>
        <h3>Resumen mensual en Excel</h3>
        <span>Socios, cobros, asistencias y evaluaciones del mes en tablas listas para Excel.</span>
      </div>
    </div>
    <div class="report-actions">
      <div class="field">
        <label>Mes del resumen</label>
        <input class="input report-month" type="month" value="${current}" max="${current}" aria-label="Mes del resumen mensual" />
      </div>
      <button type="button" class="btn primary" data-action="download-report">Descargar Excel</button>
    </div>
  </div>`;
}

async function downloadMonthlyReport(month) {
  const m = /^\d{4}-\d{2}$/.test(month || "") ? month : todayISO().slice(0, 7);
  const res = await fetch(`/api/reports/monthly?month=${encodeURIComponent(m)}`, {
    credentials: "same-origin",
  });
  if (!res.ok) {
    let message = "No se pudo descargar el resumen";
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      /* respuesta no JSON */
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `GYMCONTROL-resumen-${m}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function monthlyRevenue() {
  const paid = state.payments.filter((p) => p.status === "PAID");
  const byMonth = {};
  paid.forEach((p) => {
    const key = p.billingMonth || (p.date ? p.date.slice(0, 7) : "");
    if (!key) return;
    byMonth[key] = (byMonth[key] || 0) + Number(p.amount || 0);
  });
  const current = todayISO().slice(0, 7);
  const months = [];
  for (let i = 5; i >= 0; i--) months.push(addMonthsKey(current, -i));
  return months.map((m) => {
    const v = Math.round(byMonth[m] || 0);
    return [monthLabel(m).split(" ")[0], v, v > 0 ? money(v) : "0"];
  });
}

function attendanceByWeekday() {
  const labels = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const counts = [0, 0, 0, 0, 0, 0, 0];
  state.attendance.forEach((a) => {
    const d = new Date(`${a.date}T00:00:00`);
    if (Number.isNaN(d.getTime())) return;
    const wd = (d.getDay() + 6) % 7; // lunes = 0
    counts[wd] += 1;
  });
  return labels.map((l, i) => [l, counts[i]]);
}

function recentPaymentsHtml() {
  const list = state.payments.slice(0, 3);
  if (!list.length) return '<p class="subtext">Sin cobros registrados.</p>';
  return `<div class="recent-list">${list
    .map(
      (p) => `<div class="recent-row"><div><b>${esc(p.memberName)}</b><span class="subtext">${fmtDate(p.date)} · ${esc(methodLabel(p.method))}</span></div><div style="text-align:right"><b>${money(p.amount)}</b><div>${payStatusBadge(p.status)}</div></div></div>`,
    )
    .join("")}</div>`;
}

function adminAlerts() {
  const nearDue = state.members.filter((m) => m.feeStatus === "PENDIENTE");
  const pending = state.payments.filter((p) => ["PENDING_CONFIRMATION", "PENDING"].includes(p.status));
  const overdue = state.members.filter((m) => m.feeStatus === "VENCIDA");
  const overdueAmount = overdue.reduce((a, m) => a + Number(m.overdueAmount || 0), 0);
  const pendingAmount = pending.reduce((a, p) => a + Number(p.amount || 0), 0);
  return `<div class="card"><div class="card-head"><h3>Alertas importantes</h3><button class="link-btn" data-page="payments">Ver cobros →</button></div><div class="alert-list">
    <div class="alert"><span class="alert-icon">◷</span><div><strong>Cuotas próximas a vencer</strong><span>${nearDue.length} socios con cuota pendiente (vence el día 10).</span></div></div>
    <div class="alert"><span class="alert-icon">$</span><div><strong>Pagos esperando confirmación</strong><span>${pending.length} pagos · ${money(pendingAmount)}.</span></div></div>
    <div class="alert"><span class="alert-icon">!</span><div><strong>Socios con cuota vencida</strong><span>${overdue.length} socios sin acceso · ${money(overdueAmount)}.</span></div></div>
  </div></div>`;
}

function adminDashboard() {
  const s = state.stats || {};
  const todayCount = state.attendance.filter((a) => a.date === todayISO()).length;
  const enabled = Number(s.members?.["Al día"] ?? 0) + Number(s.members?.["Cuota pendiente"] ?? 0);
  return (
    heading("Panel general", `Buen día, ${state.user.name.split(" ")[0]}. 👋`, "Resumen operativo del gimnasio", '<button class="btn primary" data-page="access">⌁ Abrir recepción</button>') +
    `<div class="stats-grid">${stat("Socios habilitados", String(enabled), `${s.members?.total ?? 0} en total`, "♙", "positive")}${stat("Cobrado este mes", money(s.payments?.collectedThisMonth), `${s.payments?.collectedCount ?? 0} operaciones`, "↗", "positive")}${stat("Pendientes", money(s.payments?.pendingConfirmation), `${s.payments?.pendingCount ?? 0} pagos`, "◷", "warning")}${stat("Ingresos hoy", String(todayCount), "Registros de hoy", "✓", "positive")}</div>` +
    `<div class="grid-2"><div class="card"><div class="card-head"><h3>Facturación por mes</h3><span>Últimos 6 meses</span></div>${barChart(monthlyRevenue())}</div>${adminAlerts()}</div>` +
    lineChartCard() +
    `<div class="grid-2"><div class="card"><div class="card-head"><h3>Asistencias por día de la semana</h3><span>Totales</span></div>${barChart(attendanceByWeekday())}</div><div class="card"><div class="card-head"><h3>Actividad reciente de cobros</h3><button class="link-btn" data-page="payments">Ver todo →</button></div>${recentPaymentsHtml()}</div></div>` +
    monthlyReportCard()
  );
}

function teacherDashboard() {
  const withRoutine = state.members.filter((m) => m.routineId).length;
  const todayCount = state.attendance.filter((a) => a.date === todayISO()).length;
  return (
    heading("Área deportiva", `Hola, ${state.user.name.split(" ")[0]}. 👋`, "Tu actividad de hoy") +
    `<div class="stats-grid">${stat("Socios con rutina", String(withRoutine), `${state.members.length} socios`, "♙", "positive")}${stat("Rutinas creadas", String(state.routines.length), "Plantillas", "◈", "positive")}${stat("Evaluaciones", String(state.evaluations.length), "Registradas", "◒", "positive")}${stat("Ingresos hoy", String(todayCount), "Registros", "✓", "positive")}</div>` +
    `<div class="card table-card"><div class="card-head"><h3>Mis rutinas</h3><button class="link-btn" data-page="routines">Ver todas →</button></div><div class="grid-3" style="margin-top:4px">${state.routines.slice(0, 3).map((r) => `<div class="card"><div class="card-head"><h3>${esc(r.name)}</h3></div><p class="subtext">${esc(r.desc || "")}</p></div>`).join("")}</div></div>`
  );
}

function memberDashboard() {
  const m = state.user;
  const p = planOf(m);
  const msg = {
    "Al día": ["✓", "Cuota al día", "Tu cuota del mes está paga y podés ingresar con normalidad."],
    "Cuota pendiente": ["◷", "Cuota pendiente", "Tenés tiempo de pagar hasta el día 10. Mientras tanto podés seguir ingresando."],
    "Cuota vencida": ["!", "Cuota vencida", "Pasó el día 10 sin pago: tu acceso quedó bloqueado. Pagá desde “Mis pagos” para reactivarlo."],
    Inactivo: ["!", "Cuenta inactiva", "Tu cuenta está dada de baja. Comunicate con la administración."],
    "Sin plan": ["!", "Sin plan asignado", "Pedí en administración que te asignen un plan para habilitar tu acceso."],
  }[m.membershipStatus] || ["✓", "Estado de membresía", m.membershipStatus || "—"];
  return (
    heading("Mi espacio", `Hola, ${m.name.split(" ")[0]}. 👋`, "Tu resumen personal") +
    `<div class="stats-grid">${stat("Mi plan", m.planName || "—", money(p?.price || 0) + " / mes", "◉", "positive")}${stat("Estado de cuota", m.feeStatusLabel || "—", m.membershipStatus || "", "◷", m.feeStatus === "VENCIDA" ? "negative" : m.feeStatus === "PENDIENTE" ? "warning" : "positive")}${stat("Próximo vencimiento", fmtDate(m.nextDueDate), "pago hasta el día 10", "↗", "positive")}${stat("Mis ingresos", String(state.attendance.length), "histórico", "✓", "positive")}</div>` +
    `<div class="grid-2"><div class="card"><div class="card-head"><h3>Mis próximos pasos</h3></div><div class="alert-list"><div class="alert"><span class="alert-icon">${msg[0]}</span><div><strong>${esc(msg[1])}</strong><span>${esc(msg[2])}</span></div></div><div class="alert"><span class="alert-icon">⌁</span><div><strong>Ingresá con tu DNI</strong><span>En recepción registrás tu ingreso presentando tu DNI.</span></div></div></div></div><div class="card"><div class="card-head"><h3>Comunicados</h3></div><div class="alert-list">${state.announcements.slice(0, 4).map((a) => `<div class="alert"><span class="alert-icon">✦</span><div><strong>${esc(a.title)}</strong><span>${esc(a.text)}</span></div></div>`).join("") || '<p class="subtext">Sin comunicados.</p>'}</div></div></div>`
  );
}
PAGES.dashboard = dashboard;

/* ---------- Socios (admin/teacher) ---------- */
function membersPage() {
  const isTeacher = state.user.role === "TEACHER";
  const members = state.members;
  return (
    heading("Socios", isTeacher ? "Socios y rutinas" : "Socios", `${members.length} socios registrados`, isTeacher ? "" : '<button class="btn primary" data-modal="member">+ Nuevo socio</button>') +
    `<div class="card table-card"><div class="table-toolbar"><input class="search" id="member-search" placeholder="${isTeacher ? "⌕  Buscar por nombre o DNI..." : "⌕  Buscar por nombre, DNI o celular..."}"><select class="select" id="member-filter"><option value="">Todos los estados</option>${MEMBER_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join("")}</select></div><div class="table-scroll"><table><thead><tr><th>Socio</th><th>Plan</th><th>Próximo vencimiento</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="members-body">${memberRows(members)}</tbody></table></div></div>`
  );
}

function memberRows(members) {
  if (!members.length) return `<tr><td colspan="5"><div class="empty">Sin socios para mostrar.</div></td></tr>`;
  const isAdmin = state.user.role === "ADMIN";
  return members
    .map((m) => {
      const adminActions = isAdmin
        ? `<button class="btn small" data-action="edit-member" data-id="${m.id}">Editar</button><button class="btn small" data-action="reset-pin" data-id="${m.id}">PIN</button>${m.deactivatedManually ? `<button class="btn small" data-action="reactivate-member" data-id="${m.id}">Reactivar</button>` : `<button class="btn small danger" data-action="delete-member" data-id="${m.id}">Dar de baja</button>`}`
        : "";
      return `<tr><td><div class="member"><div class="avatar">${initials(m.name)}</div><div><b>${esc(m.name)}</b><span class="subtext">${memberContactText(m)}</span></div></div></td><td>${esc(m.planName || "—")}</td><td>${fmtDate(m.nextDueDate)}${m.unpaidCount ? `<span class="subtext">${m.unpaidCount} cuota${m.unpaidCount > 1 ? "s" : ""} impaga${m.unpaidCount > 1 ? "s" : ""} · ${money(m.debtAmount)}</span>` : ""}</td><td>${statusBadge(m)}</td><td><div class="row-actions"><button class="btn small" data-action="view-member" data-id="${m.id}">Ficha</button><button class="btn small" data-action="member-routine" data-id="${m.id}">Editar rutina</button>${waButton(m)}${adminActions}</div></td></tr>`;
    })
    .join("");
}
PAGES.members = membersPage;

/* ---------- Profesores (admin) ---------- */
function teachersPage() {
  return (
    heading("Equipo", "Profesores", `${state.teachers.length} profesores`, '<button class="btn primary" data-modal="teacher">+ Nuevo profesor</button>') +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Profesor</th><th>Especialidad</th><th>Celular</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${state.teachers.map((t) => `<tr><td><div class="member"><div class="avatar">${initials(t.name)}</div><div><b>${esc(t.name)}</b><span class="subtext">DNI ${esc(t.dni)}</span></div></div></td><td>${esc(t.specialty || "—")}</td><td>${esc(t.phone)}</td><td>${badge(t.status === "INACTIVE" ? "Inactivo" : "Activo", t.status === "INACTIVE" ? "inactive" : "active")}</td><td><div class="row-actions">${waButton(t)}<button class="btn small" data-action="edit-teacher" data-id="${t.id}">Editar</button><button class="btn small" data-action="reset-pin" data-id="${t.id}">PIN</button>${t.status === "INACTIVE" ? `<button class="btn small" data-action="reactivate-member" data-id="${t.id}">Reactivar</button>` : `<button class="btn small danger" data-action="delete-member" data-id="${t.id}">Baja</button>`}</div></td></tr>`).join("") || '<tr><td colspan="5"><div class="empty">Sin profesores.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES.teachers = teachersPage;

/* ---------- Cobros y vencimientos (admin) ---------- */
function paymentsPage() {
  const paid = state.payments.filter((p) => p.status === "PAID");
  const pending = state.payments.filter((p) => ["PENDING_CONFIRMATION", "PENDING"].includes(p.status));
  const overdueMembers = state.members.filter((m) => m.feeStatus === "VENCIDA");
  const overdueAmount = overdueMembers.reduce((a, m) => a + Number(m.overdueAmount || 0), 0);
  return (
    heading("Finanzas", "Cobros y vencimientos", "Todos los socios, su próximo cobro y vencimiento", '<button class="btn primary" data-modal="payment">+ Registrar cobro</button>') +
    `<div class="stats-grid">${stat("Cobrado", money(paid.reduce((a, p) => a + p.amount, 0)), `${paid.length} pagos confirmados`, "↗", "positive")}${stat("Pendientes", money(pending.reduce((a, p) => a + p.amount, 0)), `${pending.length} por confirmar`, "◷", "warning")}${stat("Cuotas vencidas", money(overdueAmount), `${overdueMembers.length} socios sin acceso`, "!", "negative")}</div>` +
    `<div class="card table-card">
      <div class="table-toolbar">
        <div>
          <h3 style="margin:0 0 4px">Socios y próximos vencimientos</h3>
          <p class="subtext" style="margin:0">La cuota se paga del día 1 al 10 de cada mes. El importe corresponde a 1 cuota del plan; del día 11 sin pago el socio queda inactivo y al pagar se reactiva.</p>
        </div>
        <div class="filters">
          <input class="search" id="payment-search" placeholder="⌕  Buscar por nombre, DNI o celular..." />
          <select class="select" id="payment-status"><option value="">Todos los estados</option>${MEMBER_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join("")}</select>
        </div>
      </div>
      <div class="table-scroll"><table><thead><tr><th>Socio</th><th>Plan</th><th>Próximo cobro</th><th>Vencimiento</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="payments-body">${paymentMemberRows(state.members)}</tbody></table></div>
    </div>` +
    `<div class="card table-card" style="margin-top:17px"><div class="table-toolbar"><h3 style="margin:0">Historial de cobros</h3><div class="filters"><input class="search" id="history-dni" placeholder="Filtrar por DNI"><input class="input" type="date" id="history-from"><input class="input" type="date" id="history-to"><button class="btn small" data-action="history-clear">Limpiar</button></div></div><div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Socio</th><th>DNI</th><th>Período abonado</th><th>Importe</th><th>Método</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="history-body">${paymentHistoryRows(state.payments)}</tbody></table></div></div>`
  );
}

function paymentMemberRows(members) {
  if (!members.length) return `<tr><td colspan="6"><div class="empty">Sin socios para mostrar.</div></td></tr>`;
  return members
    .map((m) => {
      const plan = planOf(m);
      const nextMonth = m.nextDueMonth || m.currentMonth || "";
      const extraFee = m.membershipStatus === "Inactivo" && m.feeStatusLabel && m.feeStatus !== "AL_DIA" ? `<span class="subtext">${esc(m.feeStatusLabel)}</span>` : "";
      return `<tr><td><div class="member"><div class="avatar">${initials(m.name)}</div><div><b>${esc(m.name)}</b><span class="subtext">DNI ${esc(m.dni)} · ${esc(memberPhoneText(m))}</span></div></div></td><td>${esc(m.planName || "—")}</td><td>${plan ? `<b>${money(plan.price)}</b><span class="subtext">${esc(monthLabel(nextMonth))}${m.unpaidCount > 1 ? ` · ${m.unpaidCount} cuotas impagas (${money(m.debtAmount)})` : ""}</span>` : '<span class="subtext">Sin plan</span>'}</td><td>${fmtDate(m.nextDueDate)}<span class="subtext">pago hasta el día 10</span></td><td>${statusBadge(m)}${extraFee}</td><td><div class="row-actions">${plan ? `<button class="btn small primary" data-action="new-payment" data-id="${m.id}">Cobrar</button>` : ""}${waButton(m)}</div></td></tr>`;
    })
    .join("");
}

function paymentHistoryRows(payments) {
  if (!payments.length) return `<tr><td colspan="8"><div class="empty">Sin cobros registrados.</div></td></tr>`;
  return payments
    .map((p) => {
      const isPending = ["PENDING_CONFIRMATION", "PENDING"].includes(p.status);
      const period = p.billingMonth
        ? `${esc(monthLabel(p.billingMonth))}<span class="subtext">${fmtDate(p.periodStart)} al ${fmtDate(p.periodEnd)}${p.cycles > 1 ? ` · ${p.cycles} cuotas` : ""}</span>`
        : "—";
      return `<tr><td>${fmtDate(p.date)}</td><td><b>${esc(p.memberName)}</b></td><td>${esc(p.memberDni || "—")}</td><td>${period}</td><td>${money(p.amount)}</td><td>${esc(methodLabel(p.method))}</td><td>${payStatusBadge(p.status)}</td><td><div class="row-actions">${isPending ? `<button class="btn small primary" data-action="confirm-payment" data-id="${p.id}">Confirmar</button><button class="btn small danger" data-action="reject-payment" data-id="${p.id}">Rechazar</button>` : ""}<button class="btn small" data-action="edit-payment" data-id="${p.id}">Editar</button>${p.memberPhone ? waButton({ name: p.memberName, phone: p.memberPhone }) : ""}</div></td></tr>`;
    })
    .join("");
}
PAGES.payments = paymentsPage;

/* ---------- Planes (admin) ---------- */
function plansPage() {
  return (
    heading("Catálogo", "Planes", "Definí precios y duración", '<button class="btn primary" data-modal="plan">+ Nuevo plan</button>') +
    `<div class="grid-3">${state.plans.map((p) => `<div class="card"><div class="card-head"><h3>${esc(p.name)}</h3>${badge(p.active ? "Activo" : "Inactivo", p.active ? "active" : "inactive")}</div><div class="stat-value">${money(p.price)}</div><p class="subtext">${p.durationDays} días · ${esc(p.desc || "")}</p><div class="progress"><i style="width:${Math.min(100, (p.memberCount / Math.max(state.members.length, 1)) * 100)}%"></i></div><p class="subtext">${p.memberCount} socios con este plan</p><div class="actions" style="margin-top:12px"><button class="btn small" data-action="edit-plan" data-id="${p.id}">Editar</button><button class="btn small danger" data-action="delete-plan" data-id="${p.id}">Eliminar</button></div></div>`).join("") || '<div class="empty">Sin planes.</div>'}</div>`
  );
}
PAGES.plans = plansPage;

/* ---------- Rutinas (admin/teacher) ---------- */
// Lista de ejercicios con columnas separadas: Ejercicio | Series | Reps | Descanso.
function exerciseListHtml(exercises) {
  if (!exercises?.length) return '<p class="subtext" style="margin:8px 0 0">Sin ejercicios este día.</p>';
  return `<div class="exercise-table">
    <div class="exercise-row exercise-row-head"><span>Ejercicio</span><span>Series</span><span>Reps</span><span>Descanso</span></div>
    ${exercises
      .map(
        (ex) =>
          `<div class="exercise-row"><b>${esc(ex.name)}</b><span>${esc(ex.sets)}</span><span>${esc(ex.reps)}</span><span>${esc(ex.restSeconds)} s</span></div>`,
      )
      .join("")}
  </div>`;
}

function routinesPage() {
  return (
    heading("Entrenamiento", "Rutinas", "Plantillas con ejercicios por día", '<button class="btn primary" data-modal="routine">+ Nueva rutina</button>') +
    `<div class="grid-3">${state.routines.map((r) => `<div class="card"><div class="card-head"><h3>${esc(r.name)}</h3></div><p class="subtext">${esc(r.desc || "")}</p><p class="subtext" style="margin-top:8px">Creada por <b style="color:var(--text)">${esc(routineAuthorLabel(r))}</b></p>${(r.days || []).map((d) => `<div style="margin-top:10px"><b style="font-size:12px">${esc(d.day)}</b>${exerciseListHtml(d.exercises)}</div>`).join("")}<div class="actions" style="margin-top:12px"><button class="btn small" data-action="edit-routine" data-id="${r.id}">Editar</button>${state.user.role === "ADMIN" ? `<button class="btn small danger" data-action="delete-routine" data-id="${r.id}">Eliminar</button>` : ""}</div></div>`).join("") || '<div class="empty">Sin rutinas.</div>'}</div>`
  );
}
PAGES.routines = routinesPage;

/* ---------- Asistencias (admin/teacher) ---------- */
function attendanceStats() {
  const list = state.attendance;
  const month = todayISO().slice(0, 7);

  let last = null;
  const byHour = {};
  list.forEach((a) => {
    const t = new Date(`${a.date}T${a.time || "00:00"}:00`).getTime();
    if (!Number.isNaN(t) && (!last || t > last.t)) last = { a, t };
    const h = String(a.time || "").slice(0, 2);
    if (h) byHour[h] = (byHour[h] || 0) + 1;
  });

  let peakHour = null;
  let peakCount = 0;
  for (const [h, c] of Object.entries(byHour)) {
    if (c > peakCount) { peakCount = c; peakHour = h; }
  }

  const daysAtPeak = new Set();
  list.forEach((a) => {
    if (String(a.time || "").slice(0, 2) === peakHour) daysAtPeak.add(a.date);
  });
  const avgPeak = daysAtPeak.size ? peakCount / daysAtPeak.size : 0;

  const newMembers = state.members.filter((m) => m.joinedAt && m.joinedAt.slice(0, 7) === month).length;

  const activeThisMonth = new Set(
    list.filter((a) => a.date && a.date.slice(0, 7) === month).map((a) => a.userId),
  ).size;
  const retention = state.members.length ? Math.round((activeThisMonth / state.members.length) * 100) : 0;

  return { last, peakHour, avgPeak, newMembers, retention };
}

function paymentsByMethod() {
  const sums = { MERCADO_PAGO: 0, TRANSFER: 0, CASH: 0, OTHER_WALLET: 0 };
  state.payments.forEach((p) => {
    if (p.status === "PAID" && p.method in sums) sums[p.method] += Number(p.amount || 0);
  });
  return Object.entries(sums).map(([m, v]) => {
    const r = Math.round(v);
    return [PAY_METHOD[m] || m, r, r > 0 ? money(r) : "0"];
  });
}

function attendanceByHour() {
  const byHour = {};
  state.attendance.forEach((a) => {
    const h = String(a.time || "").slice(0, 2);
    if (h) byHour[h] = (byHour[h] || 0) + 1;
  });
  return Object.entries(byHour)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([h, c]) => [`${h}:00`, c]);
}

function attendancePage() {
  const today = state.attendance.filter((a) => a.date === todayISO());
  const s = attendanceStats();
  return (
    heading("Registro", "Asistencias", "Ingresos de los socios", '<button class="btn primary" data-page="access">⌁ Ir a recepción</button>') +
    `<div class="stats-grid">${stat("Ingresos hoy", String(today.length), "Registros de hoy", "✓", "positive")}${stat("Último ingreso", s.last ? `${fmtDate(s.last.a.date)} · ${s.last.a.time}` : "—", "Más reciente", "◷", "positive")}${stat("Hora pico", s.peakHour ? `${s.peakHour}:00` : "—", "Más concurrida", "◒", "positive")}</div>` +
    `<div class="card table-card"><div class="table-toolbar"><input class="search" id="attendance-search" placeholder="⌕  Buscar socio o DNI..."><input class="input" type="date" id="attendance-date"></div><div class="table-scroll"><table><thead><tr><th>Socio</th><th>Fecha</th><th>Hora</th><th>Método</th><th>Estado</th><th>Contacto</th></tr></thead><tbody id="attendance-body">${attendanceRows(state.attendance)}</tbody></table></div></div>`
  );
}
function attendanceRows(list) {
  if (!list.length) return `<tr><td colspan="6"><div class="empty">Sin registros.</div></td></tr>`;
  return list
    .map((a) => `<tr><td><div class="member"><div class="avatar">${initials(a.memberName)}</div><div><b>${esc(a.memberName)}</b><span class="subtext">DNI ${esc(a.memberDni || "—")}</span></div></div></td><td>${fmtDate(a.date)}</td><td>${esc(a.time)}</td><td>${esc(attendanceMethodLabel(a.method))}</td><td>${badge("Ingreso registrado", "paid")}</td><td>${waButton({ name: a.memberName, phone: a.memberPhone })}</td></tr>`)
    .join("");
}
PAGES.attendance = attendancePage;

/* ---------- Comunicados (admin) ---------- */
function announcementsPage() {
  return (
    heading("Comunicación", "Comunicados", "Avisos para tus socios", state.user.role === "ADMIN" ? '<button class="btn primary" data-modal="announcement">+ Nuevo comunicado</button>' : "") +
    `<div class="alert-list">${state.announcements.map((a) => { const st = announcementStatus(a); return `<div class="alert"><span class="alert-icon">✦</span><div><strong>${esc(a.title)}</strong><span>${esc(a.text)}</span><span class="subtext">${esc(audienceLabel(a.audience))} · ${esc(st.detail)} · ${a.authorName ? `por ${esc(a.authorName)} · ` : ""}${new Date(a.createdAt).toLocaleDateString("es-AR")}</span></div>${state.user.role === "ADMIN" ? `<div class="row-actions" style="align-items:center">${badge(st.label, st.cls)}<button class="btn small danger" data-action="delete-announcement" data-id="${a.id}">Eliminar</button></div>` : `<div>${badge(st.label, st.cls)}</div>`}</div>`; }).join("") || '<div class="empty">Sin comunicados.</div>'}</div>`
  );
}
PAGES.announcements = announcementsPage;

/* ---------- Estadísticas (admin/teacher) ---------- */
function statsPage() {
  const s = state.stats || {};
  const isAdmin = state.user.role === "ADMIN";
  const memberDist = [
    ["Al día", s.members?.["Al día"] ?? 0],
    ["Cuota pendiente", s.members?.["Cuota pendiente"] ?? 0],
    ["Cuota vencida", s.members?.["Cuota vencida"] ?? 0],
    ["Inactivos", s.members?.Inactivo ?? 0],
    ["Sin plan", s.members?.["Sin plan"] ?? 0],
  ];
  return (
    heading("Estadísticas", "Gráficos", "Distribuciones en gráficos de barras") +
    `<div class="grid-2">
      <div class="card"><div class="card-head"><h3>Estado de socios</h3><span>Distribución</span></div>${barChart(memberDist)}</div>
      <div class="card"><div class="card-head"><h3>Facturación por mes</h3><span>Últimos 6 meses</span></div>${barChart(monthlyRevenue())}</div>
      <div class="card"><div class="card-head"><h3>Ingresos por hora</h3><span>Distribución</span></div>${barChart(attendanceByHour())}</div>
      <div class="card"><div class="card-head"><h3>Asistencias por día</h3><span>Día de la semana</span></div>${barChart(attendanceByWeekday())}</div>
      ${isAdmin ? `<div class="card"><div class="card-head"><h3>Pagos por método</h3><span>Importe cobrado</span></div>${barChart(paymentsByMethod())}</div>` : ""}
    </div>` +
    (isAdmin ? monthlyReportCard() : "")
  );
}
PAGES.stats = statsPage;

/* ---------- Control de acceso ---------- */
function accessPage() {
  if (state.user.role === "MEMBER") return memberAccess();
  return staffAccess();
}

function accessInfoHtml(member) {
  const feeTone = member.feeStatus === "VENCIDA" ? "bad" : member.feeStatus === "PENDIENTE" ? "warn" : "ok";
  return `<div class="access-info">
    <div><small>DNI</small><strong>${esc(member.dni)}</strong></div>
    <div><small>PLAN</small><strong>${esc(member.planName || "Sin plan")}</strong></div>
    <div><small>ESTADO DE CUOTA</small><strong class="fee-text ${feeTone}">${esc(member.feeStatusLabel || "—")}</strong></div>
    <div><small>ÚLTIMO PAGO</small><strong>${member.lastPaymentDate ? fmtDate(member.lastPaymentDate) : "Sin pagos"}</strong></div>
    <div><small>PRÓXIMO VENCIMIENTO</small><strong>${fmtDate(member.nextDueDate)}</strong></div>
    <div><small>ESTADO DEL SOCIO</small><strong>${member.status === "ACTIVE" ? "Activo" : "Inactivo"}</strong></div>
  </div>`;
}

function accessResultHtml(data) {
  if (!data) {
    return `<div class="reception-idle"><div class="reception-idle-icon">⌁</div><strong>Esperando DNI…</strong><span>El resultado del acceso aparecerá acá.</span></div>`;
  }
  const kind = data.result === "ALLOWED" ? "allowed" : data.result === "DENIED" ? "denied" : "notfound";
  const icon = kind === "allowed" ? "✓" : kind === "notfound" ? "?" : "✕";
  const m = data.member || null;
  const title = data.message || (kind === "allowed" ? "ACCESO PERMITIDO" : kind === "denied" ? "ACCESO DENEGADO" : "SOCIO NO ENCONTRADO");
  return `<div class="access-result-card ${kind}">
    <div class="access-verdict">
      <div class="access-icon">${icon}</div>
      <div class="access-verdict-text">
        <div class="access-title">${esc(title)}</div>
        ${data.reason ? `<div class="access-reason">${esc(data.reason)}</div>` : ""}
        ${m ? `<div class="access-name">${esc(m.name)}</div>` : ""}
        <div class="access-detail">${esc(data.detail || "")}</div>
        ${data.alreadyRegistered ? '<div class="access-flag">Asistencia de hoy ya registrada</div>' : ""}
      </div>
    </div>
    ${m ? accessInfoHtml(m) : ""}
  </div>`;
}

function staffAccess() {
  const today = todayISO();
  const todayCount = state.attendance.filter((a) => a.date === today).length;
  return `
  <div class="reception" id="reception">
    <div class="reception-head">
      <div>
        <span class="eyebrow">Recepción</span>
        <h1>Control de acceso</h1>
        <p class="subtext">Ingresá el DNI del socio y presioná Enter. El foco queda siempre en el campo.</p>
      </div>
      <div class="reception-head-actions">
        <div class="reception-counter"><b id="reception-count">${todayCount}</b><small>ingresos hoy</small></div>
        <button type="button" class="btn" data-action="reception-fullscreen" id="reception-fullscreen">Pantalla completa</button>
      </div>
    </div>
    <form id="access-form" class="reception-form" autocomplete="off" novalidate>
      <label for="access-dni">DNI del socio</label>
      <input id="access-dni" name="dni" class="reception-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="12" placeholder="Ej: 28456123" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus aria-label="DNI del socio" />
      <p class="reception-hint" id="access-hint">Teclado numérico o físico · Enter para consultar</p>
      <button type="submit" class="sr-only" tabindex="-1" aria-hidden="true">Consultar</button>
    </form>
    <div class="reception-result" id="access-result" aria-live="polite">${accessResultHtml(null)}</div>
  </div>`;
}

function initReception() {
  const root = document.getElementById("reception");
  const input = document.getElementById("access-dni");
  const form = document.getElementById("access-form");
  const result = document.getElementById("access-result");
  const hint = document.getElementById("access-hint");
  const countEl = document.getElementById("reception-count");
  if (!root || !input || !form || !result) return;

  const baseHint = "Teclado numérico o físico · Enter para consultar";
  let busy = false;
  let hintTimer = null;
  let clearTimer = null;

  const clearResult = () => {
    clearTimer = null;
    if (result) result.innerHTML = accessResultHtml(null);
  };

  const focusInput = () => {
    if (document.body.classList.contains("reception-mode") && document.activeElement !== input) {
      input.focus({ preventScroll: true });
    }
  };
  const setHint = (text, isError = false) => {
    if (!hint) return;
    hint.textContent = text;
    hint.classList.toggle("error", isError);
    clearTimeout(hintTimer);
    if (isError) hintTimer = setTimeout(() => setHint(baseHint), 3500);
  };
  const canStealFocus = (el) => {
    if (!el || el === document.body || el === document.documentElement) return true;
    if (el.closest(".sidebar, .reception-head, .modal-backdrop, #toast-root")) return false;
    if (el.closest("a, button, select, textarea, input:not(#access-dni)")) return false;
    return true;
  };
  const onFocusIn = (e) => {
    if (document.querySelector(".modal-backdrop")) return;
    if (!canStealFocus(e.target)) return;
    focusInput();
  };
  const onClick = (e) => {
    if (document.querySelector(".modal-backdrop")) return;
    if (e.target.closest(".sidebar, .reception-head, a, button")) return;
    focusInput();
  };
  const onKeyDown = (e) => {
    if (document.querySelector(".modal-backdrop")) return;
    if (document.activeElement === input) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 && /[0-9]/.test(e.key)) {
      e.preventDefault();
      input.value = (input.value + e.key).slice(0, 12);
      focusInput();
    } else if (e.key === "Backspace") {
      e.preventDefault();
      input.value = input.value.slice(0, -1);
      focusInput();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (input.value.trim()) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    } else if (e.key === "Tab") {
      // El foco permanece en el campo de DNI: no se navega a otros controles por error.
      e.preventDefault();
      focusInput();
    }
  };
  const onFullscreenChange = () => {
    const btn = document.getElementById("reception-fullscreen");
    if (btn) btn.textContent = document.fullscreenElement ? "Salir de pantalla completa" : "Pantalla completa";
  };

  input.addEventListener("input", () => {
    const clean = input.value.replace(/\D/g, "").slice(0, 12);
    if (clean !== input.value) input.value = clean;
    if (hint?.classList.contains("error")) setHint(baseHint);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const dni = input.value.replace(/\D/g, "");
    if (dni.length < 4) {
      setHint("Ingresá un DNI válido (mínimo 4 dígitos).", true);
      input.value = dni;
      focusInput();
      return;
    }
    busy = true;
    input.readOnly = true;
    clearTimeout(clearTimer);
    result.innerHTML = `<div class="reception-loading"><span class="reception-spinner"></span>Consultando DNI ${esc(dni)}…</div>`;
    try {
      const data = await api.post("/api/attendance/access", { dni });
      result.innerHTML = accessResultHtml(data);
      if (data.result === "ALLOWED" && data.attendance) {
        const att = data.attendance;
        if (!state.attendance.some((a) => a.id === att.id)) {
          state.attendance.unshift(att);
          if (countEl) countEl.textContent = String(state.attendance.filter((a) => a.date === todayISO()).length);
          // Avisa a las otras pestañas (panel) que cambió el ingreso de hoy.
          try { localStorage.setItem("gymcontrol:attendance:changed", String(Date.now())); } catch { /* sin acceso a storage */ }
        }
      }
      setHint(baseHint);
    } catch (err) {
      result.innerHTML = `<div class="access-result-card notfound">
        <div class="access-verdict">
          <div class="access-icon">!</div>
          <div class="access-verdict-text">
            <div class="access-title">NO SE PUDO CONSULTAR</div>
            <div class="access-detail">${esc(err.message || "Intentá nuevamente.")}</div>
          </div>
        </div>
      </div>`;
    } finally {
      busy = false;
      input.readOnly = false;
      input.value = "";
      // El resultado queda visible 5 segundos y luego se limpia para el próximo socio.
      clearTimer = setTimeout(clearResult, 5000);
      requestAnimationFrame(focusInput);
      setTimeout(focusInput, 60);
    }
  });

  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("fullscreenchange", onFullscreenChange);
  onFullscreenChange();
  focusInput();
  pageCleanup.push(() => {
    clearTimeout(hintTimer);
    clearTimeout(clearTimer);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("click", onClick);
    document.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("fullscreenchange", onFullscreenChange);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  });
}

function memberAccess() {
  const m = state.user;
  const today = state.attendance.find((a) => a.date === todayISO());
  const denied = !m.accessAllowed;
  return (
    heading("Acceso", "Mi acceso", "Tu estado de acceso al gimnasio") +
    `<div class="card access-member-card">
      <div class="access-self ${denied ? "denied" : "allowed"}">
        <div class="access-icon">${denied ? "✕" : "✓"}</div>
        <div class="access-verdict-text">
          <div class="access-title">${denied ? "ACCESO DENEGADO" : "ACCESO HABILITADO"}</div>
          ${denied && m.accessReason ? `<div class="access-reason">${esc(m.accessReason)}</div>` : ""}
          <div class="access-detail">${esc(m.accessMessage || (denied ? "Regularizá tu situación en administración." : "Podés ingresar presentando tu DNI en recepción."))}</div>
        </div>
      </div>
      <div class="detail-grid" style="margin-top:16px">
        <div class="detail-item"><small>ESTADO DE CUOTA</small><strong>${esc(m.feeStatusLabel || "—")}</strong></div>
        <div class="detail-item"><small>PRÓXIMO VENCIMIENTO</small><strong>${fmtDate(m.nextDueDate)}</strong></div>
        <div class="detail-item"><small>ÚLTIMO PAGO</small><strong>${m.lastPaymentDate ? fmtDate(m.lastPaymentDate) : "Sin pagos"}</strong></div>
        <div class="detail-item"><small>INGRESO DE HOY</small><strong>${today ? `${esc(today.time)} hs · registrado` : "Todavía no registrado"}</strong></div>
      </div>
      <p class="subtext" style="margin-top:14px">El ingreso se registra en recepción cuando presentás tu DNI. Si tenés la cuota vencida, regularizala desde “Mis pagos” y el acceso se restablece automáticamente.</p>
      ${m.feeStatus === "VENCIDA" || m.feeStatus === "PENDIENTE" ? '<button class="btn primary" data-modal="member-payment" style="margin-top:12px">Pagar cuota</button>' : ""}
    </div>`
  );
}
PAGES.access = accessPage;

/* ---------- Miembros (miembrosía) ---------- */
function membershipPage() {
  const m = state.user;
  const p = planOf(m);
  return (
    heading("Mi espacio", "Mi membresía", "Detalle de tu plan") +
    `<div class="card member-hero"><div class="avatar">${initials(m.name)}</div><div><h2>${esc(m.name)}</h2><span class="subtext">DNI ${esc(m.dni)} · ${esc(memberPhoneText(m))}</span></div><div style="margin-left:auto">${statusBadge(m)}</div></div>` +
    `<div class="card"><div class="detail-grid"><div class="detail-item"><small>PLAN ACTUAL</small><strong>${esc(m.planName || "Sin plan")}</strong></div><div class="detail-item"><small>IMPORTE MENSUAL</small><strong>${money(p?.price || 0)} / mes</strong></div><div class="detail-item"><small>ESTADO DE CUOTA</small><strong class="fee-text ${m.feeStatus === "VENCIDA" ? "bad" : m.feeStatus === "PENDIENTE" ? "warn" : "ok"}">${esc(m.feeStatusLabel || "—")}</strong></div><div class="detail-item"><small>ESTADO DEL SOCIO</small><strong>${m.accessAllowed ? "Activo (puede ingresar)" : m.status === "ACTIVE" ? "Activo" : "Inactivo (sin acceso)"}</strong></div><div class="detail-item"><small>PRÓXIMO VENCIMIENTO</small><strong>${fmtDate(m.nextDueDate)}</strong></div><div class="detail-item"><small>ÚLTIMO PAGO</small><strong>${m.lastPaymentDate ? fmtDate(m.lastPaymentDate) : "Sin pagos"}</strong></div><div class="detail-item"><small>PERÍODO PAGO HASTA</small><strong>${m.periodEnd ? fmtDate(m.periodEnd) : "—"}</strong></div><div class="detail-item"><small>CUOTAS IMPAGAS</small><strong>${m.unpaidCount ? `${m.unpaidCount} · ${money(m.debtAmount)}` : "Ninguna"}</strong></div><div class="detail-item"><small>ALTA</small><strong>${fmtDate(m.joinedAt)}</strong></div></div></div>`
  );
}
PAGES.membership = membershipPage;

/* ---------- Mis pagos (socio) ---------- */
function myPaymentsPage() {
  const m = state.user;
  return (
    heading("Mi espacio", "Mis pagos", "Informá tu pago o pagá online y consultá tu historial", m.planId ? '<button class="btn primary" data-modal="member-payment">Pagar cuota</button>' : "") +
    `<div class="card" style="margin-bottom:17px"><div class="detail-grid"><div class="detail-item"><small>ESTADO DE CUOTA</small><strong class="fee-text ${m.feeStatus === "VENCIDA" ? "bad" : m.feeStatus === "PENDIENTE" ? "warn" : "ok"}">${esc(m.feeStatusLabel || "—")}</strong></div><div class="detail-item"><small>IMPORTE MENSUAL</small><strong>${money(planOf(m)?.price || 0)}</strong></div><div class="detail-item"><small>PRÓXIMO VENCIMIENTO</small><strong>${fmtDate(m.nextDueDate)}</strong></div><div class="detail-item"><small>PRÓXIMO PERÍODO A ABONAR</small><strong>${m.planId ? esc(monthLabel(defaultBillingMonth(m))) : "—"}</strong></div></div><p class="subtext" style="margin-top:12px">La cuota mensual se paga del día 1 al 10. Con el pago al día tu acceso permanece habilitado.</p><p class="subtext" style="margin-top:8px"><b style="color:var(--text)">Informar pago:</b> efectivo, transferencia u otra billetera (queda pendiente de confirmación en recepción). <b style="color:var(--text)">Mercado Pago:</b> pago online, integración próximamente.</p></div>` +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Período abonado</th><th>Importe</th><th>Método</th><th>Estado</th></tr></thead><tbody>${state.payments.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${p.billingMonth ? `${esc(monthLabel(p.billingMonth))}<span class="subtext">${fmtDate(p.periodStart)} al ${fmtDate(p.periodEnd)}${p.cycles > 1 ? ` · ${p.cycles} cuotas` : ""}</span>` : "—"}</td><td>${money(p.amount)}</td><td>${esc(methodLabel(p.method))}</td><td>${payStatusBadge(p.status)}</td></tr>`).join("") || '<tr><td colspan="5"><div class="empty">Sin pagos.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES["my-payments"] = myPaymentsPage;

/* ---------- Mi rutina (socio) ---------- */
function myRoutinePage() {
  const r = state.myRoutine;
  const routine = r?.routine;
  const customDays = r?.customDays || [];
  const days = customDays.length ? customDays : routine?.days || [];
  const isCustom = customDays.length > 0;
  const title = routine ? routine.name : isCustom ? "Personalizada" : null;

  const renderDay = (day) =>
    `<div class="routine-day-panel"><div class="card-head"><h3>${esc(day.day)}</h3><span>${day.exercises.length} ${day.exercises.length === 1 ? "ejercicio" : "ejercicios"}</span></div>${exerciseListHtml(day.exercises)}</div>`;

  return (
    heading("Mi espacio", "Mi rutina", title ? esc(title) : "Sin rutina asignada") +
    `<div class="card"><div class="detail-grid"><div class="detail-item"><small>RUTINA</small><strong>${title ? esc(title) : "—"}</strong></div><div class="detail-item"><small>CANTIDAD DE DÍAS</small><strong>${days.length}</strong></div><div class="detail-item"><small>ORIGEN</small><strong>${isCustom ? "Personalizada por tu profesor" : routine ? "Plantilla general" : "—"}</strong></div></div></div>` +
    (days.length
      ? `<div style="margin-top:17px;display:grid;gap:14px">${days.map(renderDay).join("")}</div>`
      : '<div class="empty" style="margin-top:17px">Sin rutina asignada. Pedísela a tu profesor.</div>')
  );
}
PAGES["my-routine"] = myRoutinePage;

/* ---------- Mis asistencias (socio) ---------- */
function myAttendancePage() {
  return (
    heading("Mi espacio", "Mis asistencias", "Historial de ingresos") +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Hora</th><th>Método</th></tr></thead><tbody>${state.attendance.map((a) => `<tr><td>${fmtDate(a.date)}</td><td>${esc(a.time)}</td><td>${esc(attendanceMethodLabel(a.method))}</td></tr>`).join("") || '<tr><td colspan="3"><div class="empty">Sin registros.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES["my-attendance"] = myAttendancePage;

/* ---------- Evaluaciones (admin/teacher) ---------- */
function evaluationsPage() {
  const sorted = [...state.evaluations].sort(
    (a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id,
  );
  const countByMember = {};
  sorted.forEach((e) => {
    countByMember[e.userId] = (countByMember[e.userId] || 0) + 1;
  });
  return (
    heading("Seguimiento", "Evaluaciones", "Mediciones y progreso", '<button class="btn primary" data-modal="evaluation">+ Nueva evaluación</button>') +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Socio</th><th>Fecha</th><th>Peso</th><th>Grasa</th><th>Altura</th><th>Cintura</th><th>Notas</th><th>Acciones</th></tr></thead><tbody>${sorted
      .map(
        (e) => `<tr><td><b>${esc(e.memberName)}</b></td><td>${fmtDate(e.date)}</td><td>${e.weight != null ? decimalText(e.weight) + " kg" : "—"}</td><td>${e.bodyFat != null ? decimalText(e.bodyFat) + "%" : "—"}</td><td>${e.height != null ? decimalText(e.height) + " cm" : "—"}</td><td>${e.waist != null ? decimalText(e.waist) + " cm" : "—"}</td><td>${esc(e.notes || "—")}</td><td><div class="row-actions"><button class="btn small" data-action="edit-evaluation" data-id="${e.id}">Editar</button><button class="btn small" data-action="evaluation-history" data-id="${e.userId}">Historial</button><button class="btn small" data-action="evaluation-compare" data-id="${e.userId}" ${countByMember[e.userId] < 2 ? "disabled" : ""}>Comparar</button>${waButton({ name: e.memberName, phone: e.memberPhone })}<button class="btn small danger" data-action="delete-evaluation" data-id="${e.id}">Eliminar</button></div></td></tr>`,
      )
      .join("") || '<tr><td colspan="8"><div class="empty">Sin evaluaciones.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES.evaluations = evaluationsPage;

function evaluationsForMember(memberId) {
  return state.evaluations
    .filter((e) => e.userId === memberId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
}

function evaluationHistoryModal(memberId) {
  const list = evaluationsForMember(memberId);
  if (!list.length) return toast("Sin evaluaciones para este socio");
  const name = list[0].memberName;
  closeModal();
  return showModal(
    `Historial de ${name}`,
    `<p class="subtext" style="margin:0 0 12px">Todas las mediciones cargadas para este socio.</p>
    <div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Peso</th><th>Grasa</th><th>Altura</th><th>Cintura</th><th>Notas</th><th>Acciones</th></tr></thead><tbody>${list
      .map(
        (e) => `<tr><td><b>${fmtDate(e.date)}</b></td><td>${e.weight != null ? decimalText(e.weight) + " kg" : "—"}</td><td>${e.bodyFat != null ? decimalText(e.bodyFat) + "%" : "—"}</td><td>${e.height != null ? decimalText(e.height) + " cm" : "—"}</td><td>${e.waist != null ? decimalText(e.waist) + " cm" : "—"}</td><td>${esc(e.notes || "—")}</td><td><div class="row-actions"><button class="btn small" data-action="edit-evaluation" data-id="${e.id}">Editar</button>${list.length >= 2 ? `<button class="btn small" data-action="evaluation-compare" data-id="${e.userId}">Comparar</button>` : ""}<button class="btn small danger" data-action="delete-evaluation" data-id="${e.id}">Eliminar</button></div></td></tr>`,
      )
      .join("")}</tbody></table></div>
    <div class="modal-actions"><button type="button" class="btn primary" data-close>Cerrar</button></div>`,
  );
}

function evaluationCompareModal(memberId) {
  const list = evaluationsForMember(memberId);
  if (list.length < 2) return toast("Se necesitan al menos 2 evaluaciones para comparar");
  const name = list[0].memberName;
  const options = list
    .map(
      (e) =>
        `<option value="${e.id}">${fmtDate(e.date)}${e.weight != null ? ` · ${decimalText(e.weight)} kg` : ""}</option>`,
    )
    .join("");
  closeModal();
  const modal = showModal(
    `Comparar evaluaciones · ${name}`,
    `<div class="form-grid">
      <div class="field"><label>Medición anterior</label><select class="select" id="compare-from">${options}</select></div>
      <div class="field"><label>Medición nueva</label><select class="select" id="compare-to">${options}</select></div>
    </div>
    <div id="compare-result" style="margin-top:14px"></div>
    <div class="modal-actions"><button type="button" class="btn primary" data-close>Cerrar</button></div>`,
  );
  const fromSel = modal.querySelector("#compare-from");
  const toSel = modal.querySelector("#compare-to");
  fromSel.value = String(list[1].id);
  toSel.value = String(list[0].id);

  const rowMetric = (label, key, unit) => {
    const a = list.find((e) => String(e.id) === fromSel.value)?.[key];
    const b = list.find((e) => String(e.id) === toSel.value)?.[key];
    const hasA = a !== null && a !== undefined;
    const hasB = b !== null && b !== undefined;
    let diff = "—";
    let cls = "muted";
    if (hasA && hasB) {
      const rounded = Math.round((Number(b) - Number(a)) * 10) / 10;
      if (rounded === 0) {
        diff = "Sin cambios";
      } else {
        diff = `${rounded > 0 ? "↑ +" : "↓ "}${String(rounded).replace(".", ",")}${unit ? ` ${unit}` : ""}`;
        cls = key === "height" ? "muted" : rounded > 0 ? "warn" : "ok";
      }
    }
    return `<tr><td><b>${esc(label)}</b></td><td>${hasA ? `${esc(decimalText(a))}${unit ? ` ${esc(unit)}` : ""}` : "—"}</td><td>${hasB ? `${esc(decimalText(b))}${unit ? ` ${esc(unit)}` : ""}` : "—"}</td><td><strong class="fee-text ${cls}">${esc(diff)}</strong></td></tr>`;
  };

  const renderCompare = () => {
    const a = list.find((e) => String(e.id) === fromSel.value);
    const b = list.find((e) => String(e.id) === toSel.value);
    modal.querySelector("#compare-result").innerHTML = `
      <div class="detail-grid" style="margin-bottom:12px">
        <div class="detail-item"><small>MEDICIÓN ANTERIOR</small><strong>${fmtDate(a?.date)}</strong></div>
        <div class="detail-item"><small>MEDICIÓN NUEVA</small><strong>${fmtDate(b?.date)}</strong></div>
      </div>
      <div class="table-scroll"><table><thead><tr><th>Medición</th><th>Anterior</th><th>Nueva</th><th>Diferencia</th></tr></thead><tbody>
        ${rowMetric("Peso", "weight", "kg")}
        ${rowMetric("Grasa corporal", "bodyFat", "%")}
        ${rowMetric("Altura", "height", "cm")}
        ${rowMetric("Cintura", "waist", "cm")}
      </tbody></table></div>
      ${
        a?.notes || b?.notes
          ? `<div class="detail-grid" style="margin-top:12px"><div class="detail-item"><small>NOTAS ANTERIORES</small><strong>${esc(a?.notes || "—")}</strong></div><div class="detail-item"><small>NOTAS NUEVAS</small><strong>${esc(b?.notes || "—")}</strong></div></div>`
          : ""
      }`;
  };
  fromSel.addEventListener("change", renderCompare);
  toSel.addEventListener("change", renderCompare);
  renderCompare();
}

/* ======================== Formularios ======================== */
function field(label, name, value = "", placeholder = "", type = "text") {
  return `<div class="field"><label>${esc(label)}</label><input class="input" type="${type}" name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" /></div>`;
}
// Acepta coma o punto decimal (ej: 75,5 o 75.5) para pesos/mediciones.
function parseDecimal(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().replace(/\s+/g, "").replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error("Ingresá un número válido (podés usar coma, ej: 75,5)");
  }
  return n;
}
function decimalText(value) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value).replace(".", ",");
}
function decimalInput(value) {
  return value === null || value === undefined ? "" : String(value).replace(".", ",");
}
function decimalField(label, name, value = "", placeholder = "Ej: 75,5") {
  return `<div class="field"><label>${esc(label)}</label><input class="input" type="text" inputmode="decimal" name="${name}" value="${esc(decimalInput(value))}" placeholder="${esc(placeholder)}" /></div>`;
}
function select(label, name, value, options, emptyLabel = null) {
  const items = (emptyLabel !== null ? [{ value: "", label: emptyLabel }] : []).concat(
    options.map((o) => (typeof o === "string" ? { value: o, label: o } : o)),
  );
  return `<div class="field"><label>${esc(label)}</label><select class="select" name="${name}">${items
    .map((o) => `<option value="${esc(o.value)}" ${o.value === value ? "selected" : ""}>${esc(o.label)}</option>`)
    .join("")}</select></div>`;
}

function memberModal(kind = "member", id = null) {
  const isTeacher = kind === "teacher";
  const existing = id ? [...state.members, ...state.teachers].find((m) => m.id === id) : null;
  const plans = state.plans.map((p) => p.name);
  const routines = state.routines.map((r) => r.name);
  const currentPlan = existing ? existing.planName || "" : plans[0] || "";
  const currentRoutine = existing
    ? state.routines.find((r) => r.id === existing.routineId)?.name || ""
    : routines[0] || "";
  const title = existing ? `Editar ${isTeacher ? "profesor" : "socio"}` : `Nuevo ${isTeacher ? "profesor" : "socio"}`;
  return showModal(
    title,
    `<form id="member-form" data-id="${existing?.id || ""}" data-kind="${kind}">
      <div class="form-grid">
        ${field("Nombre completo", "name", existing?.name || "", "Ej: Juan Pérez")}
        ${field("DNI", "dni", existing?.dni || "", "Sin puntos")}
        ${field("Celular", "phone", existing?.phone || "", "Ej: 11 5320 4010")}
        ${isTeacher ? field("Especialidad", "specialty", existing?.specialty || "", "Ej: Fuerza e hipertrofia") : select("Plan", "planId", currentPlan, plans, "Sin plan")}
        ${isTeacher ? "" : select("Rutina", "routineId", currentRoutine, routines, "Sin rutina")}
      </div>
      ${existing && !isTeacher ? `<div class="member-contact-row">${waButton(existing)}<span class="subtext">Abrir chat de WhatsApp con ${esc(existing.name)}${existing.phone ? "" : " (sin teléfono registrado)"}</span></div>` : ""}
      <p class="subtext" style="margin-top:12px">Al crear, se genera un PIN inicial seguro que deberás entregarle al usuario.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

// Ficha individual del socio con su estado real de cuota y acceso.
function memberDetailModal(id) {
  const m = state.members.find((x) => x.id === id);
  if (!m) return toast("Socio no encontrado");
  const plan = planOf(m);
  const feeTone = m.feeStatus === "VENCIDA" ? "bad" : m.feeStatus === "PENDIENTE" ? "warn" : "ok";
  return showModal(
    `Ficha del socio`,
    `<div class="member-hero" style="padding:0 0 16px;border-bottom:1px solid var(--line);margin-bottom:16px">
      <div class="avatar">${initials(m.name)}</div>
      <div><h2>${esc(m.name)}</h2><span class="subtext">${memberContactText(m)}</span></div>
      <div style="margin-left:auto">${statusBadge(m)}</div>
    </div>
    <div class="detail-grid">
      <div class="detail-item"><small>PLAN</small><strong>${esc(m.planName || "Sin plan")}</strong></div>
      <div class="detail-item"><small>IMPORTE MENSUAL</small><strong>${plan ? money(plan.price) : "—"}</strong></div>
      <div class="detail-item"><small>ESTADO DE CUOTA</small><strong class="fee-text ${feeTone}">${esc(m.feeStatusLabel || "—")}</strong></div>
      <div class="detail-item"><small>ESTADO DEL SOCIO</small><strong>${m.status === "ACTIVE" ? "Activo (puede ingresar)" : "Inactivo (sin acceso)"}</strong></div>
      <div class="detail-item"><small>ÚLTIMO PAGO</small><strong>${m.lastPaymentDate ? fmtDate(m.lastPaymentDate) : "Sin pagos"}</strong></div>
      <div class="detail-item"><small>PRÓXIMO VENCIMIENTO</small><strong>${fmtDate(m.nextDueDate)}</strong></div>
      <div class="detail-item"><small>PERÍODO PAGO HASTA</small><strong>${m.periodEnd ? fmtDate(m.periodEnd) : "—"}</strong></div>
      <div class="detail-item"><small>CUOTAS IMPAGAS</small><strong>${m.unpaidCount ? `${m.unpaidCount} · ${money(m.debtAmount)}` : "Ninguna"}</strong></div>
      <div class="detail-item"><small>ALTA</small><strong>${fmtDate(m.joinedAt)}</strong></div>
      <div class="detail-item"><small>RUTINA</small><strong>${esc(m.routineName || "Sin rutina")}</strong></div>
    </div>
    ${m.deactivatedManually ? '<p class="subtext" style="margin-top:12px">Cuenta dada de baja manualmente. La administración debe rehabilitarla para que recupere el acceso.</p>' : ""}
    <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">${waButton(m)}${state.user.role === "ADMIN" && plan ? `<button type="button" class="btn small" data-action="new-payment" data-id="${m.id}">Cobrar cuota</button>` : ""}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn small" data-action="member-routine" data-id="${m.id}">Editar rutina</button>${state.user.role === "ADMIN" ? `<button type="button" class="btn small" data-action="edit-member" data-id="${m.id}">Editar</button>` : ""}<button type="button" class="btn small primary" data-close>Cerrar</button></div>
    </div>`,
  );
}

function planModal(id = null) {
  const existing = id ? state.plans.find((p) => p.id === id) : null;
  return showModal(
    existing ? "Editar plan" : "Nuevo plan",
    `<form id="plan-form" data-id="${existing?.id || ""}">
      <div class="form-grid">
        ${field("Nombre", "name", existing?.name || "", "Ej: Full Access")}
        ${field("Precio mensual", "price", existing?.price ?? "", "", "number")}
        ${field("Duración (días)", "durationDays", existing?.durationDays ?? 30, "", "number")}
        ${field("Descripción", "desc", existing?.desc || "", "Breve descripción")}
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

// Eliminar plan: si tiene socios, permite elegir a qué plan reasignarlos.
function planDeleteModal(id) {
  const p = state.plans.find((x) => x.id === id);
  if (!p) return toast("Plan no encontrado");
  const others = state.plans.filter((x) => x.id !== id);

  if (!p.memberCount) {
    confirmDialog({ title: "Eliminar plan", message: `¿Eliminar el plan ${p.name}?` }).then(async (ok) => {
      if (!ok) return;
      try {
        await api.del(`/api/plans/${id}`);
        toast("Plan eliminado");
        await refresh();
      } catch (err) {
        toast(err.message || "No se pudo eliminar el plan");
      }
    });
    return;
  }

  if (!others.length) return toast("No hay otro plan al cual reasignar los socios");

  return showModal(
    `Eliminar plan ${p.name}`,
    `<form id="plan-delete-form" data-id="${p.id}">
      <p style="color:var(--muted);margin:0 0 14px">Este plan tiene <b style="color:var(--text)">${p.memberCount} socio${p.memberCount > 1 ? "s" : ""}</b> asignados. Elegí el plan al que se van a mover:</p>
      <div class="field"><label>Reasignar a</label><select class="select" name="reassignTo">${others.map((o) => `<option value="${o.id}">${esc(o.name)} (${o.memberCount} socios)</option>`).join("")}</select></div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn danger">Eliminar y reasignar</button></div>
    </form>`,
  );
}

function paymentModal(id = null, memberId = null) {
  const existing = id ? state.payments.find((p) => p.id === id) : null;
  const members = state.members;
  if (!members.length) {
    toast("Primero creá un socio para registrar un cobro.");
    return;
  }
  const current =
    (existing ? members.find((m) => m.id === existing.userId) : null) ||
    members.find((m) => m.id === memberId) ||
    members.find((m) => m.planId) ||
    members[0];
  const cycles = Math.max(1, Number(existing?.cycles || 1));
  const selectedMonth = existing?.billingMonth || defaultBillingMonth(current);
  const monthOptions = billingMonthOptions(current, selectedMonth);

  return showModal(
    existing ? "Editar cobro" : "Registrar cobro",
    `<form id="payment-form" data-id="${existing?.id || ""}">
      <p class="subtext" style="margin:0 0 12px">La cuota mensual se paga del día 1 al 10. El período abonado se acredita automáticamente.</p>
      <div class="form-grid">
        <div class="field"><label>Socio</label><select class="select" name="userId" ${existing ? "disabled" : ""}>${members.map((m) => `<option value="${m.id}" ${current.id === m.id ? "selected" : ""}>${esc(m.name)} · DNI ${esc(m.dni)}</option>`).join("")}</select></div>
        <div class="field"><label>Período a abonar</label><select class="select" name="billingMonth">${monthOptions.map((o) => `<option value="${o.value}" ${o.value === selectedMonth ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div>
        ${select("Método", "method", existing?.method || "CASH", PAY_METHOD_OPTIONS)}
        ${select("Estado", "status", existing?.status || "PAID", PAY_STATUS_OPTIONS)}
        <div class="field"><label>Cantidad de cuotas</label><select class="select" name="cycles">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}" ${cycles === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        ${field("Importe", "amount", existing?.amount ?? "", "Se calcula solo", "number")}
        <div class="field full"><label>Nota (opcional)</label><input class="input" name="note" value="${esc(existing?.note || "")}" placeholder="Ej: dejó el dinero en recepción" /></div>
      </div>
      <div class="detail-grid" style="margin-top:14px">
        <div class="detail-item"><small>PLAN DEL SOCIO</small><strong id="payment-plan-label">—</strong></div>
        <div class="detail-item"><small>IMPORTE DE LA CUOTA</small><strong id="payment-plan-price">—</strong></div>
        <div class="detail-item"><small>PERÍODO ABONADO</small><strong id="payment-period">—</strong></div>
        <div class="detail-item"><small>IMPORTE TOTAL</small><strong id="payment-total-amount">—</strong></div>
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

function memberPaymentModal() {
  const m = state.user;
  const p = planOf(m);
  const monthOptions = billingMonthOptions(m);
  const selectedMonth = defaultBillingMonth(m);
  return showModal(
    "Pagar cuota",
    `<form id="member-payment-form">
      <p class="subtext" style="margin:0 0 12px">Elegí cómo querés abonar la cuota mensual (día 1 al 10). El pago se aplica al período elegido.</p>
      <div class="pay-mode-grid" role="tablist" aria-label="Forma de pago">
        <button type="button" class="pay-mode-card active" data-pay-mode="inform" role="tab" aria-selected="true">
          <b>Informar pago</b>
          <span>Efectivo, transferencia u otra billetera.</span>
          <small>Recepción lo confirma</small>
        </button>
        <button type="button" class="pay-mode-card" data-pay-mode="mp" role="tab" aria-selected="false">
          <b>Mercado Pago</b>
          <span>Pago online desde la app.</span>
          <small>Integración próximamente</small>
        </button>
      </div>
      <input type="hidden" name="payMode" value="inform" />
      <div class="detail-grid" style="margin-bottom:14px">
        <div class="detail-item"><small>PLAN</small><strong>${esc(m.planName || "—")}</strong></div>
        <div class="detail-item"><small>ESTADO DE CUOTA</small><strong>${esc(m.feeStatusLabel || "—")}</strong></div>
      </div>
      <div id="pay-mode-inform-fields">
        <div class="form-grid">
          <div class="field"><label>Período a abonar</label><select class="select" name="billingMonth">${monthOptions.map((o) => `<option value="${o.value}" ${o.value === selectedMonth ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div>
          <div class="field"><label>Medio de pago</label><select class="select" name="method">${[
            { value: "CASH", label: "Efectivo" },
            { value: "TRANSFER", label: "Transferencia" },
            { value: "OTHER_WALLET", label: "Otra billetera" },
          ]
            .map((o) => `<option value="${o.value}">${esc(o.label)}</option>`)
            .join("")}</select></div>
          <div class="field"><label>Cantidad de cuotas</label><select class="select" name="cycles">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}">${n}</option>`).join("")}</select></div>
          <div class="field"><label>Nota (opcional)</label><input class="input" name="note" maxlength="160" placeholder="Ej: pagué en efectivo en recepción" /></div>
        </div>
        <p class="subtext" style="margin-top:10px">Informar un pago en efectivo, transferencia u otra billetera no acredita la cuota al instante: queda pendiente hasta que recepción lo confirme.</p>
      </div>
      <div id="pay-mode-mp-fields" hidden>
        <div class="pay-upcoming">
          <b>Mercado Pago · próximamente</b>
          <p class="subtext">Estamos integrando la API de Mercado Pago para que puedas pagar online y acreditar la cuota al instante. Mientras tanto, informá tu pago en efectivo, transferencia u otra billetera.</p>
        </div>
      </div>
      <div class="detail-grid" style="margin-top:14px">
        <div class="detail-item"><small>IMPORTE DE LA CUOTA</small><strong id="member-payment-price">—</strong></div>
        <div class="detail-item"><small>PERÍODO A ABONAR</small><strong id="member-payment-period">—</strong></div>
        <div class="detail-item"><small>IMPORTE TOTAL</small><strong id="member-payment-total">—</strong></div>
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button type="submit" class="btn primary" id="member-payment-submit">Informar pago</button></div>
    </form>`,
  );
}

const DAY_OPTIONS = ["Día 1", "Día 2", "Día 3", "Día 4", "Día 5", "Día 6", "Día 7"];

// Siguiente número de día disponible a partir de las etiquetas ya usadas.
function nextDayNumber(existingLabels) {
  const used = new Set();
  (existingLabels || []).forEach((d) => {
    const m = String(d || "").match(/^Día\s+(\d+)$/);
    if (m) used.add(Number(m[1]));
  });
  let n = 1;
  while (used.has(n)) n++;
  return `Día ${n}`;
}

function routineModal(id = null) {
  const existing = id ? state.routines.find((r) => r.id === id) : null;
  const days = existing?.days?.length ? existing.days : [{ day: "Día 1", exercises: [] }];
  return showModal(
    existing ? "Editar rutina" : "Nueva rutina",
    `<form id="routine-form" data-id="${existing?.id || ""}">
      <div class="form-grid">
        ${field("Nombre", "name", existing?.name || "", "Ej: Fuerza e hipertrofia")}
        ${field("Descripción", "desc", existing?.desc || "", "Objetivo del plan")}
      </div>
      <div class="field full" style="margin-top:14px">
        <label>Días de entrenamiento</label>
        <div id="routine-days">${days.map((d) => routineDayBlock(d.day, d.exercises || [])).join("")}</div>
        <button type="button" class="btn small" id="add-day" style="margin-top:12px">+ Agregar día</button>
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

function routineDayBlock(dayName, exs) {
  const opts = DAY_OPTIONS.includes(dayName)
    ? DAY_OPTIONS
    : [dayName, ...DAY_OPTIONS];
  return `<div class="routine-day-block" data-day>
    <div class="routine-day-head">
      <select class="select" name="dayLabel">${opts.map((o) => `<option value="${esc(o)}" ${o === dayName ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>
      <button type="button" class="link-btn" data-remove-day>Quitar día</button>
    </div>
    <div class="exercise-form-labels"><span>Nombre</span><span>Series</span><span>Reps</span><span>Descanso (s)</span><span></span></div>
    <div class="day-exercises">${routineExRows(exs)}</div>
    <button type="button" class="btn small" data-add-ex style="margin-top:8px">+ Agregar ejercicio</button>
  </div>`;
}

function routineExRows(exs) {
  const rows = exs.length ? exs : [null];
  return rows.map((ex) => `<div class="exercise-form-row"><input name="exName" value="${esc(ex?.name || "")}" placeholder="Press banca"><input name="exSets" value="${esc(ex?.sets || "3")}"><input name="exReps" value="${esc(ex?.reps || "10")}"><input name="exRest" type="number" value="${ex?.restSeconds ?? 60}"><button type="button" class="link-btn" data-remove-ex>✕</button></div>`).join("");
}

// Bindea el editor de días (sirve para rutinas del catálogo y para la rutina de un socio).
// Usa onclick para poder re-bindear sin duplicar listeners luego de cargar una plantilla.
function bindRoutineDays(modal) {
  const root = modal.querySelector("#routine-days");
  if (!root) return;
  const bindDay = (dayEl) => {
    const addEx = dayEl.querySelector("[data-add-ex]");
    if (addEx) addEx.onclick = () => {
      dayEl.querySelector(".day-exercises").insertAdjacentHTML("beforeend", routineExRows([null]));
      bindDay(dayEl);
    };
    const removeDay = dayEl.querySelector("[data-remove-day]");
    if (removeDay) removeDay.onclick = () => {
      const blocks = modal.querySelectorAll("#routine-days [data-day]");
      if (blocks.length > 1) dayEl.remove();
      else dayEl.querySelector(".day-exercises").innerHTML = routineExRows([null]);
    };
    dayEl.querySelectorAll(".day-exercises .exercise-form-row").forEach((row) => {
      const rm = row.querySelector("[data-remove-ex]");
      if (rm) rm.onclick = () => {
        const rows = dayEl.querySelectorAll(".day-exercises .exercise-form-row");
        if (rows.length > 1) row.remove();
        else row.querySelector('[name="exName"]').value = "";
      };
    });
  };
  root.querySelectorAll("[data-day]").forEach(bindDay);
  const addDay = modal.querySelector("#add-day");
  if (addDay) addDay.onclick = () => {
    const used = [...root.querySelectorAll("[data-day] [name='dayLabel']")].map((s) => s.value);
    const holder = document.createElement("div");
    holder.innerHTML = routineDayBlock(nextDayNumber(used), []);
    const node = holder.firstElementChild;
    root.appendChild(node);
    bindDay(node);
  };
}

// Modal para asignar una rutina del catálogo y/o personalizar los días de un socio.
async function memberRoutineModal(memberId) {
  const member = state.members.find((m) => m.id === memberId);
  if (!member) return toast("Socio no encontrado");
  let data;
  try {
    data = await api.get(`/api/users/${memberId}/routine`);
  } catch (err) {
    return toast(err.message || "No se pudo cargar la rutina del socio");
  }
  closeModal();
  const assignedId = data.routineId || data.routine?.id || null;
  const customDays = data.customDays || [];
  const templateDays = data.routine?.days || [];
  const days = customDays.length ? customDays : templateDays.length ? templateDays : [{ day: "Día 1", exercises: [] }];
  const routineOptions = state.routines
    .map((r) => `<option value="${r.id}" ${r.id === assignedId ? "selected" : ""}>${esc(r.name)}</option>`)
    .join("");
  return showModal(
    `Rutina de ${member.name}`,
    `<form id="member-routine-form" data-id="${member.id}">
      <p class="subtext" style="margin:0 0 12px">Asigná una rutina del catálogo y/o personalizá los días solo para ${esc(member.name)}. Al editar se muestra lo que ya tiene cargado.</p>
      <div class="form-grid">
        <div class="field"><label>Rutina asignada</label><select class="select" name="routineId" id="member-routine-select"><option value="">Sin rutina</option>${routineOptions}</select></div>
        <div class="field"><label>Plantilla</label><button type="button" class="btn" id="member-routine-load-template" style="width:100%">Cargar días de la rutina</button></div>
      </div>
      <div class="field full" style="margin-top:14px">
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><input type="checkbox" name="customize" id="member-routine-customize" ${customDays.length ? "checked" : ""} /> Personalizar días solo para este socio</label>
        <div id="routine-days">${days.map((d) => routineDayBlock(d.day, d.exercises || [])).join("")}</div>
        <button type="button" class="btn small" id="add-day" style="margin-top:12px">+ Agregar día</button>
      </div>
      <p class="subtext" style="margin-top:10px">Si desmarcás “Personalizar”, el socio sigue los días de la plantilla seleccionada. Si la marcás, se guardan estos días solo para este socio.</p>
      <div class="modal-actions">
        <button type="button" class="btn" data-close>Cancelar</button>
        <button type="button" class="btn" id="member-routine-edit-template" ${assignedId ? "" : "disabled"}>Editar plantilla</button>
        <button class="btn primary" type="submit">Guardar rutina</button>
      </div>
    </form>`,
  );
}

function evaluationModal(id = null) {
  const existing = id ? state.evaluations.find((e) => e.id === id) : null;
  const members = state.members;
  return showModal(
    existing ? "Editar evaluación" : "Nueva evaluación",
    `<form id="evaluation-form" data-id="${existing?.id || ""}">
      <div class="form-grid">
        <div class="field"><label>Socio</label><select class="select" name="userId">${members.map((m) => `<option value="${m.id}" ${existing?.userId === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></div>
        ${field("Fecha", "date", existing?.date ? toISO(existing.date) : todayISO(), "", "date")}
        ${decimalField("Peso (kg)", "weight", existing?.weight ?? "", "Ej: 75,5")}
        ${decimalField("Grasa corporal (%)", "bodyFat", existing?.bodyFat ?? "", "Ej: 18,2")}
        ${decimalField("Altura (cm)", "height", existing?.height ?? "", "Ej: 178")}
        ${decimalField("Cintura (cm)", "waist", existing?.waist ?? "", "Ej: 82,5")}
        <div class="field full"><label>Notas</label><textarea class="input" name="notes">${esc(existing?.notes || "")}</textarea></div>
      </div>
      <p class="subtext" style="margin:10px 0 0">Podés escribir los valores con coma o punto (ej: 75,5).</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

function announcementModal() {
  return showModal(
    "Nuevo comunicado",
    `<form id="announcement-form">
      <div class="form-grid">
        ${field("Título", "title", "", "Horarios especiales")}
        <div class="field"><label>Destinatarios</label><select class="select" name="audience" id="audience-select"><option value="all">Todos los socios</option><option value="expired">Socios con cuota vencida</option>${state.plans.map((p) => `<option value="plan:${p.name}">Socios del plan ${p.name}</option>`).join("")}<option value="member">Socio específico</option></select></div>
        <div class="field" id="audience-member-field" style="display:none"><label>Socio</label><select class="select" name="memberId">${state.members.map((m) => `<option value="${m.id}">${esc(m.name)} · DNI ${esc(m.dni)}</option>`).join("")}</select></div>
        <div class="field full"><label>Mensaje</label><textarea class="input" name="text" placeholder="Escribí el aviso..."></textarea></div>
      </div>
      <div class="form-grid" style="margin-top:12px">
        <div class="field"><label>Visible desde (opcional)</label><input class="input" type="datetime-local" name="startsAt" /></div>
        <div class="field"><label>Visible hasta (opcional)</label><input class="input" type="datetime-local" name="endsAt" /></div>
      </div>
      <p class="subtext" style="margin-top:10px">Si dejás las fechas vacías, el comunicado se muestra siempre. Con “desde” no se publica hasta esa fecha y con “hasta” deja de mostrarse.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Publicar</button></div>
    </form>`,
  );
}

function changePinModal() {
  const modal = showModal(
    "Cambiar PIN",
    `<form id="change-pin-form2">
      <div class="form-grid">
        ${field("PIN actual", "currentPin", "", "Solo números", "password")}
        ${field("Nuevo PIN", "newPin", "", "Entre 6 y 12 dígitos", "password")}
        ${field("Repetir nuevo PIN", "confirm", "", "Repetí el PIN", "password")}
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
  ["currentPin", "newPin", "confirm"].forEach((name) =>
    onlyDigitsInput(modal.querySelector(`#change-pin-form2 input[name="${name}"]`), 12),
  );
  return modal;
}

function showPinModal(name, pin, phone = null) {
  const num = whatsappNumber(phone);
  const msg = `Hola ${name}, te creamos tu cuenta en GYMCONTROL. Tu PIN de acceso es ${pin}. Recordá cambiarlo en tu primer ingreso.`;
  const modal = showModal(
    "PIN inicial generado",
    `<div class="confirmation-modal">
      <p style="color:var(--muted);margin:0 0 6px">El PIN inicial de <b style="color:var(--text)">${esc(name)}</b> es:</p>
      <div class="pin-value">${esc(pin)}</div>
      <p class="subtext">Se muestra una sola vez. El usuario deberá cambiarlo en su primer ingreso.</p>
      <div class="pin-send">
        <button type="button" class="btn" id="copy-pin-btn">Copiar PIN</button>
        ${num
          ? `<a class="btn primary" href="https://wa.me/${esc(num)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener noreferrer">Enviar PIN por WhatsApp</a>`
          : `<span class="subtext pin-no-phone">El usuario no tiene teléfono registrado: no se puede enviar por WhatsApp.</span>`}
      </div>
      <div class="modal-actions"><button class="btn primary" data-close>Entendido</button></div>
    </div>`,
  );
  const copyBtn = modal.querySelector("#copy-pin-btn");
  if (copyBtn) {
    copyBtn.onclick = async () => {
      try {
        await copyPinToClipboard(pin);
        copyBtn.textContent = "PIN copiado ✓";
        toast("PIN copiado al portapapeles");
        setTimeout(() => {
          if (copyBtn.isConnected) copyBtn.textContent = "Copiar PIN";
        }, 1800);
      } catch {
        toast("No se pudo copiar el PIN. Copialo manualmente.");
      }
    };
  }
  return modal;
}

// Copia solo el PIN (sin el mensaje de WhatsApp) al portapapeles.
async function copyPinToClipboard(text) {
  const value = String(text ?? "");
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      /* sigue con el método alternativo */
    }
  }
  const ta = document.createElement("textarea");
  ta.value = value;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    ta.remove();
  }
  if (!ok) throw new Error("copy failed");
}

/* ====================== Acciones ============================= */
async function handleAction(action, id, data = null) {
  try {
    switch (action) {
      case "logout":
        await api.post("/api/auth/logout");
        state.user = null;
        renderLogin();
        return;

      case "refresh": {
        const btn = document.getElementById("refresh-btn");
        if (btn) btn.classList.add("spinning");
        try {
          await refresh();
          toast("Datos actualizados");
        } finally {
          btn?.classList.remove("spinning");
        }
        return;
      }

      case "change-pin":
        changePinModal();
        return;

      case "reset-pin": {
        const u = [...state.members, ...state.teachers].find((x) => x.id === id);
        const ok = await confirmDialog({
          title: "Generar nuevo PIN",
          message: `Se va a generar un nuevo PIN para ${u?.name || "el usuario"}. El PIN actual dejará de funcionar y deberá cambiarse en el próximo ingreso.`,
          confirmText: "Generar PIN",
          danger: true,
        });
        if (!ok) return;
        const res = await api.post(`/api/users/${id}/reset-pin`);
        showPinModal(u?.name || "Usuario", res.pin, u?.phone || null);
        return;
      }

      case "whatsapp-missing":
        toast(`${data || "El socio"} no tiene teléfono registrado. Cargalo desde “Editar” para poder abrir WhatsApp.`);
        return;
      case "reception-fullscreen": {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
        } catch {
          toast("El navegador no permitió activar la pantalla completa");
        }
        return;
      }
      case "view-member":
        memberDetailModal(Number(id));
        return;
      case "member-routine":
        await memberRoutineModal(Number(id));
        return;
      case "edit-member":
        closeModal();
        memberModal("member", id);
        return;
      case "edit-teacher":
        closeModal();
        memberModal("teacher", id);
        return;
      case "delete-member": {
        const m = [...state.members, ...state.teachers].find((x) => x.id === id);
        const ok = await confirmDialog({ title: "Dar de baja", message: `¿Dar de baja a ${m?.name}?` });
        if (!ok) return;
        await api.del(`/api/users/${id}`);
        toast("Dado de baja", { undo: async () => { await api.post(`/api/users/${id}/reactivate`); refresh(); } });
        await refresh();
        return;
      }
      case "reactivate-member":
        await api.post(`/api/users/${id}/reactivate`);
        toast("Socio reactivado");
        await refresh();
        return;

      case "edit-plan":
        planModal(id);
        return;
      case "delete-plan":
        planDeleteModal(id);
        return;

      case "confirm-payment":
        await api.post(`/api/payments/${id}/confirm`);
        closeModal();
        toast("Pago confirmado: período acreditado y estado actualizado");
        await refresh();
        return;
      case "reject-payment": {
        const ok = await confirmDialog({ title: "Rechazar pago", message: "¿Rechazar este pago pendiente? Quedará en el historial y no se acreditará." });
        if (!ok) return;
        await api.post(`/api/payments/${id}/reject`);
        toast("Pago rechazado");
        await refresh();
        return;
      }
      case "edit-payment":
        closeModal();
        paymentModal(id);
        return;
      case "new-payment":
        closeModal();
        paymentModal(null, id);
        return;

      case "edit-routine":
        routineModal(id);
        return;
      case "delete-routine": {
        const ok = await confirmDialog({ title: "Eliminar rutina", message: "¿Eliminar esta rutina?" });
        if (!ok) return;
        await api.del(`/api/routines/${id}`);
        toast("Rutina eliminada");
        await refresh();
        return;
      }

      case "edit-evaluation":
        closeModal();
        evaluationModal(Number(id));
        return;
      case "evaluation-history":
        evaluationHistoryModal(Number(id));
        return;
      case "evaluation-compare":
        evaluationCompareModal(Number(id));
        return;
      case "delete-evaluation": {
        const ok = await confirmDialog({ title: "Eliminar evaluación", message: "¿Eliminar esta evaluación?" });
        if (!ok) return;
        await api.del(`/api/evaluations/${id}`);
        closeModal();
        toast("Evaluación eliminada");
        await refresh();
        return;
      }
      case "delete-announcement": {
        const ok = await confirmDialog({ title: "Eliminar comunicado", message: "¿Eliminar este comunicado?" });
        if (!ok) return;
        await api.del(`/api/announcements/${id}`);
        toast("Comunicado eliminado");
        await refresh();
        return;
      }
      case "download-report": {
        const monthInput = document.querySelector(".report-month");
        const month = monthInput?.value || todayISO().slice(0, 7);
        const btn = document.querySelector('[data-action="download-report"]');
        if (btn) {
          btn.disabled = true;
          btn.textContent = "Generando…";
        }
        try {
          await downloadMonthlyReport(month);
          toast(`Resumen de ${monthLabel(month)} descargado`);
        } finally {
          if (btn && btn.isConnected) {
            btn.disabled = false;
            btn.textContent = "Descargar Excel";
          }
        }
        return;
      }
      case "history-clear":
        document.getElementById("history-dni").value = "";
        document.getElementById("history-from").value = "";
        document.getElementById("history-to").value = "";
        renderHistory();
        return;
    }
  } catch (err) {
    toast(err.message || "Ocurrió un error");
  }
}

/* ======================= Bindings ============================ */
function bindPage() {
  // Filtros y búsquedas
  const memberSearch = document.getElementById("member-search");
  if (memberSearch) {
    const apply = () => {
      const q = memberSearch.value.toLowerCase();
      const f = document.getElementById("member-filter")?.value || "";
      const list = state.members.filter((m) => {
        const okQ =
          !q ||
          String(m.name || "").toLowerCase().includes(q) ||
          String(m.dni || "").includes(q) ||
          (canSeeMemberPhones() && String(m.phone || "").includes(q));
        const okF = !f || m.membershipStatus === f;
        return okQ && okF;
      });
      document.getElementById("members-body").innerHTML = memberRows(list);
    };
    memberSearch.addEventListener("input", apply);
    document.getElementById("member-filter")?.addEventListener("change", apply);
  }

  const paymentSearch = document.getElementById("payment-search");
  if (paymentSearch) {
    const apply = () => {
      const q = paymentSearch.value.toLowerCase().trim();
      const s = document.getElementById("payment-status")?.value || "";
      const list = state.members.filter((m) => {
        const okQ =
          !q ||
          m.name.toLowerCase().includes(q) ||
          (m.dni || "").includes(q) ||
          (m.phone || "").includes(q);
        const okS = !s || m.membershipStatus === s;
        return okQ && okS;
      });
      document.getElementById("payments-body").innerHTML = paymentMemberRows(list);
    };
    paymentSearch.addEventListener("input", apply);
    document.getElementById("payment-status")?.addEventListener("change", apply);
  }

  // Filtro del gráfico de evolución mensual de cobros (rango o año completo).
  const chartFilterBtns = document.querySelectorAll("[data-chart-filter]");
  if (chartFilterBtns.length) {
    chartFilterBtns.forEach((btn) =>
      btn.addEventListener("click", () => {
        state.chartFilter = btn.dataset.chartFilter;
        render();
      }),
    );
    document.querySelector(".line-year")?.addEventListener("change", (e) => {
      if (e.target.value) {
        state.chartFilter = e.target.value;
        render();
      }
    });
  }

  // Pantalla de recepción: foco permanente, ENTER para consultar y resultado continuo.
  if (document.getElementById("reception")) initReception();

  // Filtro de historial de cobros por texto y fechas (se mantiene entre renders).
  const histDni = document.getElementById("history-dni");
  if (histDni) {
    histDni.addEventListener("input", renderHistory);
    document.getElementById("history-from")?.addEventListener("input", renderHistory);
    document.getElementById("history-to")?.addEventListener("input", renderHistory);
  }

  const attSearch = document.getElementById("attendance-search");
  if (attSearch) {
    const apply = () => {
      const q = attSearch.value.toLowerCase();
      const d = document.getElementById("attendance-date")?.value || "";
      const list = state.attendance.filter((a) => {
        const okQ = !q || a.memberName.toLowerCase().includes(q) || (a.memberDni || "").includes(q);
        const okD = !d || a.date === d;
        return okQ && okD;
      });
      document.getElementById("attendance-body").innerHTML = attendanceRows(list);
    };
    attSearch.addEventListener("input", apply);
    document.getElementById("attendance-date")?.addEventListener("input", apply);
  }

  // Formularios
  bindForm("member-form", async (f, d) => {
    const kind = f.dataset.kind;
    const id = f.dataset.id;
    const payload = {
      name: d.name.trim(),
      dni: d.dni.trim(),
      phone: d.phone,
      role: kind === "teacher" ? "TEACHER" : "MEMBER",
      specialty: kind === "teacher" ? d.specialty : undefined,
    };
    if (kind === "member") {
      payload.planId = state.plans.find((p) => p.name === d.planId)?.id ?? null;
      payload.routineId = state.routines.find((r) => r.name === d.routineId)?.id ?? null;
    }
    if (id) {
      const updated = await api.patch(`/api/users/${id}`, payload);
      // Actualización optimista para que el cambio se vea al instante.
      if (kind === "member") {
        state.members = state.members.map((m) => (m.id === updated.id ? updated : m));
      } else {
        state.teachers = state.teachers.map((t) => (t.id === updated.id ? updated : t));
      }
      toast("Cambios guardados");
      closeModal();
    } else {
      const res = await api.post("/api/users", payload);
      closeModal();
      // Actualización optimista: el socio/profesor aparece en la lista de inmediato.
      if (kind === "member") {
        state.members = [res.user, ...state.members.filter((m) => m.id !== res.user.id)];
      } else {
        state.teachers = [res.user, ...state.teachers.filter((t) => t.id !== res.user.id)];
      }
      toast("Socio creado con su primera cuota paga");
      showPinModal(res.user.name, res.pin, res.user.phone || null);
    }
    // Vuelve a la lista correspondiente, la renderiza con los datos ya actualizados
    // y refresca desde el servidor sin bloquear la interfaz.
    state.page = kind === "teacher" ? "teachers" : "members";
    render();
    refresh().catch(() => {});
  });

  bindForm("change-pin-form2", async (f, d) => {
    if (!/^\d{6,12}$/.test(d.newPin)) {
      throw new Error("El nuevo PIN debe tener entre 6 y 12 dígitos numéricos");
    }
    if (d.newPin !== d.confirm) {
      throw new Error("Los PIN no coinciden");
    }
    if (d.newPin === d.currentPin) {
      throw new Error("El nuevo PIN debe ser distinto del actual");
    }
    await api.post("/api/auth/change-pin", { currentPin: d.currentPin, newPin: d.newPin });
    state.user = await api.get("/api/auth/me");
    toast("PIN actualizado");
    closeModal();
    await refresh();
  });

  bindForm("plan-form", async (f, d) => {
    const id = f.dataset.id;
    const payload = { name: d.name, price: Number(d.price), durationDays: Number(d.durationDays) || 30, desc: d.desc };
    if (id) await api.patch(`/api/plans/${id}`, payload);
    else await api.post("/api/plans", payload);
    toast("Plan guardado");
    closeModal();
    await refresh();
  });

  bindForm("plan-delete-form", async (f, d) => {
    const id = f.dataset.id;
    await api.del(`/api/plans/${id}?reassignTo=${d.reassignTo}`);
    toast("Plan eliminado y socios reasignados");
    closeModal();
    await refresh();
  });

  bindForm("payment-form", async (f, d) => {
    const id = f.dataset.id;
    const cycles = Math.max(1, Number(d.cycles) || 1);
    if (id) {
      await api.patch(`/api/payments/${id}`, {
        amount: d.amount !== "" ? Number(d.amount) : undefined,
        method: d.method,
        status: d.status,
        cycles,
        billingMonth: d.billingMonth || undefined,
        note: d.note,
      });
      toast("Cobro actualizado: vencimiento y estado recalculados");
    } else {
      await api.post("/api/payments", {
        userId: Number(d.userId),
        method: d.method,
        status: d.status,
        cycles,
        billingMonth: d.billingMonth || undefined,
        amount: d.amount !== "" ? Number(d.amount) : undefined,
        note: d.note,
      });
      toast(
        d.status === "PAID"
          ? "Cobro registrado: período acreditado y estado actualizado"
          : "Cobro registrado como pendiente de confirmación",
      );
    }
    closeModal();
    await refresh();
  });

  bindForm("member-payment-form", async (f, d) => {
    if (d.payMode === "mp") {
      toast("Mercado Pago estará disponible cuando integremos la API");
      const b = f.querySelector("#member-payment-submit");
      if (b) {
        b.disabled = true;
        b.textContent = "Mercado Pago próximamente";
      }
      return;
    }
    const cycles = Math.max(1, Number(d.cycles) || 1);
    await api.post("/api/payments/mine", {
      method: d.method,
      cycles,
      billingMonth: d.billingMonth || undefined,
      note: d.note?.trim() || undefined,
    });
    toast("Pago informado: queda pendiente de confirmación en recepción");
    closeModal();
    await refresh();
  });

  bindForm("routine-form", async (f, d) => {
    const id = f.dataset.id;
    const days = collectRoutineDays(f);
    const payload = { name: d.name.trim(), desc: d.desc, days };
    if (id) {
      const updated = await api.patch(`/api/routines/${id}`, payload);
      // Actualización optimista para que el cambio se vea al instante.
      state.routines = state.routines.map((r) => (r.id === updated.id ? updated : r));
      toast("Rutina guardada");
    } else {
      const created = await api.post("/api/routines", payload);
      state.routines = [created, ...state.routines.filter((r) => r.id !== created.id)];
      toast("Rutina creada");
    }
    closeModal();
    state.page = "routines";
    render();
    refresh().catch(() => {});
  });

  bindForm("member-routine-form", async (f, d) => {
    const memberId = Number(f.dataset.id);
    const routineId = d.routineId ? Number(d.routineId) : null;
    const customize = Boolean(f.querySelector("#member-routine-customize")?.checked);
    const days = customize ? collectRoutineDays(f) : [];
    const updated = await api.put(`/api/users/${memberId}/routine`, { routineId, days });
    // Actualización optimista: el socio refleja la rutina al instante.
    state.members = state.members.map((m) => (m.id === updated.id ? { ...m, ...updated } : m));
    toast("Rutina del socio guardada");
    closeModal();
    render();
    refresh().catch(() => {});
  });

  bindForm("evaluation-form", async (f, d) => {
    const id = f.dataset.id;
    const payload = {
      userId: Number(d.userId),
      date: toISO(d.date),
      weight: parseDecimal(d.weight),
      bodyFat: parseDecimal(d.bodyFat),
      height: parseDecimal(d.height),
      waist: parseDecimal(d.waist),
      notes: d.notes,
    };
    if (id) await api.patch(`/api/evaluations/${id}`, payload);
    else await api.post("/api/evaluations", payload);
    toast("Evaluación guardada");
    closeModal();
    await refresh();
  });

  bindForm("announcement-form", async (f, d) => {
    const audience = d.audience === "member" ? `member:${d.memberId}` : d.audience;
    await api.post("/api/announcements", {
      title: d.title,
      text: d.text,
      audience,
      startsAt: d.startsAt || null,
      endsAt: d.endsAt || null,
    });
    toast("Comunicado publicado");
    closeModal();
    await refresh();
  });
}

// Registro de handlers por id de formulario. El submit se captura de forma
// GLOBAL (delegación), para que funcione también en formularios dentro de
// modales (que se insertan en el DOM después del render inicial).
const formHandlers = {};

function bindForm(id, handler) {
  formHandlers[id] = handler;
}

// Lee los días del editor de rutinas y valida que no haya etiquetas repetidas.
function collectRoutineDays(form) {
  const days = [...form.querySelectorAll("#routine-days [data-day]")]
    .map((dayEl) => {
      const dayName = dayEl.querySelector('[name="dayLabel"]').value;
      const exercises = [...dayEl.querySelectorAll(".exercise-form-row")]
        .map((r) => ({
          name: r.querySelector('[name="exName"]').value.trim(),
          sets: r.querySelector('[name="exSets"]').value.trim() || "3",
          reps: r.querySelector('[name="exReps"]').value.trim() || "10",
          restSeconds: Number(r.querySelector('[name="exRest"]').value) || 60,
        }))
        .filter((e) => e.name);
      return { day: dayName, exercises };
    })
    .filter((d) => d.exercises.length);
  const dayNames = days.map((x) => x.day);
  if (new Set(dayNames).size !== dayNames.length) {
    throw new Error("Hay días repetidos. Elegí un número distinto para cada día.");
  }
  return days;
}

document.addEventListener("submit", async (e) => {
  const form = e.target;
  const handler = formHandlers[form.id];
  if (!handler) return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form).entries());
  const btn = form.querySelector('button[type="submit"], button.primary');
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Guardando…";
  }
  try {
    await handler(form, d);
  } catch (err) {
    toast(err.message || "Ocurrió un error");
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Guardar";
    }
  }
});

function renderHistory() {
  const body = document.getElementById("history-body");
  if (!body) return;
  const dni = document.getElementById("history-dni")?.value.toLowerCase() || "";
  const from = document.getElementById("history-from")?.value || "";
  const to = document.getElementById("history-to")?.value || "";
  const list = state.payments.filter((p) => {
    const okDni = !dni || (p.memberDni || "").includes(dni);
    const okFrom = !from || p.date >= from;
    const okTo = !to || p.date <= to;
    return okDni && okFrom && okTo;
  });
  body.innerHTML = paymentHistoryRows(list);
}

/* ==================== Delegación global ====================== */
document.addEventListener("click", (e) => {
  if (e.target.closest("#mobile-menu")) {
    toggleSidebar();
    return;
  }
  if (e.target.closest("#sidebar-close, #sidebar-backdrop")) {
    closeSidebar();
    return;
  }
  const pageEl = e.target.closest("[data-page]");
  if (pageEl) {
    closeSidebar();
    // La recepción (control de acceso por DNI) se abre en una pestaña aparte
    // para admin/profesor; el socio ve "Mi acceso" dentro de la app.
    if (pageEl.dataset.page === "access" && state.user?.role !== "MEMBER") {
      window.open("/reception", "_blank", "noopener");
      return;
    }
    state.page = pageEl.dataset.page;
    render();
    return;
  }
  const modalEl = e.target.closest("[data-modal]");
  if (modalEl) {
    const m = modalEl.dataset.modal;
    if (m === "member") memberModal("member");
    else if (m === "teacher") memberModal("teacher");
    else if (m === "plan") planModal();
    else if (m === "payment") paymentModal();
    else if (m === "member-payment") memberPaymentModal();
    else if (m === "routine") routineModal();
    else if (m === "evaluation") evaluationModal();
    else if (m === "announcement") announcementModal();
    return;
  }
  const actionEl = e.target.closest("[data-action]");
  if (actionEl) {
    handleAction(
      actionEl.dataset.action,
      Number(actionEl.dataset.id) || actionEl.dataset.id,
      actionEl.dataset.name || null,
    );
    return;
  }
});

// Escape cierra el menú lateral móvil si está abierto.
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSidebar();
});

/* ========================== Init ============================= */
// Sincroniza la recepción (otra pestaña) con este panel: cuando se registra
// una asistencia, el contador de "ingresos hoy" se actualiza automáticamente.
window.addEventListener("storage", (e) => {
  if (e.key === "gymcontrol:attendance:changed") refreshAttendanceOnly();
});

async function init() {
  // La recepción se abre en una pestaña aparte (/reception) en modo kiosco:
  // sin menú lateral ni barra superior, solo el control de acceso.
  const standaloneReception = location.pathname.replace(/\/+$/, "").endsWith("/reception");
  if (standaloneReception) {
    try {
      state.user = await api.get("/api/auth/me");
    } catch (err) {
      renderLogin(err.status === 401 ? undefined : err.message);
      return;
    }
    if (state.user.role === "MEMBER") {
      document.body.classList.remove("reception-mode");
      document.getElementById("app").innerHTML =
        '<div class="login-shell"><div class="login-card"><h1>Acceso restringido</h1><p class="login-sub">Esta pantalla es solo para administradores y profesores.</p></div></div>';
      return;
    }
    document.body.classList.add("reception-mode", "reception-standalone");
    await loadAll();
    document.getElementById("app").innerHTML = staffAccess();
    bindPage();
    return;
  }

  try {
    state.user = await api.get("/api/auth/me");
    await loadAll();
    document.getElementById("app").innerHTML = shell();
    render();
  } catch (err) {
    if (err.status === 401) renderLogin();
    else renderLogin(err.message);
  }
}

init();
