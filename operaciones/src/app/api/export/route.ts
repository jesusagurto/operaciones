import { exigirSesion } from "@/lib/server/utils";
import { NextRequest, NextResponse } from "next/server";
import { sql, ensureSchema } from "@/lib/server/db";
import { toDateOnly, venceCotizacion, garantiaHasta, slaCotiOc, SLA_COTI_OC_DIAS, hoyLima, diasEntre } from "@/lib/shared";
import type { CondicionesCotizacion } from "@/lib/shared";
import { buildWhere } from "@/lib/server/utils";
import { buildOrderBy } from "@/lib/server/utils";
import * as XLSX from "xlsx";

const COLUMNAS: { key: string; header: string }[] = [
  { key: "refer", header: "Refer" },
  { key: "ticket", header: "Ticket" },
  { key: "f_reg", header: "F. Reg" },
  { key: "descripcion", header: "Descripción" },
  { key: "impacto", header: "Impacto" },
  { key: "lugar", header: "Lugar" },
  { key: "estado", header: "Estado" },
  { key: "proveedor", header: "Proveedor" },
  { key: "monto", header: "Monto (S/)" },
  { key: "moneda", header: "Moneda" },
  { key: "monto_usd", header: "Monto US$" },
  { key: "tipo_cambio", header: "Tipo de cambio" },
  { key: "f_coti", header: "F.Coti" },
  { key: "f_oc", header: "F. OC" },
  { key: "f_inicio", header: "F. Inicio" },
  { key: "f_fin", header: "F. Fin" },
  { key: "cuenta", header: "Cuenta" },
  { key: "tipo_trab", header: "Tipo Trab" },
  { key: "sub_tipo_trab", header: "Sub Tipo Trab" },
  { key: "n_oc", header: "N.OC" },
  { key: "area", header: "Area" },
  { key: "ruc_proveedor", header: "RUC Proveedor" },
  { key: "f_entrega", header: "F. Entrega" },
  { key: "contrato", header: "Contrato" },
  // Calculadas a partir de las condiciones de la cotización.
  { key: "_plazo", header: "Plazo cotización" },
  { key: "_validez", header: "Cotización válida hasta" },
  { key: "_garantia", header: "Garantía hasta" },
  { key: "_pago", header: "Forma de pago" },
  { key: "_sla", header: "SLA cotización → OC (días hábiles)" },
  { key: "_sla_estado", header: "SLA (meta " + SLA_COTI_OC_DIAS + " días hábiles)" },
];

const DATE_KEYS = new Set([
  "f_reg", "f_coti", "f_oc", "f_inicio", "f_fin", "f_entrega", "_validez", "_garantia",
]);

export async function GET(req: NextRequest) {
  try {
    const acceso = await exigirSesion();
    if (acceso.error) return acceso.error;
    await ensureSchema();
    const { searchParams } = new URL(req.url);
    const { where, values } = buildWhere(searchParams, undefined, { campus: acceso.user.campus });

    const query = `
      SELECT * FROM correctivos ${where}
      ORDER BY ${buildOrderBy(searchParams.get("orden"))}
    `;
    const rows = (await sql.query(query, values)) as Record<string, unknown>[];
    if (searchParams.get("reporte") === "aprobacion") return await reporteAprobacion(rows);

    const data = rows.map((r) => {
      const obj: Record<string, unknown> = {};
      const cond = (r.condiciones ?? null) as CondicionesCotizacion | null;
      const sla = slaCotiOc({ f_coti: toDateOnly(r.f_coti) || null, f_oc: toDateOnly(r.f_oc) || null, n_oc: r.n_oc as string | null, estado: r.estado as string | null });
      const calculadas: Record<string, unknown> = {
        _plazo: cond?.plazo_dias != null ? `${cond.plazo_dias} días${cond.plazo_tipo ? ` ${cond.plazo_tipo}` : ""}` : null,
        _validez: venceCotizacion({ f_coti: toDateOnly(r.f_coti) || null, condiciones: cond }),
        _garantia: garantiaHasta({ f_fin: toDateOnly(r.f_fin) || null, condiciones: cond }),
        _pago: cond?.forma_pago ?? null,
        _sla: sla?.dias ?? null,
        _sla_estado: sla ? (sla.enCurso ? (sla.cumple ? "En curso" : "En curso, fuera de meta") : sla.cumple ? "Cumple" : "Fuera de meta") : null,
      };
      for (const c of COLUMNAS) {
        let v = c.key.startsWith("_") ? calculadas[c.key] : r[c.key];
        // Postgres devuelve las columnas NUMERIC como texto (para no perder
        // precisión). Si no se convierten, Excel las trata como texto en
        // vez de números y no se pueden sumar ni filtrar como cifras.
        if ((c.key === "monto" || c.key === "monto_usd" || c.key === "tipo_cambio") && v !== null && v !== undefined) {
          v = Number(v);
        }
        if (c.key === "moneda") v = v === "USD" ? "US$" : "S/";
        // Las columnas DATE pueden llegar como objeto Date o como string
        // ISO completo según el driver. Sin normalizar, Excel mostraba
        // literalmente "2026-08-27T00:00:00.000Z" como texto en vez de
        // una fecha limpia. Se reconstruye como Date a medianoche local
        // para que Excel la reconozca como celda de fecha real (ordenable
        // y filtrable), no como texto plano.
        if (DATE_KEYS.has(c.key)) {
          const soloFecha = toDateOnly(v);
          v = soloFecha ? new Date(soloFecha + "T00:00:00") : null;
        }
        obj[c.header] = v;
      }
      return obj;
    });

    const worksheet = XLSX.utils.json_to_sheet(data, {
      header: COLUMNAS.map((c) => c.header),
    });
    worksheet["!cols"] = COLUMNAS.map(() => ({ wch: 18 }));

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Correctivos");

    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="correctivos_${new Date()
          .toISOString()
          .slice(0, 10)}.xlsx"`,
      },
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Error al exportar" },
      { status: 500 }
    );
  }
}

