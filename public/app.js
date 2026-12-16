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
  CASH: "Efectivo",
  OTHER_WALLET: "Otra billetera",
};
const ROLE_LABEL = { ADMIN: "Administrador", TEACHER: "Profesor", MEMBER: "Socio" };

const badge = (label, cls) => `<span class="badge ${cls}">${esc(label)}</span>`;

function statusBadge(user) {
  const map = {
    Activo: "active",
    "Por vencer": "warning",
    Vencido: "expired",
    Inactivo: "inactive",
  };
  return badge(user.membershipStatus || user.status, map[user.membershipStatus] || "info");
}

function payStatusBadge(status) {
  const map = {
    PAID: "paid",
    PENDING: "pending",
    PENDING_CONFIRMATION: "pending",
    OVERDUE: "expired",
    REJECTED: "rejected",
  };
  return badge(PAY_STATUS[status] || status, map[status] || "info");
}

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
    const update = () => {
      const userId = Number(payForm.userId.value);
      const cycles = Number(payForm.cycles.value);
      const member = state.members.find((m) => m.id === userId);
      const plan = planOf(member);
      const price = plan?.price || 0;
      const days = plan?.durationDays || 30;
      const set = (sel, v) => { const el = modal.querySelector(sel); if (el) el.textContent = v; };
      set("#payment-plan-label", plan?.name || "—");
      set("#payment-plan-days", `${days} días`);
      set("#payment-total-days", `${days * cycles} días`);
      set("#payment-total-amount", money(price * cycles));
      if (!payForm.dataset.id) {
        const amt = payForm.querySelector('[name="amount"]');
        if (amt && !amt.value) amt.placeholder = String(price * cycles);
      }
    };
    payForm.userId?.addEventListener("change", update);
    payForm.cycles?.addEventListener("change", update);
    update();
  }

  // Preview en vivo del modal de pago (socio)
  const myPayForm = modal.querySelector("#member-payment-form");
  if (myPayForm) {
    const update = () => {
      const cycles = Number(myPayForm.cycles.value);
      const plan = planOf(state.user);
      const price = plan?.price || 0;
      const days = plan?.durationDays || 30;
      const daysEl = modal.querySelector("#member-payment-days");
      const totalEl = modal.querySelector("#member-payment-total");
      if (daysEl) daysEl.textContent = `${days * cycles} días`;
      if (totalEl) totalEl.textContent = money(price * cycles);
    };
    myPayForm.cycles?.addEventListener("change", update);
    update();
  }

  // Agregar/quitar filas de ejercicio en rutina
  const addEx = modal.querySelector("#add-exercise");
  if (addEx) {
    addEx.addEventListener("click", () => {
      modal.querySelector("#routine-exercises").insertAdjacentHTML("beforeend", routineExRows([null]));
      bindRemoveEx(modal);
    });
    bindRemoveEx(modal);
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
        api.get("/api/evaluations"),
        api.get("/api/announcements"),
        api.get("/api/stats"),
      ]);
    Object.assign(state, { members, teachers, payments, attendance, evaluations, announcements, stats });
  } else if (role === "TEACHER") {
    const [members, attendance, evaluations, announcements, stats] = await Promise.all([
      api.get("/api/users"),
      api.get("/api/attendance"),
      api.get("/api/evaluations"),
      api.get("/api/announcements"),
      api.get("/api/stats"),
    ]);
    Object.assign(state, { members, teachers: [], payments: [], attendance, evaluations, announcements, stats });
  } else {
    const [payments, attendance, evaluations, announcements, myRoutine] = await Promise.all([
      api.get("/api/payments/mine"),
      api.get("/api/attendance"),
      api.get("/api/evaluations"),
      api.get("/api/announcements"),
      api.get(`/api/users/${state.user.id}/routine`),
    ]);
    Object.assign(state, { members: [], teachers: [], payments, attendance, evaluations, announcements, myRoutine });
  }
}

async function refresh() {
  await loadAll();
  render();
}

/* ====================== Navegación =========================== */
const NAV = {
  ADMIN: [
    ["dashboard", "⌂", "Dashboard"],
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
    ["dashboard", "⌂", "Dashboard"],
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
    ["access", "⌁", "Registrar asistencia"],
  ],
};

/* ========================= Login ============================= */
function renderLogin(error) {
  const app = document.getElementById("app");
  app.innerHTML = `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-logo"><img src="logo.png" alt="GYMCONTROL" /></div>
        <h1>GYMCONTROL</h1>
        <p class="login-sub">Ingresá con tu celular y tu PIN</p>
        <form id="login-form">
          <div class="field">
            <label>Celular</label>
            <input type="tel" name="phone" placeholder="Ej: 11 5320 4010" autocomplete="username" required />
          </div>
          <div class="field">
            <label>PIN</label>
            <input type="password" name="pin" inputmode="numeric" maxlength="20" placeholder="Tu PIN de acceso" autocomplete="current-password" required />
          </div>
          <button class="btn primary" type="submit">Ingresar</button>
          ${error ? `<div class="login-error">${esc(error)}</div>` : ""}
          <p class="login-hint">¿No tenés PIN? Pedíselo al administrador.</p>
        </form>
      </div>
    </div>`;
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    btn.textContent = "Ingresando…";
    try {
      state.user = await api.post("/api/auth/login", {
        phone: e.target.phone.value,
        pin: e.target.pin.value,
      });
      if (state.user.mustChangePin) {
        renderChangePin();
        return;
      }
      await loadAll();
      state.page = "dashboard";
      render();
    } catch (err) {
      renderLogin(err.message);
    }
  });
}

