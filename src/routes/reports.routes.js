import { Router } from "express";
import ExcelJS from "exceljs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler, validate } from "../lib/http.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { APP_TIMEZONE, todayISO, toDisplayDate } from "../lib/dates.js";
import {
  USER_BILLING_INCLUDE,
  monthEndISO,
  monthLabel,
  monthStartISO,
  syncAllMembersBilling,
} from "../lib/billing.js";
import { serializeUser } from "../lib/serialize.js";

const router = Router();

const PAY_METHOD_LABEL = {
  MERCADO_PAGO: "Mercado Pago",
  TRANSFER: "Transferencia",
  CASH: "Efectivo",
  OTHER_WALLET: "Otra billetera",
};
const PAY_STATUS_LABEL = {
  PAID: "Pagado",
  PENDING: "Pendiente",
  PENDING_CONFIRMATION: "Pendiente de confirmación",
  OVERDUE: "Vencido",
  REJECTED: "Rechazado",
};
const ATTENDANCE_METHOD_LABEL = (method) =>
  method === "QR" ? "Código QR" : "Recepción (DNI)";

const MONEY_FMT = '"$" #,##0.00';
const ARGB = {
  red: "FFFF2D2D",
  dark: "FF161616",
  head: "FF1F1F1F",
  white: "FFFFFFFF",
  text: "FF222222",
  muted: "FF6B6B6B",
  stripe: "FFF7F7F7",
  border: "FFE3E3E3",
};

const sum = (list, key = "amount") =>
  list.reduce((acc, item) => acc + Number(item[key] ?? 0), 0);
const count = (n, singular, plural = `${singular}s`) =>
  `${n} ${n === 1 ? singular : plural}`;
const displayDate = (iso) => (iso ? toDisplayDate(iso) : "");
const numberOrNull = (v) => (v === null || v === undefined ? null : Number(v));

// Hoja de datos con encabezado oscuro, filas alternadas y filtros.
function buildDataSheet(workbook, name, columns, rows) {
  const ws = workbook.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 1 }],
    properties: { defaultRowHeight: 18 },
  });
  columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width || 16;
  });

  const headerRow = ws.addRow(columns.map((c) => c.header));
  headerRow.height = 24;
  headerRow.eachCell((cell, colNumber) => {
    const col = columns[colNumber - 1];
    cell.font = { bold: true, color: { argb: ARGB.white }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ARGB.head } };
    cell.alignment = { vertical: "middle", horizontal: col.align || "left", wrapText: true };
    cell.border = { bottom: { style: "medium", color: { argb: ARGB.red } } };
  });

  if (!rows.length) {
    const emptyRow = ws.addRow(
      columns.map((_, i) => (i === 0 ? "Sin registros para este mes." : "")),
    );
    ws.mergeCells(emptyRow.number, 1, emptyRow.number, columns.length);
    const cell = ws.getCell(emptyRow.number, 1);
    cell.font = { italic: true, color: { argb: ARGB.muted } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    emptyRow.height = 22;
    return ws;
  }

  rows.forEach((row, idx) => {
    const excelRow = ws.addRow(
      columns.map((c) => (row[c.key] === undefined ? null : row[c.key])),
    );
    excelRow.height = 20;
    excelRow.eachCell((cell, colNumber) => {
      const col = columns[colNumber - 1];
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: idx % 2 === 1 ? ARGB.stripe : ARGB.white },
      };
      cell.font = {
        color: { argb: col.strong ? ARGB.dark : ARGB.text },
        bold: Boolean(col.strong),
        size: 10.5,
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: col.align || "left",
        wrapText: Boolean(col.wrap),
      };
      cell.border = { bottom: { style: "hair", color: { argb: ARGB.border } } };
      if (col.numFmt && typeof cell.value === "number") cell.numFmt = col.numFmt;
    });
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: rows.length + 1, column: columns.length },
  };
  return ws;
}