/** Estados en que el ticket todavía espera la aprobación de su cotización. */
const PENDIENTES_APROBACION = new Set(["cotizar", "enviado", ""]);

/**
 * Reporte de aprobación (botón «Reporte de aprobación» en Correctivos), con los filtros de la lista:
 * Ticket, Solicitud, Impacto, Proveedor, Costo, F. ingreso, F. aprobación, F. OC y SLA de aprobación.
 * - F. ingreso: fecha de registro del ticket.
 * - F. aprobación: el día en que el ticket pasó a «Ingresado a PS» (o directo a un estado posterior), según su
 *   historial; si está en «Ingresado a PS» y no hay historial, desde cuándo tiene ese estado.
 * - SLA aprobación: días calendario de F. ingreso a F. aprobación; si aún no se aprueba, hasta hoy (días que lleva pendiente).
 */
async function reporteAprobacion(rows: Record<string, unknown>[]) {
  const hoy = hoyLima();
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  const aprob = new Map<number, string>();
  if (ids.length) {
    const h = (await sql`
      SELECT correctivo_id, MIN(created_at) AS f FROM historial
      WHERE correctivo_id = ANY(${ids}::int[]) AND detalle ~ 'Estado: [^·]*→ (Ingresado a PS|Por Ejecutar|Finalizado)'
      GROUP BY correctivo_id
    `) as { correctivo_id: number; f: string }[];
    for (const x of h) aprob.set(x.correctivo_id, new Date(x.f).toLocaleDateString("en-CA", { timeZone: "America/Lima" }));
  }
  const fecha = (v: string | null) => (v ? new Date(v + "T00:00:00") : null);
  const filas = rows.map((r) => {
    const estado = String(r.estado ?? "");
    const ingreso = toDateOnly(r.f_reg) || (r.created_at ? new Date(String(r.created_at)).toLocaleDateString("en-CA", { timeZone: "America/Lima" }) : null);
    const pendiente = PENDIENTES_APROBACION.has(estado) && !String(r.n_oc ?? "").trim() && !toDateOnly(r.f_oc);
    let fAprob = pendiente ? null : aprob.get(Number(r.id)) ?? null;
    if (!pendiente && !fAprob && estado === "Ingresado a PS" && r.estado_desde) {
      fAprob = new Date(String(r.estado_desde)).toLocaleDateString("en-CA", { timeZone: "America/Lima" });
    }
    const hasta = pendiente ? hoy : fAprob;
    const sla = ingreso && hasta ? Math.max(0, diasEntre(ingreso, hasta)) : null;
    return {
      pendiente, sla,
      fila: {
        Ticket: r.ticket ? String(r.ticket) : r.refer != null ? `Ref. ${r.refer}` : "",
        Solicitud: String(r.descripcion ?? ""),
        Impacto: r.impacto ? String(r.impacto) : "",
        Proveedor: r.proveedor ? String(r.proveedor) : "",
        "Costo (S/)": r.monto === null || r.monto === undefined ? null : Number(r.monto),
        "F. ingreso": fecha(ingreso),
        "F. aprobación": fecha(fAprob),
        "F. OC": fecha(toDateOnly(r.f_oc) || null),
        "SLA aprobación (días)": sla,
        Aprobación: pendiente ? `Pendiente (${estado || "sin estado"})` : fAprob ? "Aprobado" : "Aprobado (sin fecha registrada)",
      },
    };
  });
  // Primero lo pendiente de aprobación, de más a menos días.
  filas.sort((a, b) => Number(b.pendiente) - Number(a.pendiente) || (b.sla ?? -1) - (a.sla ?? -1));
  const cols = ["Ticket", "Solicitud", "Impacto", "Proveedor", "Costo (S/)", "F. ingreso", "F. aprobación", "F. OC", "SLA aprobación (días)", "Aprobación"];
  const ws = XLSX.utils.json_to_sheet(filas.map((f) => f.fila), { header: cols, cellDates: true, dateNF: "dd/mm/yyyy" });
  ws["!cols"] = [14, 50, 40, 30, 12, 12, 13, 12, 12, 30].map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: `A1:J${filas.length + 1}` };
  for (let i = 0; i < filas.length; i++) {
    const c = ws[`E${i + 2}`];
    if (c && typeof c.v === "number") c.z = "#,##0.00";
  }
  const pend = filas.filter((f) => f.pendiente);
  const resumen = XLSX.utils.aoa_to_sheet([
    ["Reporte de aprobación", ""],
    ["Generado", new Date(hoy + "T00:00:00")],
    ["Tickets", filas.length],
    ["Pendientes de aprobación", pend.length],
    ["Días promedio pendientes", pend.length ? Math.round(pend.reduce((s, f) => s + (f.sla ?? 0), 0) / pend.length) : 0],
    ["Pendiente más antiguo (días)", pend.length ? Math.max(...pend.map((f) => f.sla ?? 0)) : 0],
    [],
    ["F. aprobación: día en que el ticket pasó a «Ingresado a PS» (o a un estado posterior), según su historial."],
    ["SLA aprobación: días calendario desde F. ingreso hasta F. aprobación; si sigue pendiente, hasta hoy."],
  ], { cellDates: true, dateNF: "dd/mm/yyyy" });
  resumen["!cols"] = [{ wch: 32 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Aprobación");
  XLSX.utils.book_append_sheet(wb, resumen, "Resumen");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="reporte_aprobacion_${hoy}.xlsx"`,
    },
  });
}