function renderChangePin(error) {
  const app = document.getElementById("app");
  app.innerHTML = `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-logo"><img src="logo.png" alt="GYMCONTROL" /></div>
        <h1>Cambiá tu PIN</h1>
        <p class="login-sub">Por seguridad, elegí un PIN nuevo.</p>
        <form id="change-pin-form">
          <div class="field">
            <label>PIN actual</label>
            <input type="password" name="currentPin" inputmode="numeric" maxlength="20" autocomplete="current-password" required />
          </div>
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
    if (f.newPin.value === f.currentPin.value) {
      renderChangePin("El nuevo PIN debe ser distinto del actual");
      return;
    }
    try {
      await api.post("/api/auth/change-pin", {
        currentPin: f.currentPin.value,
        newPin: f.newPin.value,
      });
      state.user = await api.get("/api/auth/me");
      await loadAll();
      state.page = "dashboard";
      render();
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
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="brand-mark"><img src="logo.png" alt="GC" /></div>
        <div><b>GYMCONTROL</b><small>SMART FITNESS OS</small></div>
      </div>
      <div class="nav-label">${role === "ADMIN" ? "Administración" : role === "TEACHER" ? "Área deportiva" : "Mi espacio"}</div>
      ${links.map((n) => `<button class="nav-btn ${state.page === n[0] ? "active" : ""}" data-page="${n[0]}"><span class="nav-icon">${n[1]}</span>${n[2]}</button>`).join("")}
      <div class="profile-switch">
        <small>${ROLE_LABEL[role]}</small>
        <div style="display:flex;align-items:center;gap:8px">
          <div class="avatar">${initials(state.user.name)}</div>
          <div><b style="font-size:12px">${esc(state.user.name)}</b><small>${esc(state.user.phone)}</small></div>
        </div>
        <button class="btn small" data-action="change-pin" style="width:100%;margin-top:10px">Cambiar PIN</button>
        <button class="btn small" data-action="logout" style="width:100%;margin-top:8px">Cerrar sesión</button>
      </div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div><button class="mobile-menu" id="mobile-menu">☰</button><span class="crumb">GYMCONTROL / <strong>${esc((links.find((x) => x[0] === state.page) || [])[2] || "Dashboard")}</strong></span></div>
        <div class="top-actions">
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

const render = () => {
  const content = document.getElementById("content");
  if (!content) return;
  content.innerHTML = PAGES[state.page] ? PAGES[state.page]() : "";
  updateNav();
  bindPage();
};

// Mantiene sincronizado el menú lateral y el breadcrumb con la página actual.
function updateNav() {
  document.querySelectorAll(".nav-btn[data-page]").forEach((b) => {
    b.classList.toggle("active", b.dataset.page === state.page);
  });
  const crumb = document.querySelector(".crumb strong");
  if (crumb) {
    const links = NAV[state.user.role] || [];
    crumb.textContent = (links.find((x) => x[0] === state.page) || [])[2] || "Dashboard";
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

function adminDashboard() {
  const s = state.stats || {};
  const todayCount = state.attendance.filter((a) => a.date === todayISO()).length;
  return (
    heading("Panel general", `Buen día, ${state.user.name.split(" ")[0]}. 👋`, "Resumen operativo del gimnasio") +
    `<div class="stats-grid">${stat("Socios activos", String(s.members?.Activo ?? 0), `${s.members?.total ?? 0} en total`, "♙", "positive")}${stat("Cobrado este mes", money(s.payments?.collectedThisMonth), `${s.payments?.collectedCount ?? 0} operaciones`, "↗", "positive")}${stat("Pendientes", money(s.payments?.pendingConfirmation), `${s.payments?.pendingCount ?? 0} pagos`, "◷", "warning")}${stat("Ingresos hoy", String(todayCount), "Registros de hoy", "✓", "positive")}</div>` +
    `<div class="grid-2"><div class="card"><div class="card-head"><h3>Estado de socios</h3><span>Distribución actual</span></div>${Object.entries(s.members || {}).filter(([k]) => k !== "total").map(([k, v]) => `<div style="margin:10px 0"><div style="display:flex;justify-content:space-between;font-size:12px"><span>${k}</span><b>${v}</b></div><div class="progress"><i style="width:${(v / Math.max(s.members?.total, 1)) * 100}%"></i></div></div>`).join("")}</div><div class="card"><div class="card-head"><h3>Socios vencidos</h3><button class="link-btn" data-page="payments">Ver cobros →</button></div><div class="alert-list">${state.members.filter((m) => m.membershipStatus === "Vencido").slice(0, 5).map((m) => `<div class="alert"><span class="alert-icon">!</span><div><strong>${esc(m.name)}</strong><span>Vence ${fmtDate(m.periodEnd)}</span></div></div>`).join("") || '<p class="subtext">Sin socios vencidos 🎉</p>'}</div></div></div>`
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
  const daysLeft = m.periodEnd ? Math.ceil((new Date(m.periodEnd) - new Date(todayISO())) / 86400000) : 0;
  return (
    heading("Mi espacio", `Hola, ${m.name.split(" ")[0]}. 👋`, "Tu resumen personal") +
    `<div class="stats-grid">${stat("Mi plan", m.planName || "—", money(p?.price || 0) + " / mes", "◉", "positive")}${stat("Vencimiento", fmtDate(m.periodEnd), m.membershipStatus, "◷", m.membershipStatus === "Vencido" ? "negative" : "positive")}${stat("Días restantes", String(Math.max(daysLeft, 0)), "de cobertura", "↗", "positive")}${stat("Mis ingresos", String(state.attendance.length), "histórico", "✓", "positive")}</div>` +
    `<div class="grid-2"><div class="card"><div class="card-head"><h3>Mis próximos pasos</h3></div><div class="alert-list">${m.membershipStatus === "Vencido" ? '<div class="alert"><span class="alert-icon">!</span><div><strong>Tenés la cuota vencida</strong><span>Pagá desde "Mis pagos" para renovar tu acceso.</span></div></div>' : '<div class="alert"><span class="alert-icon">✓</span><div><strong>Todo al día</strong><span>Tu membresía está activa.</span></div></div>'}<div class="alert"><span class="alert-icon">⌁</span><div><strong>Registrá tu ingreso</strong><span>Usá "Registrar asistencia" al llegar al gym.</span></div></div></div></div><div class="card"><div class="card-head"><h3>Comunicados</h3></div><div class="alert-list">${state.announcements.slice(0, 4).map((a) => `<div class="alert"><span class="alert-icon">✦</span><div><strong>${esc(a.title)}</strong><span>${esc(a.text)}</span></div></div>`).join("") || '<p class="subtext">Sin comunicados.</p>'}</div></div></div>`
  );
}
PAGES.dashboard = dashboard;

/* ---------- Socios (admin/teacher) ---------- */
function membersPage() {
  const isTeacher = state.user.role === "TEACHER";
  const members = state.members;
  return (
    heading("Socios", isTeacher ? "Socios y rutinas" : "Socios", `${members.length} socios registrados`, isTeacher ? "" : '<button class="btn primary" data-modal="member">+ Nuevo socio</button>') +
    `<div class="card table-card"><div class="table-toolbar"><input class="search" id="member-search" placeholder="⌕  Buscar por nombre, DNI o celular..."><select class="select" id="member-filter"><option value="">Todos los estados</option><option>Activo</option><option>Por vencer</option><option>Vencido</option><option>Inactivo</option></select></div><div class="table-scroll"><table><thead><tr><th>Socio</th><th>Plan</th><th>Vencimiento</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="members-body">${memberRows(members)}</tbody></table></div></div>`
  );
}

function memberRows(members) {
  if (!members.length) return `<tr><td colspan="5"><div class="empty">Sin socios. Creá el primero con “+ Nuevo socio”.</div></td></tr>`;
  return members
    .map(
      (m) => `<tr><td><div class="member"><div class="avatar">${initials(m.name)}</div><div><b>${esc(m.name)}</b><span class="subtext">DNI ${esc(m.dni)} · ${esc(m.phone)}</span></div></div></td><td>${esc(m.planName || "—")}</td><td>${fmtDate(m.periodEnd)}</td><td>${statusBadge(m)}</td><td><div class="row-actions"><button class="btn small" data-action="edit-member" data-id="${m.id}">Editar</button>${state.user.role === "ADMIN" ? `<button class="btn small" data-action="reset-pin" data-id="${m.id}">PIN</button>${m.status === "INACTIVE" ? `<button class="btn small" data-action="reactivate-member" data-id="${m.id}">Reactivar</button>` : `<button class="btn small danger" data-action="delete-member" data-id="${m.id}">Baja</button>`}` : ""}</div></td></tr>`,
    )
    .join("");
}
PAGES.members = membersPage;

/* ---------- Profesores (admin) ---------- */
function teachersPage() {
  return (
    heading("Equipo", "Profesores", `${state.teachers.length} profesores`, '<button class="btn primary" data-modal="teacher">+ Nuevo profesor</button>') +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Profesor</th><th>Especialidad</th><th>Celular</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${state.teachers.map((t) => `<tr><td><div class="member"><div class="avatar">${initials(t.name)}</div><div><b>${esc(t.name)}</b><span class="subtext">DNI ${esc(t.dni)}</span></div></div></td><td>${esc(t.specialty || "—")}</td><td>${esc(t.phone)}</td><td>${badge(t.status === "INACTIVE" ? "Inactivo" : "Activo", t.status === "INACTIVE" ? "inactive" : "active")}</td><td><div class="row-actions"><button class="btn small" data-action="edit-teacher" data-id="${t.id}">Editar</button><button class="btn small" data-action="reset-pin" data-id="${t.id}">PIN</button>${t.status === "INACTIVE" ? `<button class="btn small" data-action="reactivate-member" data-id="${t.id}">Reactivar</button>` : `<button class="btn small danger" data-action="delete-member" data-id="${t.id}">Baja</button>`}</div></td></tr>`).join("") || '<tr><td colspan="5"><div class="empty">Sin profesores.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES.teachers = teachersPage;

/* ---------- Cobros y vencimientos (admin) ---------- */
function paymentsPage() {
  const paid = state.payments.filter((p) => p.status === "PAID");
  const pending = state.payments.filter((p) => p.status === "PENDING_CONFIRMATION");
  const dueMembers = state.members.filter((m) => m.membershipStatus === "Vencido");
  const dueAmount = dueMembers.reduce((a, m) => a + Number(planOf(m)?.price || 0), 0);
  const memberStatuses = ["Activo", "Por vencer", "Vencido", "Inactivo"];
  return (
    heading("Finanzas", "Cobros y vencimientos", "Todos los socios, su próximo cobro y vencimiento", '<button class="btn primary" data-modal="payment">+ Registrar cobro</button>') +
    `<div class="stats-grid">${stat("Cobrado", money(paid.reduce((a, p) => a + p.amount, 0)), `${paid.length} operaciones`, "↗", "positive")}${stat("Pendientes", money(pending.reduce((a, p) => a + p.amount, 0)), `${pending.length} pagos`, "◷", "warning")}${stat("Vencidos", money(dueAmount), `${dueMembers.length} socios`, "!", "negative")}</div>` +
    `<div class="card table-card">
      <div class="table-toolbar">
        <div>
          <h3 style="margin:0 0 4px">Socios y próximos vencimientos</h3>
          <p class="subtext" style="margin:0">El importe es el próximo cobro al vencer el plan (1 cuota).</p>
        </div>
        <div class="filters">
          <input class="search" id="payment-search" placeholder="⌕  Buscar por nombre, DNI o celular..." />
          <select class="select" id="payment-status"><option value="">Todos los estados</option>${memberStatuses.map((s) => `<option value="${s}">${s}</option>`).join("")}</select>
        </div>
      </div>
      <div class="table-scroll"><table><thead><tr><th>Socio</th><th>Plan</th><th>Próximo cobro</th><th>Vencimiento</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="payments-body">${paymentMemberRows(state.members)}</tbody></table></div>
    </div>` +
    `<div class="card table-card" style="margin-top:17px"><div class="table-toolbar"><h3 style="margin:0">Historial de cobros</h3><div class="filters"><input class="search" id="history-dni" placeholder="Filtrar por DNI"><input class="input" type="date" id="history-from"><input class="input" type="date" id="history-to"><button class="btn small" data-action="history-clear">Limpiar</button></div></div><div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Socio</th><th>DNI</th><th>Importe</th><th>Método</th><th>Estado</th></tr></thead><tbody id="history-body">${paymentHistoryRows(state.payments)}</tbody></table></div></div>`
  );
}

function paymentMemberRows(members) {
  if (!members.length) return `<tr><td colspan="6"><div class="empty">Sin socios para mostrar.</div></td></tr>`;
  return members
    .map((m) => {
      const plan = planOf(m);
      const inactive = m.status === "INACTIVE";
      const action = inactive
        ? `<span class="subtext">Sin cobro</span>`
        : plan
          ? `<button class="btn small" data-action="new-payment" data-id="${m.id}">Cobrar</button>`
          : `<span class="subtext">Sin plan</span>`;
      return `<tr><td><div class="member"><div class="avatar">${initials(m.name)}</div><div><b>${esc(m.name)}</b><span class="subtext">DNI ${esc(m.dni)} · ${esc(m.phone)}</span></div></div></td><td>${esc(m.planName || "—")}</td><td><b>${plan ? money(plan.price) : "—"}</b><span class="subtext">al vencer</span></td><td>${fmtDate(m.periodEnd)}</td><td>${statusBadge(m)}</td><td><div class="row-actions">${action}</div></td></tr>`;
    })
    .join("");
}

function paymentHistoryRows(payments) {
  if (!payments.length) return `<tr><td colspan="6"><div class="empty">Sin cobros registrados.</div></td></tr>`;
  return payments
    .map(
      (p) => `<tr><td>${fmtDate(p.date)}</td><td><b>${esc(p.memberName)}</b></td><td>${esc(p.memberDni || "—")}</td><td>${money(p.amount)}</td><td>${esc(PAY_METHOD[p.method] || p.method)}</td><td>${payStatusBadge(p.status)}</td></tr>`,
    )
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
function routinesPage() {
  return (
    heading("Entrenamiento", "Rutinas", "Plantillas con ejercicios por día", '<button class="btn primary" data-modal="routine">+ Nueva rutina</button>') +
    `<div class="grid-3">${state.routines.map((r) => `<div class="card"><div class="card-head"><h3>${esc(r.name)}</h3></div><p class="subtext">${esc(r.desc || "")}</p>${(r.days || []).map((d) => `<div style="margin-top:10px"><b style="font-size:12px">${esc(d.day)}</b>${d.exercises.map((ex) => `<div class="exercise"><b>${esc(ex.name)}</b><span>${esc(ex.sets)} × ${esc(ex.reps)} · ${ex.restSeconds}s</span></div>`).join("")}</div>`).join("")}<div class="actions" style="margin-top:12px"><button class="btn small" data-action="edit-routine" data-id="${r.id}">Editar</button>${state.user.role === "ADMIN" ? `<button class="btn small danger" data-action="delete-routine" data-id="${r.id}">Eliminar</button>` : ""}</div></div>`).join("") || '<div class="empty">Sin rutinas.</div>'}</div>`
  );
}
PAGES.routines = routinesPage;

/* ---------- Asistencias (admin/teacher) ---------- */
function attendancePage() {
  const today = state.attendance.filter((a) => a.date === todayISO());
  return (
    heading("Registro", "Asistencias", "Ingresos de los socios") +
    `<div class="stats-grid">${stat("Ingresos hoy", String(today.length), "Registros de hoy", "✓", "positive")}${stat("Total registrado", String(state.attendance.length), "Historial", "◒", "positive")}</div>` +
    `<div class="card table-card"><div class="table-toolbar"><input class="search" id="attendance-search" placeholder="⌕  Buscar socio o DNI..."><input class="input" type="date" id="attendance-date"></div><div class="table-scroll"><table><thead><tr><th>Socio</th><th>Fecha</th><th>Hora</th><th>Método</th><th>Estado</th></tr></thead><tbody id="attendance-body">${attendanceRows(state.attendance)}</tbody></table></div></div>`
  );
}
function attendanceRows(list) {
  if (!list.length) return `<tr><td colspan="5"><div class="empty">Sin registros.</div></td></tr>`;
  return list
    .map((a) => `<tr><td><div class="member"><div class="avatar">${initials(a.memberName)}</div><div><b>${esc(a.memberName)}</b><span class="subtext">DNI ${esc(a.memberDni || "—")}</span></div></div></td><td>${fmtDate(a.date)}</td><td>${esc(a.time)}</td><td>${a.method === "QR" ? "⌁ QR" : "✎ Manual"}</td><td>${badge("Registrada", "paid")}</td></tr>`)
    .join("");
}
PAGES.attendance = attendancePage;

/* ---------- Comunicados (admin) ---------- */
function announcementsPage() {
  return (
    heading("Comunicación", "Comunicados", "Avisos para tus socios", state.user.role === "ADMIN" ? '<button class="btn primary" data-modal="announcement">+ Nuevo comunicado</button>' : "") +
    `<div class="alert-list">${state.announcements.map((a) => `<div class="alert"><span class="alert-icon">✦</span><div><strong>${esc(a.title)}</strong><span>${esc(a.text)}</span><span class="subtext">${esc(a.audience)} · ${new Date(a.createdAt).toLocaleDateString("es-AR")}</span></div>${state.user.role === "ADMIN" ? `<button class="btn small danger" data-action="delete-announcement" data-id="${a.id}">Eliminar</button>` : ""}</div>`).join("") || '<div class="empty">Sin comunicados.</div>'}</div>`
  );
}
PAGES.announcements = announcementsPage;

/* ---------- Estadísticas (admin/teacher) ---------- */
function statsPage() {
  const s = state.stats || {};
  const byHour = {};
  state.attendance.forEach((a) => {
    const h = String(a.time || "").slice(0, 2);
    byHour[h] = (byHour[h] || 0) + 1;
  });
  const hours = Object.entries(byHour).sort((a, b) => a[0].localeCompare(b[0]));
  const max = Math.max(1, ...hours.map(([, v]) => v));
  return (
    heading("Insights", "Estadísticas", "Tomá mejores decisiones con datos") +
    `<div class="stats-grid">${stat("Socios totales", String(s.members?.total ?? 0), "Activos + vencidos", "♙", "positive")}${stat("Por vencer", String(s.members?.["Por vencer"] ?? 0), "Próximos 5 días", "◷", "warning")}${stat("Vencidos", String(s.members?.Vencido ?? 0), "Requieren cobro", "!", "negative")}${stat("Profesores", String(s.teachers ?? 0), "Equipo", "♟", "positive")}</div>` +
    `<div class="card"><div class="card-head"><h3>Ingresos por hora</h3><span>Distribución</span></div><div class="chart">${hours.map(([h, v]) => `<div class="bar-wrap"><span class="bar-value">${v}</span><div class="bar" style="height:${Math.round((v / max) * 150)}px"></div><small>${h}:00</small></div>`).join("") || '<div class="empty">Sin datos de asistencias.</div>'}</div></div>`
  );
}
PAGES.stats = statsPage;

/* ---------- Control de acceso ---------- */
function accessPage() {
  if (state.user.role === "MEMBER") return memberAccess();
  return staffAccess();
}

function staffAccess() {
  return (
    heading("Acceso", "Control de acceso", "Registrá la entrada por DNI") +
    `<div class="card" style="max-width:520px"><form id="access-form"><div class="field"><label>DNI del socio</label><div style="position:relative"><input class="input" style="width:100%" name="dni" id="access-dni" placeholder="Ej: 28456123" autocomplete="off" required /><div class="access-suggestions" id="access-suggestions"></div></div></div><div class="field"><label>Hora</label><input type="time" name="time" value="${nowTime()}" required /></div><button class="btn primary" style="width:100%;margin-top:10px">Registrar ingreso</button></form></div>`
  );
}

function memberAccess() {
  const today = state.attendance.find((a) => a.date === todayISO());
  return (
    heading("Acceso", "Registrar asistencia", "Marcá tu ingreso de hoy") +
    `<div class="card" style="max-width:520px;text-align:center">${today ? `<div class="alert"><span class="alert-icon">✓</span><div><strong>Ya registraste tu ingreso hoy</strong><span>Hora: ${esc(today.time)} · ${today.method === "QR" ? "QR" : "Manual"}</span></div></div>` : `<p class="subtext" style="margin-bottom:18px">Llegaste al gym. Registrá tu ingreso para hoy.</p><button class="btn primary" style="width:100%" data-action="self-attendance">Registrar mi ingreso</button>`}</div>`
  );
}
PAGES.access = accessPage;

/* ---------- Miembros (miembrosía) ---------- */
function membershipPage() {
  const m = state.user;
  const p = planOf(m);
  const daysLeft = m.periodEnd ? Math.ceil((new Date(m.periodEnd) - new Date(todayISO())) / 86400000) : 0;
  return (
    heading("Mi espacio", "Mi membresía", "Detalle de tu plan") +
    `<div class="card member-hero"><div class="avatar">${initials(m.name)}</div><div><h2>${esc(m.name)}</h2><span class="subtext">DNI ${esc(m.dni)} · ${esc(m.phone)}</span></div><div style="margin-left:auto">${statusBadge(m)}</div></div>` +
    `<div class="card"><div class="detail-grid"><div class="detail-item"><small>PLAN ACTUAL</small><strong>${esc(m.planName || "Sin plan")}</strong></div><div class="detail-item"><small>IMPORTE</small><strong>${money(p?.price || 0)} / mes</strong></div><div class="detail-item"><small>INICIO DEL PLAN</small><strong>${fmtDate(m.periodStart)}</strong></div><div class="detail-item"><small>VENCIMIENTO</small><strong>${fmtDate(m.periodEnd)}</strong></div><div class="detail-item"><small>DÍAS RESTANTES</small><strong>${Math.max(daysLeft, 0)}</strong></div><div class="detail-item"><small>ALTA</small><strong>${fmtDate(m.joinedAt)}</strong></div></div></div>`
  );
}
PAGES.membership = membershipPage;

/* ---------- Mis pagos (socio) ---------- */
function myPaymentsPage() {
  return (
    heading("Mi espacio", "Mis pagos", "Pagá tu cuota y consultá tu historial", '<button class="btn primary" data-modal="member-payment">Pagar cuota</button>') +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Importe</th><th>Método</th><th>Estado</th></tr></thead><tbody>${state.payments.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${money(p.amount)}${p.cycles > 1 ? `<span class="subtext">${p.cycles} cuotas</span>` : ""}</td><td>${esc(PAY_METHOD[p.method] || p.method)}</td><td>${payStatusBadge(p.status)}</td></tr>`).join("") || '<tr><td colspan="4"><div class="empty">Sin pagos.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES["my-payments"] = myPaymentsPage;