// Hoja "Resumen": indicadores del mes agrupados por secciones.
function buildSummarySheet(workbook, { monthTitle, generatedAt, sections }) {
  const ws = workbook.addWorksheet("Resumen", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  [3, 40, 20, 54].forEach((width, i) => {
    ws.getColumn(i + 1).width = width;
  });

  ws.mergeCells("B1:D1");
  const title = ws.getCell("B1");
  title.value = "GYMCONTROL · Resumen mensual";
  title.font = { bold: true, size: 16, color: { argb: ARGB.dark } };
  ws.getRow(1).height = 30;

  ws.mergeCells("B2:D2");
  const sub = ws.getCell("B2");
  sub.value = monthTitle;
  sub.font = { bold: true, size: 12, color: { argb: ARGB.red } };
  ws.getRow(2).height = 22;

  ws.mergeCells("B3:D3");
  const gen = ws.getCell("B3");
  gen.value = `Generado el ${generatedAt} (hora Argentina)`;
  gen.font = { size: 10, color: { argb: ARGB.muted } };

  let row = 5;

  for (const section of sections) {
    ws.mergeCells(row, 2, row, 4);
    const sectionCell = ws.getCell(row, 2);
    sectionCell.value = section.title;
    sectionCell.font = { bold: true, color: { argb: ARGB.white }, size: 11 };
    sectionCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ARGB.head } };
    sectionCell.alignment = { vertical: "middle" };
    ws.getRow(row).height = 22;
    row += 1;

    for (const item of section.items) {
      const labelCell = ws.getCell(row, 2);
      labelCell.value = item.label;
      labelCell.font = { size: 10.5, color: { argb: ARGB.text } };
      labelCell.alignment = { vertical: "middle" };

      const valueCell = ws.getCell(row, 3);
      valueCell.value = item.value;
      valueCell.font = { bold: true, size: 10.5, color: { argb: ARGB.dark } };
      valueCell.alignment = {
        vertical: "middle",
        horizontal: item.format === "money" || item.format === "int" ? "right" : "left",
      };
      if (item.format === "money") valueCell.numFmt = MONEY_FMT;
      if (item.format === "int") valueCell.numFmt = "0";

      const detailCell = ws.getCell(row, 4);
      detailCell.value = item.detail || "";
      detailCell.font = { size: 10, color: { argb: ARGB.muted } };
      detailCell.alignment = { vertical: "middle", wrapText: true };

      for (const cell of [labelCell, valueCell, detailCell]) {
        cell.border = { bottom: { style: "hair", color: { argb: ARGB.border } } };
      }
      ws.getRow(row).height = 19;
      row += 1;
    }
    row += 1;
  }
  return ws;
}

const reportQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener formato AAAA-MM")
    .optional(),
});