/* ---------- Mi rutina (socio) ---------- */
function myRoutinePage() {
  const r = state.myRoutine;
  const routine = r?.routine;
  const customDays = r?.customDays || [];
  const today = DAYS[new Date().getDay() === 0 ? 6 : new Date().getDay() - 1];

  const renderDay = (day, exercises) => `<div class="routine-day-panel"><div class="card-head"><h3>${day}</h3><span>${exercises.length} ejercicios</span></div>${exercises.map((ex) => `<div class="exercise"><b>${esc(ex.name)}</b><span>${esc(ex.sets)} × ${esc(ex.reps)} · ${ex.restSeconds}s</span></div>`).join("") || '<p class="subtext">Sin ejercicios este día.</p>'}</div>`;

  const customFor = (day) => customDays.find((d) => d.day === day)?.exercises || null;
  const templateFor = (day) => routine?.days?.find((d) => d.day === day)?.exercises || [];

  return (
    heading("Mi espacio", "Mi rutina", routine ? esc(routine.name) : "Sin rutina asignada") +
    `<div class="card"><div class="detail-grid"><div class="detail-item"><small>RUTINA</small><strong>${routine ? esc(routine.name) : "—"}</strong></div><div class="detail-item"><small>HOY</small><strong>${today}</strong></div></div></div>` +
    `<div style="margin-top:17px">${renderDay(today, customFor(today) || templateFor(today))}</div>` +
    (customDays.length ? `<div class="pending-days"><strong>Días personalizados</strong>${customDays.map((d) => `<span>${esc(d.day)}</span>`).join("")}<small>Estos días fueron ajustados por tu profesor.</small></div>` : "")
  );
}
PAGES["my-routine"] = myRoutinePage;

/* ---------- Mis asistencias (socio) ---------- */
function myAttendancePage() {
  return (
    heading("Mi espacio", "Mis asistencias", "Historial de ingresos") +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Fecha</th><th>Hora</th><th>Método</th></tr></thead><tbody>${state.attendance.map((a) => `<tr><td>${fmtDate(a.date)}</td><td>${esc(a.time)}</td><td>${a.method === "QR" ? "⌁ QR" : "✎ Manual"}</td></tr>`).join("") || '<tr><td colspan="3"><div class="empty">Sin registros.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES["my-attendance"] = myAttendancePage;

/* ---------- Evaluaciones (admin/teacher) ---------- */
function evaluationsPage() {
  return (
    heading("Seguimiento", "Evaluaciones", "Mediciones y progreso", '<button class="btn primary" data-modal="evaluation">+ Nueva evaluación</button>') +
    `<div class="card table-card"><div class="table-scroll"><table><thead><tr><th>Socio</th><th>Fecha</th><th>Peso</th><th>Grasa</th><th>Notas</th><th>Acciones</th></tr></thead><tbody>${state.evaluations.map((e) => `<tr><td><b>${esc(e.memberName)}</b></td><td>${fmtDate(e.date)}</td><td>${e.weight ? e.weight + " kg" : "—"}</td><td>${e.bodyFat != null ? e.bodyFat + "%" : "—"}</td><td>${esc(e.notes || "—")}</td><td><div class="row-actions"><button class="btn small danger" data-action="delete-evaluation" data-id="${e.id}">Eliminar</button></div></td></tr>`).join("") || '<tr><td colspan="6"><div class="empty">Sin evaluaciones.</div></td></tr>'}</tbody></table></div></div>`
  );
}
PAGES.evaluations = evaluationsPage;

/* ======================== Formularios ======================== */
function field(label, name, value = "", placeholder = "", type = "text") {
  return `<div class="field"><label>${esc(label)}</label><input class="input" type="${type}" name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" /></div>`;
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
  const currentRoutine = existing ? existing.routineName || "" : routines[0] || "";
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
      <p class="subtext" style="margin-top:12px">Al crear, se genera un PIN inicial seguro que deberás entregarle al usuario.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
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

function paymentModal(id = null, memberId = null) {
  const existing = id ? state.payments.find((p) => p.id === id) : null;
  const members = state.members.filter((m) => m.status !== "INACTIVE");
  if (!members.length) {
    toast("Primero creá un socio para registrar un cobro.");
    return;
  }
  const memberOpts = members.map((m) => m.name);
  const current = existing ? members.find((m) => m.id === existing.userId) : members.find((m) => m.id === memberId) || null;

  return showModal(
    existing ? "Editar cobro" : "Registrar cobro",
    `<form id="payment-form" data-id="${existing?.id || ""}">
      <div class="form-grid">
        <div class="field"><label>Socio</label><select class="select" name="userId" ${existing ? "disabled" : ""}>${members.map((m) => `<option value="${m.id}" ${current?.id === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></div>
        ${select("Método", "method", existing?.method || "MERCADO_PAGO", ["MERCADO_PAGO", "CASH", "OTHER_WALLET"])}
        ${select("Estado", "status", existing?.status || "PENDING_CONFIRMATION", ["PAID", "PENDING_CONFIRMATION", "OVERDUE", "REJECTED"])}
        <div class="field"><label>Cantidad de cuotas</label><select class="select" name="cycles">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}" ${(existing?.cycles || 1) === n ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        ${field("Importe", "amount", existing?.amount ?? "", "Se calcula solo", "number")}
        <div class="field full"><label>Nota (opcional)</label><input class="input" name="note" value="${esc(existing?.note || "")}" placeholder="Ej: dejó el dinero en recepción" /></div>
      </div>
      <div class="detail-grid" style="margin-top:14px">
        <div class="detail-item"><small>PLAN DEL SOCIO</small><strong id="payment-plan-label">—</strong></div>
        <div class="detail-item"><small>DÍAS POR CUOTA</small><strong id="payment-plan-days">—</strong></div>
        <div class="detail-item"><small>DÍAS A ACREDITAR</small><strong id="payment-total-days">—</strong></div>
        <div class="detail-item"><small>IMPORTE TOTAL</small><strong id="payment-total-amount">—</strong></div>
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

function memberPaymentModal() {
  const m = state.user;
  const p = planOf(m);
  return showModal(
    "Pagar cuota",
    `<form id="member-payment-form">
      <div class="detail-grid" style="margin-bottom:14px">
        <div class="detail-item"><small>PLAN</small><strong>${esc(m.planName || "—")}</strong></div>
        <div class="detail-item"><small>PRECIO POR CUOTA</small><strong>${money(p?.price || 0)}</strong></div>
      </div>
      <div class="form-grid">
        ${select("Método de pago", "method", "MERCADO_PAGO", ["MERCADO_PAGO", "CASH", "OTHER_WALLET"])}
        <div class="field"><label>Cantidad de cuotas</label><select class="select" name="cycles">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}">${n}</option>`).join("")}</select></div>
      </div>
      <div class="detail-grid" style="margin-top:14px">
        <div class="detail-item"><small>DÍAS A ACREDITAR</small><strong id="member-payment-days">—</strong></div>
        <div class="detail-item"><small>IMPORTE TOTAL</small><strong id="member-payment-total">—</strong></div>
      </div>
      <p class="subtext" style="margin-top:12px">Mercado Pago se acredita al instante (simulado). Efectivo u otra billetera quedan pendientes de confirmación.</p>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Confirmar</button></div>
    </form>`,
  );
}

function routineModal(id = null) {
  const existing = id ? state.routines.find((r) => r.id === id) : null;
  const days = existing?.days || [];
  const day = "Lunes";
  const exs = days.find((d) => d.day === day)?.exercises || [];
  return showModal(
    existing ? "Editar rutina" : "Nueva rutina",
    `<form id="routine-form" data-id="${existing?.id || ""}">
      <div class="form-grid">
        ${field("Nombre", "name", existing?.name || "", "Ej: Fuerza e hipertrofia")}
        ${field("Descripción", "desc", existing?.desc || "", "Objetivo del plan")}
      </div>
      <div class="field full" style="margin-top:13px"><label>Ejercicios (${day})</label><div class="exercise-form-labels"><span>Nombre</span><span>Series</span><span>Reps</span><span>Descanso (s)</span><span></span></div><div id="routine-exercises">${routineExRows(exs)}</div><button type="button" class="btn small" id="add-exercise" style="margin-top:10px">+ Agregar ejercicio</button></div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}
function routineExRows(exs) {
  const rows = exs.length ? exs : [null];
  return rows.map((ex) => `<div class="exercise-form-row"><input name="exName" value="${esc(ex?.name || "")}" placeholder="Press banca"><input name="exSets" value="${esc(ex?.sets || "3")}"><input name="exReps" value="${esc(ex?.reps || "10")}"><input name="exRest" type="number" value="${ex?.restSeconds ?? 60}"><button type="button" class="link-btn" data-remove-ex>✕</button></div>`).join("");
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
        ${field("Peso (kg)", "weight", existing?.weight ?? "", "", "number")}
        ${field("Grasa corporal (%)", "bodyFat", existing?.bodyFat ?? "", "", "number")}
        ${field("Altura (cm)", "height", existing?.height ?? "", "", "number")}
        ${field("Cintura (cm)", "waist", existing?.waist ?? "", "", "number")}
        <div class="field full"><label>Notas</label><textarea class="input" name="notes">${esc(existing?.notes || "")}</textarea></div>
      </div>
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
        <div class="field"><label>Destinatarios</label><select class="select" name="audience"><option value="all">Todos los socios</option><option value="expired">Socios vencidos</option>${state.plans.map((p) => `<option value="plan:${p.name}">Socios del plan ${p.name}</option>`).join("")}</select></div>
        <div class="field full"><label>Mensaje</label><textarea class="input" name="text" placeholder="Escribí el aviso..."></textarea></div>
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Publicar</button></div>
    </form>`,
  );
}

function changePinModal() {
  return showModal(
    "Cambiar PIN",
    `<form id="change-pin-form2">
      <div class="form-grid">
        ${field("PIN actual", "currentPin", "", "", "password")}
        ${field("Nuevo PIN", "newPin", "", "Entre 6 y 12 dígitos", "password")}
        ${field("Repetir nuevo PIN", "confirm", "", "Repetí el PIN", "password")}
      </div>
      <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`,
  );
}

function showPinModal(name, pin) {
  showModal(
    "PIN inicial generado",
    `<div class="confirmation-modal">
      <p style="color:var(--muted);margin:0 0 6px">El PIN inicial de <b style="color:var(--text)">${esc(name)}</b> es:</p>
      <div style="font:700 30px 'Space Grotesk';letter-spacing:6px;color:var(--lime);margin:14px 0">${esc(pin)}</div>
      <p class="subtext">Se muestra una sola vez. El usuario deberá cambiarlo en su primer ingreso.</p>
      <div class="modal-actions"><button class="btn primary" data-close>Entendido</button></div>
    </div>`,
  );
}

/* ====================== Acciones ============================= */
async function handleAction(action, id) {
  try {
    switch (action) {
      case "logout":
        await api.post("/api/auth/logout");
        state.user = null;
        renderLogin();
        return;

      case "change-pin":
        changePinModal();
        return;

      case "reset-pin": {
        const res = await api.post(`/api/users/${id}/reset-pin`);
        const u = [...state.members, ...state.teachers].find((x) => x.id === id);
        showPinModal(u?.name || "Usuario", res.pin);
        return;
      }

      case "self-attendance":
        await api.post("/api/attendance/self");
        toast("Asistencia registrada");
        await refresh();
        return;

      case "edit-member":
        memberModal("member", id);
        return;
      case "edit-teacher":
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
      case "delete-plan": {
        const p = state.plans.find((x) => x.id === id);
        const ok = await confirmDialog({ title: "Eliminar plan", message: `¿Eliminar el plan ${p?.name}? ${p?.memberCount ? `Tiene ${p.memberCount} socios asignados.` : ""}` });
        if (!ok) return;
        try {
          await api.del(`/api/plans/${id}`);
        } catch (err) {
          if (err.status === 409) {
            // Reasignar a otro plan
            const target = state.plans.find((x) => x.id !== id);
            if (!target) return toast("No hay otro plan para reasignar");
            const ok2 = await confirmDialog({ title: "Reasignar socios", message: `Se moverán ${err.details?.memberCount ?? p?.memberCount} socios a "${target.name}".`, confirmText: "Reasignar y eliminar" });
            if (!ok2) return;
            await api.del(`/api/plans/${id}?reassignTo=${target.id}`);
            toast("Plan eliminado y socios reasignados");
          } else throw err;
        }
        await refresh();
        return;
      }

      case "confirm-payment":
        await api.post(`/api/payments/${id}/confirm`);
        toast("Pago confirmado y días acreditados");
        await refresh();
        return;
      case "reject-payment":
        await api.post(`/api/payments/${id}/reject`);
        toast("Pago rechazado");
        await refresh();
        return;
      case "edit-payment":
        paymentModal(id);
        return;
      case "new-payment":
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

      case "delete-evaluation": {
        const ok = await confirmDialog({ title: "Eliminar evaluación", message: "¿Eliminar esta evaluación?" });
        if (!ok) return;
        await api.del(`/api/evaluations/${id}`);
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
  // Menú móvil
  document.getElementById("mobile-menu")?.addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
  });

  // Filtros y búsquedas
  const memberSearch = document.getElementById("member-search");
  if (memberSearch) {
    const apply = () => {
      const q = memberSearch.value.toLowerCase();
      const f = document.getElementById("member-filter")?.value || "";
      const list = state.members.filter((m) => {
        const okQ = !q || m.name.toLowerCase().includes(q) || m.dni.includes(q) || m.phone.includes(q);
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

  // Autocompletado de DNI en control de acceso
  const accessDni = document.getElementById("access-dni");
  if (accessDni) {
    const box = document.getElementById("access-suggestions");
    accessDni.addEventListener("input", () => {
      const q = accessDni.value.replace(/\D/g, "");
      box.innerHTML = "";
      if (!q) return;
      const hits = state.members.filter((m) => m.dni.startsWith(q) || m.name.toLowerCase().includes(q)).slice(0, 5);
      hits.forEach((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "access-suggestion";
        b.innerHTML = `<span>${esc(m.name)}</span><small>DNI ${esc(m.dni)}</small>`;
        b.onclick = () => {
          accessDni.value = m.dni;
          box.innerHTML = "";
        };
        box.appendChild(b);
      });
    });
  }

  // Formularios
  bindForm("access-form", async (f, d) => {
    await api.post("/api/attendance", { dni: d.dni, time: d.time });
    toast("Asistencia registrada");
    closeModal();
    await refresh();
  });

  bindForm("member-form", async (f, d) => {
    const kind = f.dataset.kind;
    const id = f.dataset.id;
    const payload = {
      name: d.name,
      dni: d.dni,
      phone: d.phone,
      role: kind === "teacher" ? "TEACHER" : "MEMBER",
      specialty: kind === "teacher" ? d.specialty : undefined,
    };
    if (kind === "member") {
      payload.planId = state.plans.find((p) => p.name === d.planId)?.id ?? null;
      payload.routineId = state.routines.find((r) => r.name === d.routineId)?.id ?? null;
    }
    if (id) {
      await api.patch(`/api/users/${id}`, payload);
      toast("Cambios guardados");
      closeModal();
    } else {
      const res = await api.post("/api/users", payload);
      // Cerrar solo el formulario y dejar visible el modal con el PIN inicial.
      closeModal();
      showPinModal(res.user.name, res.pin);
      toast("Creado correctamente");
    }
    await refresh();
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

  bindForm("payment-form", async (f, d) => {
    const id = f.dataset.id;
    if (id) {
      await api.patch(`/api/payments/${id}`, {
        amount: Number(d.amount),
        method: d.method,
        status: d.status,
        cycles: Number(d.cycles),
        note: d.note,
      });
      toast("Cobro actualizado");
    } else {
      await api.post("/api/payments", {
        userId: Number(d.userId),
        method: d.method,
        status: d.status,
        cycles: Number(d.cycles),
        amount: d.amount ? Number(d.amount) : undefined,
        note: d.note,
      });
      toast("Cobro registrado");
    }
    closeModal();
    await refresh();
  });

  bindForm("member-payment-form", async (f, d) => {
    await api.post("/api/payments/mine", { method: d.method, cycles: Number(d.cycles) });
    toast("Pago informado");
    closeModal();
    await refresh();
  });

  bindForm("routine-form", async (f, d) => {
    const id = f.dataset.id;
    const rows = [...f.querySelectorAll(".exercise-form-row")];
    const exercises = rows
      .map((r) => ({
        name: r.querySelector('[name="exName"]').value.trim(),
        sets: r.querySelector('[name="exSets"]').value.trim() || "3",
        reps: r.querySelector('[name="exReps"]').value.trim() || "10",
        restSeconds: Number(r.querySelector('[name="exRest"]').value) || 60,
      }))
      .filter((e) => e.name);
    const payload = { name: d.name, desc: d.desc, days: [{ day: "Lunes", exercises }] };
    if (id) await api.patch(`/api/routines/${id}`, payload);
    else await api.post("/api/routines", payload);
    toast("Rutina guardada");
    closeModal();
    await refresh();
  });

  bindForm("evaluation-form", async (f, d) => {
    const id = f.dataset.id;
    const payload = {
      userId: Number(d.userId),
      date: toISO(d.date),
      weight: d.weight ? Number(d.weight) : null,
      bodyFat: d.bodyFat ? Number(d.bodyFat) : null,
      height: d.height ? Number(d.height) : null,
      waist: d.waist ? Number(d.waist) : null,
      notes: d.notes,
    };
    if (id) await api.patch(`/api/evaluations/${id}`, payload);
    else await api.post("/api/evaluations", payload);
    toast("Evaluación guardada");
    closeModal();
    await refresh();
  });

  bindForm("announcement-form", async (_f, d) => {
    await api.post("/api/announcements", { title: d.title, text: d.text, audience: d.audience });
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
  const pageEl = e.target.closest("[data-page]");
  if (pageEl) {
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
    handleAction(actionEl.dataset.action, Number(actionEl.dataset.id) || actionEl.dataset.id);
    return;
  }
});

/* ========================== Init ============================= */
async function init() {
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