// Descargar resumen mensual en Excel (solo administrador).
router.get(
  "/monthly",
  requireAuth,
  requireRole("ADMIN"),
  validate(reportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const today = todayISO();
    const currentMonth = today.slice(0, 7);
    const month = req.validated.month || currentMonth;
    const start = monthStartISO(month);
    const end = monthEndISO(month);
    // Para meses ya cerrados mostramos el estado del socio al cierre del mes.
    const asOf = month < currentMonth ? end : today;

    await syncAllMembersBilling();

    const [memberRecords, paymentRecords, attendanceRecords, evaluationRecords] =
      await Promise.all([
        prisma.user.findMany({
          where: { role: "MEMBER" },
          include: USER_BILLING_INCLUDE,
          orderBy: { name: "asc" },
        }),
        prisma.payment.findMany({
          where: { date: { gte: start, lte: end } },
          include: { user: true },
          orderBy: [{ date: "asc" }, { id: "asc" }],
        }),
        prisma.attendance.findMany({
          where: { date: { gte: start, lte: end } },
          include: { user: true },
          orderBy: [{ date: "asc" }, { time: "asc" }],
        }),
        prisma.evaluation.findMany({
          where: { date: { gte: start, lte: end } },
          include: { user: true },
          orderBy: [{ date: "asc" }, { id: "asc" }],
        }),
      ]);

    const members = memberRecords.map((u) => serializeUser(u, asOf));

    const paidPays = paymentRecords.filter((p) => p.status === "PAID");
    const pendingPays = paymentRecords.filter((p) =>
      ["PENDING_CONFIRMATION", "PENDING"].includes(p.status),
    );
    const rejectedPays = paymentRecords.filter((p) => p.status === "REJECTED");
    const overduePays = paymentRecords.filter((p) => p.status === "OVERDUE");

    const totalPaid = sum(paidPays);
    const totalPending = sum(pendingPays);
    const totalRejected = sum(rejectedPays);
    const totalOverdue = sum(overduePays);
    const paidCycles = paidPays.reduce((acc, p) => acc + Number(p.cycles || 1), 0);

    const memberCounts = {};
    members.forEach((m) => {
      memberCounts[m.membershipStatus] = (memberCounts[m.membershipStatus] || 0) + 1;
    });
    const newMembers = members.filter(
      (m) => m.joinedAt && m.joinedAt.slice(0, 7) === month,
    ).length;

    const planCounts = {};
    members.forEach((m) => {
      const key = m.planName || "Sin plan";
      planCounts[key] = (planCounts[key] || 0) + 1;
    });

    const attendanceMembers = new Set(attendanceRecords.map((a) => a.userId)).size;
    const attendanceDays = new Set(attendanceRecords.map((a) => a.date)).size;
    const evaluatedMembers = new Set(evaluationRecords.map((e) => e.userId)).size;

    const methodItems = Object.keys(PAY_METHOD_LABEL).map((method) => {
      const list = paidPays.filter((p) => p.method === method);
      return {
        label: PAY_METHOD_LABEL[method],
        value: sum(list),
        format: "money",
        detail: count(list.length, "pago", "pagos"),
      };
    });

    const generatedAt = new Intl.DateTimeFormat("es-AR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: APP_TIMEZONE,
    }).format(new Date());

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "GYMCONTROL";
    workbook.created = new Date();
    workbook.title = `Resumen mensual ${monthLabel(month)}`;

    buildSummarySheet(workbook, {
      monthTitle: monthLabel(month),
      generatedAt,
      sections: [
        {
          title: "COBROS DEL MES",
          items: [
            {
              label: "Cobrado (pagado)",
              value: totalPaid,
              format: "money",
              detail: `${count(paidPays.length, "pago confirmado", "pagos confirmados")} · ${count(paidCycles, "cuota abonada", "cuotas abonadas")}`,
            },
            {
              label: "Pendiente de confirmación",
              value: totalPending,
              format: "money",
              detail: count(pendingPays.length, "pago pendiente", "pagos pendientes"),
            },
            {
              label: "Rechazado",
              value: totalRejected,
              format: "money",
              detail: count(rejectedPays.length, "pago rechazado", "pagos rechazados"),
            },
            {
              label: "Vencido",
              value: totalOverdue,
              format: "money",
              detail: count(overduePays.length, "pago vencido", "pagos vencidos"),
            },
            ...methodItems,
          ],
        },
        {
          title: "SOCIOS",
          items: [
            {
              label: "Socios totales",
              value: members.length,
              format: "int",
              detail: `${newMembers} nuevo${newMembers === 1 ? "" : "s"} este mes`,
            },
            { label: "Al día", value: memberCounts["Al día"] || 0, format: "int" },
            {
              label: "Cuota pendiente",
              value: memberCounts["Cuota pendiente"] || 0,
              format: "int",
            },
            {
              label: "Cuota vencida",
              value: memberCounts["Cuota vencida"] || 0,
              format: "int",
            },
            { label: "Inactivos", value: memberCounts.Inactivo || 0, format: "int" },
            { label: "Sin plan", value: memberCounts["Sin plan"] || 0, format: "int" },
            ...Object.entries(planCounts)
              .sort((a, b) => b[1] - a[1])
              .map(([plan, n]) => ({
                label: `Plan · ${plan}`,
                value: n,
                format: "int",
                detail: count(n, "socio", "socios"),
              })),
          ],
        },
        {
          title: "ASISTENCIAS",
          items: [
            {
              label: "Ingresos registrados",
              value: attendanceRecords.length,
              format: "int",
              detail: count(attendanceMembers, "socio", "socios") + " distintos",
            },
            {
              label: "Días con actividad",
              value: attendanceDays,
              format: "int",
            },
          ],
        },
        {
          title: "EVALUACIONES",
          items: [
            {
              label: "Evaluaciones realizadas",
              value: evaluationRecords.length,
              format: "int",
              detail: count(evaluatedMembers, "socio evaluado", "socios evaluados"),
            },
          ],
        },
      ],
    });

    buildDataSheet(
      workbook,
      "Socios",
      [
        { header: "Socio", key: "name", width: 30, strong: true },
        { header: "DNI", key: "dni", width: 13 },
        { header: "Celular", key: "phone", width: 16 },
        { header: "Plan", key: "planName", width: 20 },
        { header: "Estado de membresía", key: "membershipStatus", width: 19 },
        { header: "Estado de cuota", key: "feeStatusLabel", width: 17 },
        { header: "Alta", key: "joinedAt", width: 12 },
        { header: "Próximo vencimiento", key: "nextDueDate", width: 19 },
        { header: "Cuotas impagas", key: "unpaidCount", width: 14, align: "right", numFmt: "0" },
        { header: "Deuda", key: "debtAmount", width: 14, align: "right", numFmt: MONEY_FMT },
      ],
      members.map((m) => ({
        name: m.name,
        dni: m.dni,
        phone: m.phone || "",
        planName: m.planName || "Sin plan",
        membershipStatus: m.membershipStatus,
        feeStatusLabel: m.feeStatusLabel || "—",
        joinedAt: displayDate(m.joinedAt),
        nextDueDate: displayDate(m.nextDueDate),
        unpaidCount: Number(m.unpaidCount || 0),
        debtAmount: Number(m.debtAmount || 0),
      })),
    );

    buildDataSheet(
      workbook,
      "Pagos",
      [
        { header: "Fecha", key: "date", width: 12 },
        { header: "Socio", key: "member", width: 28, strong: true },
        { header: "DNI", key: "dni", width: 13 },
        { header: "Período abonado", key: "period", width: 30 },
        { header: "Cuotas", key: "cycles", width: 8, align: "right", numFmt: "0" },
        { header: "Importe", key: "amount", width: 14, align: "right", numFmt: MONEY_FMT },
        { header: "Método", key: "method", width: 16 },
        { header: "Estado", key: "status", width: 24 },
        { header: "Nota", key: "note", width: 36, wrap: true },
      ],
      paymentRecords.map((p) => {
        const billingMonth = p.billingMonth || (p.date ? p.date.slice(0, 7) : "");
        return {
          date: displayDate(p.date),
          member: p.user?.name || "Socio eliminado",
          dni: p.user?.dni || "",
          period: billingMonth
            ? `${monthLabel(billingMonth)} (${displayDate(p.periodStart) || "—"} al ${displayDate(p.periodEnd) || "—"})`
            : "—",
          cycles: Number(p.cycles || 1),
          amount: Number(p.amount || 0),
          method: PAY_METHOD_LABEL[p.method] || p.method,
          status: PAY_STATUS_LABEL[p.status] || p.status,
          note: p.note || "",
        };
      }),
    );

    buildDataSheet(
      workbook,
      "Asistencias",
      [
        { header: "Fecha", key: "date", width: 12 },
        { header: "Hora", key: "time", width: 9 },
        { header: "Socio", key: "member", width: 30, strong: true },
        { header: "DNI", key: "dni", width: 13 },
        { header: "Método", key: "method", width: 18 },
      ],
      attendanceRecords.map((a) => ({
        date: displayDate(a.date),
        time: a.time || "",
        member: a.user?.name || "Socio eliminado",
        dni: a.user?.dni || "",
        method: ATTENDANCE_METHOD_LABEL(a.method),
      })),
    );

    buildDataSheet(
      workbook,
      "Evaluaciones",
      [
        { header: "Fecha", key: "date", width: 12 },
        { header: "Socio", key: "member", width: 28, strong: true },
        { header: "DNI", key: "dni", width: 13 },
        { header: "Peso (kg)", key: "weight", width: 12, align: "right" },
        { header: "Grasa (%)", key: "bodyFat", width: 12, align: "right" },
        { header: "Altura (cm)", key: "height", width: 13, align: "right" },
        { header: "Cintura (cm)", key: "waist", width: 13, align: "right" },
        { header: "Notas", key: "notes", width: 40, wrap: true },
      ],
      evaluationRecords.map((e) => ({
        date: displayDate(e.date),
        member: e.user?.name || "Socio eliminado",
        dni: e.user?.dni || "",
        weight: numberOrNull(e.weight),
        bodyFat: numberOrNull(e.bodyFat),
        height: numberOrNull(e.height),
        waist: numberOrNull(e.waist),
        notes: e.notes || "",
      })),
    );

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="GYMCONTROL-resumen-${month}.xlsx"`,
    );
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.end(buffer);
  }),
);

export default router;
