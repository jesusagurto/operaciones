import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/server/db";
import { exigirAdmin, exigirSesion, bloqueado, registrarFallo, condCampus, conEtag, firmaReporte } from "@/lib/server/utils";
import { ipDe } from "@/lib/server/auditoria";
import { abrirDeBlob, borrarDeBlob, guardarEnBlob } from "@/lib/server/almacen";
import { puedeVerRuta, CAMPUS_PRINCIPAL, esCampus, ESTADOS_CON_PLAZO, DIAS_ATRASO, SLA_COTI_OC_DIAS, ESTADOS_SIN_OC, SQL_DIAS_HABILES, hoyLima, sumarMeses, sumarDias, diasEntre, toDateOnly } from "@/lib/shared";
import {
  recomendacionEquipo, type AjusteGarantia, type Contratista, type InformeMes, type Permiso, type Preventivo, type Registro, type Reporte,
  type TicketGestion, type GastoCuenta, type LineaPresupuesto,
  CATEGORIAS_REPORTE, DOCUMENTOS_CONTRATISTA, ESTADOS_PERMISO, ESTADOS_RECLAMO, ESTADOS_REPORTE, LIMITES_REPORTE, RIESGOS,
  alertasContratista, calcularGarantias, claveTexto, mismoTrabajo, proximoPreventivo, rangoTrabajo, semaforo,
  DISCIPLINAS_PLANO, ESTADOS_PLANO, PARTE_PLANO, MAX_PLANO, claseArchivoPlano,
  ESTADOS_OBS_ITSE, PRIORIDADES_OBS, LIMITES_OBS, TIPOS_SEGURIDAD, type ObservacionItse, type PlanoSeguridad,
  CERT_ITSE_SAN_ISIDRO, type CertificadoItse,
  CHECKLIST_ACCESO_SAN_ISIDRO, type ChecklistAcceso, ESTADOS_ACCESO,
  CONTRATO_HV_COMERCIAL, CONTRATO_SODEXO_SD, type Contrato, obligacionesBase, GRUPOS_OBLIGACION, TIPOS_CONSUMO, porcentajePenalidad,
  type CtObligacion, type CtIncidencia, type CtPeriodo, type CtConsumo,
  RESULTADOS_PREVENTIVO, type PlanPreventivo, type EjecucionPreventivo,
} from "@/lib/gestion";

export const dynamic = "force-dynamic";

/**
 * Páginas de Gestión. Cada página usa su propia dirección (el acceso por página lo controla el proxy):
 *
 *  GET  /api/gestion/garantias            → garantías calculadas (cotización o ajuste manual), con los tickets
 *                                            abiertos después en el mismo equipo/ambiente (posible reclamo).
 *  GET  /api/gestion/garantias?ticket=ID  → si ese ticket cae dentro de la garantía de un trabajo anterior.
 *  GET  /api/gestion/agenda?desde&hasta   → trabajos en obra en esas fechas, por programar, contratistas y permisos.
 *  GET  /api/gestion/presupuesto?anio=    → presupuesto por cuenta y gasto mensual (comprometido / ejecutado).
 *  GET  /api/gestion/preventivos          → servicios preventivos contratados.
 *  GET  /api/gestion/reportes             → bandeja de reportes recibidos por QR.
 *  GET  /api/gestion/informe?mes=AAAA-MM  → resumen del mes para gerencia.
 *  GET  /api/gestion/plan               → plan preventivo por equipo: planes y visitas registradas (últimos 3 años).
 *  GET  /api/gestion/contratos            → contratos de servicio con sus PDF (?avisos=1: solo número, proveedor y fechas;
 *                                            ?archivo=N: abre un PDF de un contrato).
 *  GET  /api/gestion/seguridad            → observaciones ITSE, servicios que revisa la ITSE y el conteo del plano
 *                                            de seguridad (tipo "plano_seguridad", uno por campus).
 *
 *  POST /api/gestion/<página>  { tipo, id?, datos }  → crea o actualiza un registro (solo administradores).
 *  POST /api/gestion/preventivos?accion=realizado { id, fecha, nota?, enlace? } → registra un servicio hecho.
 *  POST /api/gestion/reportes?accion=qr { lugares: [] } → enlaces firmados para imprimir los QR.
 *  DELETE /api/gestion/<página>?id=N → borra un registro (solo administradores).
 *
 *  POST /api/gestion/reportar (formulario)  → reporte PÚBLICO, sin sesión (lo abre el QR pegado en el ambiente).
 *       Protegido con límite por IP y total, campo trampa, tiempo mínimo de llenado y tamaño máximo.
 */

type Params = { params: Promise<{ modulo: string }> };
/** Notas con que se sembró el contrato HVC antes de cargar la hoja de ruta (para actualizarlas si no se editaron). */
const SEMILLA_NOTAS_HVC =
  "Firmado por la UPC el 06/04/2026 (Diego Vega Castro-Sayán) y el 07/04/2026 (Milagros Morgan); el plazo de 24 meses se cuenta desde la firma. " +
  "Carta de adjudicación del 02/03/2026. Monto referencial: puede variar según el inventario real de equipos.";
const sinCache = { "Cache-Control": "private, no-store" };
const MODULOS = ["garantias", "agenda", "presupuesto", "preventivos", "reportes", "informe", "planos", "seguridad", "plan", "contratos"];
/** Qué tipos de registro escribe cada página. */
const TIPOS: Record<string, string[]> = {
  garantias: ["garantia"],
  agenda: ["contratista", "permiso"],
  presupuesto: ["presupuesto"],
  preventivos: ["preventivo"],
  reportes: ["reporte"],
  informe: ["informe_nota"],
  planos: ["plano"],
  seguridad: ["obs_itse", "plano_seguridad", "cert_itse", "acceso"],
  plan: ["plan_prev", "plan_ejec"],
  contratos: ["contrato", "ct_obligacion", "ct_incidencia", "ct_periodo", "ct_consumo"],
};

const err = (error: string, status = 400) => NextResponse.json({ error }, { status });

// ───────── lectura ─────────

const fecha = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
const COLUMNAS_TICKET = `c.id, c.refer, c.ticket, LEFT(c.descripcion, 300) AS descripcion, c.lugar, c.proveedor, c.monto::float AS monto,
  c.estado, ${fecha("c.f_reg")} AS f_reg, ${fecha("c.f_inicio")} AS f_inicio, ${fecha("c.f_fin")} AS f_fin,
  ${fecha("c.f_entrega")} AS f_entrega, c.cuenta, c.area, c.sub_tipo_trab,
  CASE WHEN jsonb_typeof(c.condiciones->'garantia_meses') = 'number' THEN ROUND((c.condiciones->>'garantia_meses')::numeric)::int END AS garantia_meses,
  c.condiciones->>'garantia_texto' AS garantia_texto, e.codigo`;

/** Tickets activos (con su equipo enlazado) que cumplen la condición SQL `donde` (sin datos del usuario). */
async function tickets(campus: string, donde = "TRUE", params: unknown[] = []): Promise<TicketGestion[]> {
  return (await sql.query(
    `SELECT ${COLUMNAS_TICKET} FROM correctivos c LEFT JOIN equipo_correctivos e ON e.correctivo_id = c.id
     WHERE c.eliminado_en IS NULL AND ${condCampus(campus, "c.campus")} AND (${donde}) ORDER BY c.id`,
    params
  )) as TicketGestion[];
}

async function registros<T>(campus: string, tipo: string, extra = "TRUE", params: unknown[] = []): Promise<Registro<T>[]> {
  return (await sql.query(
    `SELECT id, datos, usuario, actualizado_en, creado_en FROM gestion_registros WHERE tipo = $1 AND ${condCampus(campus)} AND (${extra}) ORDER BY id`,
    [tipo, ...params]
  )) as Registro<T>[];
}

/** Garantías vigentes o vencidas hace menos de un año (con sus posibles reclamos). */
async function garantias(campus: string, hoy: string) {
  const [ts, aj] = await Promise.all([
    tickets(campus, "c.f_reg >= current_date - interval '4 years' OR c.f_fin >= current_date - interval '4 years'"),
    registros<AjusteGarantia>(campus, "garantia"),
  ]);
  const todas = calcularGarantias(ts, aj.map((r) => r.datos), hoy);
  return { todas, tickets: ts, ajustes: aj };
}

async function verGarantias(req: NextRequest, hoy: string, campus: string) {
  const idTicket = Number(req.nextUrl.searchParams.get("ticket"));
  if (req.nextUrl.searchParams.has("ticket")) {
    if (!Number.isInteger(idTicket) || idTicket <= 0) return err("Ticket inválido");
    const [t] = await tickets(campus, "c.id = $1", [idTicket]);
    if (!t?.f_reg) return NextResponse.json({ data: { cubre: [] } }, { headers: sinCache });
    // Solo los trabajos terminados antes de que se abriera este ticket y que tienen (o pueden tener) garantía.
    const [cands, aj] = await Promise.all([
      tickets(campus, 
        `c.f_fin < $1::date AND c.f_fin >= $1::date - interval '10 years' AND (c.condiciones->'garantia_meses' IS NOT NULL
          OR c.id::text IN (SELECT clave FROM gestion_registros WHERE tipo = 'garantia'))`,
        [t.f_reg]
      ),
      registros<AjusteGarantia>(campus, "garantia"),
    ]);
    const g = calcularGarantias([...cands, t], aj.map((r) => r.datos), hoy).filter((x) => x.t.id !== t.id && x.hasta >= t.f_reg! && mismoTrabajo(x.t, t));
    return NextResponse.json(
      { data: { cubre: g.map((x) => ({ id: x.t.id, refer: x.t.refer, ticket: x.t.ticket, proveedor: x.t.proveedor, descripcion: x.t.descripcion, hasta: x.hasta, meses: x.meses })) } },
      { headers: sinCache }
    );
  }
  const { todas, tickets: ts, ajustes } = await garantias(campus, hoy);
  const desdeVencidas = sumarDias(hoy, -365, false);
  const lista = todas.filter((g) => g.hasta >= desdeVencidas);
  const conGarantia = new Set(todas.map((g) => g.t.id));
  // Trabajos finalizados del último año sin garantía conocida: para cargarla a mano.
  const sinGarantia = ts
    .filter((t) => t.estado === "Finalizado" && !conGarantia.has(t.id) && (toDateOnly(t.f_fin) || "") >= desdeVencidas)
    .map((t) => ({ id: t.id, refer: t.refer, ticket: t.ticket, descripcion: t.descripcion.slice(0, 160), proveedor: t.proveedor, f_fin: t.f_fin, monto: t.monto }))
    .slice(-500);
  const idAjuste = Object.fromEntries(ajustes.map((r) => [r.datos.correctivo_id, r.id]));
  return NextResponse.json({ data: { hoy, garantias: lista, sinGarantia, idAjuste } }, { headers: sinCache });
}

async function verAgenda(req: NextRequest, hoy: string, campus: string) {
  const sp = req.nextUrl.searchParams;
  let desde = toDateOnly(sp.get("desde")) || hoy;
  let hasta = toDateOnly(sp.get("hasta")) || sumarDias(desde, 6, false);
  if (hasta < desde) [desde, hasta] = [hasta, desde];
  if (diasEntre(desde, hasta) > 92) hasta = sumarDias(desde, 92, false);
  const [enObra, porProgramar, contratistas, permisos, proveedores] = await Promise.all([
    tickets(campus, 
      `COALESCE(c.f_inicio, c.f_fin, c.f_entrega) <= $2::date AND COALESCE(c.f_fin, c.f_entrega, c.f_inicio) >= $1::date`,
      [desde, hasta]
    ),
    tickets(campus, `c.estado IN ('Ingresado a PS', 'Por Ejecutar') AND c.f_inicio IS NULL AND c.f_fin IS NULL`),
    registros<Contratista>(campus, "contratista"),
    registros<Permiso>(campus, "permiso"),
    sql`SELECT proveedor, COUNT(*)::int AS n, MAX(f_reg)::text AS ultimo FROM correctivos
        WHERE eliminado_en IS NULL AND campus = ${campus} AND proveedor IS NOT NULL AND BTRIM(proveedor) <> '' AND f_reg >= current_date - interval '2 years'
        GROUP BY proveedor ORDER BY COUNT(*) DESC LIMIT 400`,
  ]);
  const ids = new Set([...enObra, ...porProgramar].map((t) => t.id));
  return NextResponse.json(
    {
      data: {
        hoy, desde, hasta,
        enObra: enObra.filter((t) => rangoTrabajo(t)),
        porProgramar: porProgramar.slice(-200),
        contratistas,
        permisos: permisos.filter((p) => ids.has(p.datos.correctivo_id)),
        proveedores,
      },
    },
    { headers: sinCache }
  );
}

async function gastoDelAnio(campus: string, anio: number): Promise<GastoCuenta[]> {
  const ini = `${anio}-01-01`;
  const fin = `${anio + 1}-01-01`;
  return (await sql`
    SELECT COALESCE(NULLIF(BTRIM(cuenta), ''), 'Sin cuenta') AS cuenta,
           EXTRACT(MONTH FROM COALESCE(f_oc, f_reg))::int AS mes,
           COALESCE(SUM(monto) FILTER (WHERE estado <> 'Finalizado'), 0)::float AS comprometido,
           COALESCE(SUM(monto) FILTER (WHERE estado = 'Finalizado'), 0)::float AS ejecutado,
           COUNT(*)::int AS n
    FROM correctivos
    WHERE eliminado_en IS NULL AND campus = ${campus} AND monto IS NOT NULL
      AND COALESCE(f_oc, f_reg) >= ${ini}::date AND COALESCE(f_oc, f_reg) < ${fin}::date
    GROUP BY 1, 2 ORDER BY 1, 2
  `) as GastoCuenta[];
}

async function verPresupuesto(req: NextRequest, hoy: string, campus: string) {
  const anio = Number(req.nextUrl.searchParams.get("anio")) || Number(hoy.slice(0, 4));
  if (anio < 2000 || anio > 2100) return err("Año inválido");
  const [lineas, gasto, materiales, anios] = await Promise.all([
    registros<LineaPresupuesto>(campus, "presupuesto", "(datos->>'anio')::int = $2", [anio]),
    gastoDelAnio(campus, anio),
    sql`SELECT EXTRACT(MONTH FROM (creado_en AT TIME ZONE 'America/Lima'))::int AS mes, COUNT(*)::int AS n,
               COALESCE(SUM(total_sin_igv), 0)::float AS total
        FROM solicitudes_materiales
        WHERE campus = ${campus} AND EXTRACT(YEAR FROM (creado_en AT TIME ZONE 'America/Lima')) = ${anio} AND estado <> 'Anulada'
        GROUP BY 1 ORDER BY 1`.catch(() => []),
    sql`SELECT DISTINCT EXTRACT(YEAR FROM COALESCE(f_oc, f_reg))::int AS a FROM correctivos
        WHERE eliminado_en IS NULL AND campus = ${campus} AND COALESCE(f_oc, f_reg) IS NOT NULL ORDER BY 1 DESC LIMIT 10`,
  ]);
  return NextResponse.json(
    { data: { hoy, anio, lineas, gasto, materiales, anios: (anios as { a: number }[]).map((x) => x.a) } },
    { headers: sinCache }
  );
}

async function verInforme(req: NextRequest, hoy: string, campus: string): Promise<NextResponse> {
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.nextUrl.searchParams.get("mes") ?? "")
    ? req.nextUrl.searchParams.get("mes")!
    : hoy.slice(0, 7);
  const ini = `${mes}-01`;
  const fin = sumarMeses(ini, 1);
  const anio = Number(mes.slice(0, 4));
  const plazo = ESTADOS_CON_PLAZO.join("|");
  const anioIni = `${anio}-01-01`;
  const [tot, porEstado, antiguos, porCuenta, provs, anual, pres, mats, gar, prev, reps, contr, enObra, inv, nota, sla, aten, sist, lugares, top, inventario] = await Promise.all([
    sql`SELECT
          COUNT(*) FILTER (WHERE f_reg >= ${ini}::date AND f_reg < ${fin}::date)::int AS creados,
          COUNT(*) FILTER (WHERE estado = 'Finalizado' AND f_fin >= ${ini}::date AND f_fin < ${fin}::date)::int AS finalizados,
          COUNT(*) FILTER (WHERE estado <> 'Finalizado')::int AS abiertos,
          COUNT(*) FILTER (WHERE estado = ANY(string_to_array(${plazo}, '|'))
                           AND COALESCE(estado_desde, f_reg::timestamptz, updated_at) < now() - make_interval(days => ${DIAS_ATRASO}::int))::int AS atrasados
        FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus}`,
    sql`SELECT estado, COUNT(*)::int AS n FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus} AND estado <> 'Finalizado' GROUP BY estado ORDER BY 2 DESC`,
    sql`SELECT id, refer, LEFT(descripcion, 140) AS descripcion, estado, proveedor,
               (current_date - COALESCE(f_reg, created_at::date))::int AS dias
        FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus} AND estado <> 'Finalizado' ORDER BY dias DESC NULLS LAST LIMIT 10`,
    sql`SELECT COALESCE(NULLIF(BTRIM(cuenta), ''), 'Sin cuenta') AS cuenta, SUM(monto)::float AS monto FROM correctivos
        WHERE eliminado_en IS NULL AND campus = ${campus} AND monto IS NOT NULL AND COALESCE(f_oc, f_reg) >= ${ini}::date AND COALESCE(f_oc, f_reg) < ${fin}::date
        GROUP BY 1 ORDER BY 2 DESC`,
    sql`SELECT proveedor, SUM(monto)::float AS monto, COUNT(*)::int AS n FROM correctivos
        WHERE eliminado_en IS NULL AND campus = ${campus} AND monto IS NOT NULL AND proveedor IS NOT NULL
          AND COALESCE(f_oc, f_reg) >= ${ini}::date AND COALESCE(f_oc, f_reg) < ${fin}::date
        GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,
    sql`SELECT COALESCE(SUM(monto), 0)::float AS monto FROM correctivos
        WHERE eliminado_en IS NULL AND campus = ${campus} AND COALESCE(f_oc, f_reg) >= ${`${anio}-01-01`}::date AND COALESCE(f_oc, f_reg) < ${fin}::date`,
    sql`SELECT COALESCE(SUM((datos->>'monto')::numeric), 0)::float AS monto FROM gestion_registros
        WHERE tipo = 'presupuesto' AND campus = ${campus} AND (datos->>'anio')::int = ${anio}`,
    sql`SELECT COUNT(*)::int AS n, COALESCE(SUM(total_sin_igv), 0)::float AS total FROM solicitudes_materiales
        WHERE campus = ${campus} AND (creado_en AT TIME ZONE 'America/Lima')::date >= ${ini}::date AND (creado_en AT TIME ZONE 'America/Lima')::date < ${fin}::date
          AND estado <> 'Anulada'`.catch(() => [{ n: 0, total: 0 }]),
    garantias(campus, hoy),
    registros<Preventivo>(campus, "preventivo"),
    registros<Reporte>(campus, "reporte", "creado_en >= now() - interval '2 years'"),
    registros<Contratista>(campus, "contratista"),
    tickets(campus, `COALESCE(c.f_inicio, c.f_fin, c.f_entrega) < $2::date AND COALESCE(c.f_fin, c.f_entrega, c.f_inicio) >= $1::date`, [ini, fin]),
    sql`SELECT datos FROM inventario_kpi_mensual WHERE campus = ${campus} AND mes <= ${mes} ORDER BY mes DESC LIMIT 1`,
    registros<{ mes: string; nota: string }>(campus, "informe_nota", "clave = $2", [mes]),
    // SLA cotización → OC (días hábiles) de las OC emitidas en el mes; y los que hoy esperan OC fuera de la meta.
    sql.query(
      `WITH t AS (
         SELECT CASE WHEN f_oc >= f_coti THEN ${SQL_DIAS_HABILES("f_coti", "f_oc")} END AS dias
         FROM correctivos
         WHERE eliminado_en IS NULL AND ${condCampus(campus)} AND f_coti IS NOT NULL AND f_oc >= $1::date AND f_oc < $2::date
       )
       SELECT COUNT(dias)::int AS n, ROUND(AVG(dias), 1)::float AS promedio, COUNT(*) FILTER (WHERE dias <= $3)::int AS en_meta,
              (SELECT COUNT(*)::int FROM correctivos
               WHERE eliminado_en IS NULL AND ${condCampus(campus)} AND f_coti IS NOT NULL AND f_oc IS NULL
                 AND COALESCE(BTRIM(n_oc), '') = '' AND COALESCE(estado, '') = ANY($4::text[])
                 AND ${SQL_DIAS_HABILES("f_coti", "(now() AT TIME ZONE 'America/Lima')::date")} > $3) AS fuera
       FROM t`,
      [ini, fin, SLA_COTI_OC_DIAS, ESTADOS_SIN_OC]
    ),
    // Tiempo de atención (registro → fin, días calendario) de lo finalizado en el mes y en el mes anterior.
    sql`SELECT (f_fin >= ${ini}::date) AS actual, ROUND(AVG(f_fin - f_reg), 1)::float AS promedio, COUNT(*)::int AS n,
               PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY f_fin - f_reg)::float AS mediana
        FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus} AND estado = 'Finalizado' AND f_reg IS NOT NULL
          AND f_fin >= f_reg AND f_fin >= ${sumarMeses(ini, -1)}::date AND f_fin < ${fin}::date
        GROUP BY 1`,
    sql`SELECT COALESCE(NULLIF(BTRIM(tipo_trab), ''), 'Sin sistema') AS sistema, COUNT(*)::int AS n,
               COALESCE(SUM(monto) FILTER (WHERE COALESCE(f_oc, f_reg) >= ${ini}::date), 0)::float AS mes, COALESCE(SUM(monto), 0)::float AS anio
        FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus} AND COALESCE(f_oc, f_reg) >= ${anioIni}::date AND COALESCE(f_oc, f_reg) < ${fin}::date
        GROUP BY 1 ORDER BY anio DESC LIMIT 12`,
    sql`SELECT COALESCE(lugar, '') || ' ' || COALESCE(area, '') || ' ' || LEFT(descripcion, 200) AS texto, COALESCE(monto, 0)::float AS monto
        FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus} AND COALESCE(f_oc, f_reg) >= ${anioIni}::date AND COALESCE(f_oc, f_reg) < ${fin}::date`,
    sql`SELECT ec.codigo, COUNT(*)::int AS n, COALESCE(SUM(c.monto), 0)::float AS monto
        FROM equipo_correctivos ec JOIN correctivos c ON c.id = ec.correctivo_id AND c.eliminado_en IS NULL AND c.campus = ${campus}
        WHERE COALESCE(c.f_reg, c.created_at::date) >= ${sumarMeses(fin, -12)}::date AND COALESCE(c.f_reg, c.created_at::date) < ${fin}::date
        GROUP BY 1 ORDER BY n DESC, monto DESC LIMIT 10`.catch(() => []),
    sql`SELECT jsonb_agg(jsonb_build_object('codigo', e->>'codigo', 'nombre', e->>'nombre', 'ubicacion', e->>'ubicacion', 'pabellon', e->>'pabellon',
               'piso', e->>'piso', 'excedidos', e->>'meses_excedidos', 'precio', e->>'precio'))::text AS lista
        FROM jsonb_array_elements((SELECT datos->'equipos' FROM inventario_equipos WHERE campus = ${campus} ORDER BY id DESC LIMIT 1)) e`.catch(() => []),
  ]);
  const atRows = aten as { actual: boolean; promedio: number | null; n: number; mediana: number | null }[];
  const atAct = atRows.find((r) => r.actual);
  const pabs = new Map<string, { anio: number; n: number }>();
  for (const l of lugares as { texto: string; monto: number }[]) {
    const p = /PAB(?:ELL[OÓ]N|\.)?\s*([A-C])\b/i.exec(l.texto)?.[1]?.toUpperCase();
    const k = p ? `Pabellón ${p}` : "Sin pabellón";
    const x = pabs.get(k) ?? { anio: 0, n: 0 };
    x.anio += l.monto;
    x.n++;
    pabs.set(k, x);
  }
  type EqInv = { codigo: string; nombre: string; ubicacion: string; pabellon: string; piso: string; excedidos: string | null; precio: string | null };
  const eqInv = new Map<string, EqInv>();
  try {
    for (const e of JSON.parse((inventario as { lista: string | null }[])[0]?.lista ?? "[]") as EqInv[]) eqInv.set(e.codigo, e);
  } catch {
    /* sin inventario */
  }
  const t0 = tot[0] as { creados: number; finalizados: number; abiertos: number; atrasados: number };
  const vigentes = gar.todas.filter((g) => g.dias >= 0);
  const activos = prev.filter((p) => p.datos.activo !== false);
  const reportesMes = reps.filter((r) => toDateOnly((r as unknown as { creado_en: string }).creado_en) >= ini && toDateOnly((r as unknown as { creado_en: string }).creado_en) < fin);
  const porCat = new Map<string, number>();
  for (const r of reportesMes) porCat.set(r.datos.categoria, (porCat.get(r.datos.categoria) ?? 0) + 1);
  const docs = new Map(contr.map((c) => [claveTexto(c.datos.proveedor), c.datos]));
  const provMes = [...new Set(enObra.map((t) => t.proveedor).filter((p): p is string => !!p))];
  const informe: InformeMes = {
    mes,
    generado: new Date().toISOString(),
    tickets: { ...t0, porEstado: porEstado as { estado: string; n: number }[], antiguos: antiguos as InformeMes["tickets"]["antiguos"] },
    gasto: {
      mes: (porCuenta as { monto: number }[]).reduce((s, x) => s + (x.monto ?? 0), 0),
      anio: (anual[0] as { monto: number }).monto,
      presupuestoAnio: (pres[0] as { monto: number }).monto,
      porCuenta: porCuenta as { cuenta: string; monto: number }[],
      proveedores: provs as { proveedor: string; monto: number; n: number }[],
      materiales: (mats as { n: number; total: number }[])[0] ?? { n: 0, total: 0 },
    },
    sla: (() => {
      const x = (sla as unknown as { n: number; promedio: number | null; en_meta: number; fuera: number }[])[0];
      return { meta: SLA_COTI_OC_DIAS, n: x?.n ?? 0, promedio: x?.promedio ?? null, enMeta: x?.en_meta ?? 0, fuera: x?.fuera ?? 0 };
    })(),
    garantias: {
      vigentes: vigentes.length,
      porVencer: vigentes.filter((g) => g.dias <= 30).slice(0, 10).map((g) => ({ refer: g.t.refer, descripcion: g.t.descripcion.slice(0, 120), proveedor: g.t.proveedor, hasta: g.hasta })),
      posiblesReclamos: vigentes.filter((g) => g.posibles.length > 0).length,
    },
    preventivos: {
      total: activos.length,
      realizados: activos.flatMap((p) => p.datos.historial.filter((h) => h.fecha >= ini && h.fecha < fin).map((h) => ({ servicio: p.datos.servicio, fecha: h.fecha }))),
      vencidos: activos.filter((p) => semaforo(proximoPreventivo(p.datos), hoy) === "vencido" || !p.datos.ultimo).map((p) => ({ servicio: p.datos.servicio, proximo: proximoPreventivo(p.datos) })),
      proximos: activos
        .map((p) => ({ servicio: p.datos.servicio, proximo: proximoPreventivo(p.datos) }))
        .filter((p): p is { servicio: string; proximo: string } => !!p.proximo && semaforo(p.proximo, hoy) === "por_vencer"),
    },
    reportes: {
      recibidos: reportesMes.length,
      pendientes: reps.filter((r) => r.datos.estado === "Nuevo" || r.datos.estado === "En atención").length,
      porCategoria: [...porCat].map(([categoria, n]) => ({ categoria, n })).sort((a, b) => b.n - a.n),
    },
    contratistas: {
      conAlertas: provMes
        .map((p) => ({ proveedor: p, alertas: alertasContratista(docs.get(claveTexto(p)), hoy).filter((a) => a.grave).map((a) => a.texto) }))
        .filter((x) => x.alertas.length > 0),
    },
    inventario: ((inv[0] as { datos?: Record<string, number> } | undefined)?.datos) ?? null,
    indicadores: {
      atencion: { n: atAct?.n ?? 0, promedio: atAct?.promedio ?? null, mediana: atAct?.mediana ?? null, anterior: atRows.find((r) => !r.actual)?.promedio ?? null },
      porSistema: sist as { sistema: string; mes: number; anio: number; n: number }[],
      porPabellon: [...pabs].map(([pabellon, x]) => ({ pabellon, ...x })).sort((a, b) => b.anio - a.anio),
      equipos: (top as { codigo: string; n: number; monto: number }[]).map((t) => {
        const e = eqInv.get(t.codigo);
        const vidaSuperada = Number(e?.excedidos ?? 0) > 0;
        return {
          codigo: t.codigo, n: t.n, monto: t.monto, vidaSuperada,
          nombre: e?.nombre ?? "", ubicacion: [e?.pabellon, e?.piso, e?.ubicacion].filter(Boolean).join(" · "),
          recomendacion: recomendacionEquipo(t.n, t.monto, vidaSuperada, e?.precio ? Number(e.precio) : null),
        };
      }),
    },
    nota: nota[0]?.datos.nota ?? "",
  };
  return NextResponse.json({ data: informe }, { headers: sinCache });
}

/**
 * GET /api/gestion/campana?m=preventivos,seguridad,contratos,presupuesto&anio=AAAA → los avisos de la campana en UNA
 * sola petición (antes eran 4, una tras otra: 4 arranques en frío y 4 validaciones de sesión). Cada módulo se arma
 * igual que su propia ruta (?avisos=1; presupuesto con ?anio) y solo si el usuario tiene acceso a esa página.
 */
async function campana(req: NextRequest): Promise<NextResponse> {
  const acceso = await exigirSesion();
  if (acceso.error) return acceso.error;
  const sp = req.nextUrl.searchParams;
  const pedidos: string[] = (sp.get("m") ?? "").split(",")
    .filter((m, i, a) => a.indexOf(m) === i && ["preventivos", "seguridad", "contratos", "presupuesto"].includes(m));
  const anio = /^\d{4}$/.test(sp.get("anio") ?? "") ? sp.get("anio") : hoyLima().slice(0, 4);
  const data: Record<string, unknown> = {};
  await Promise.all(
    pedidos.map(async (m) => {
      if (!puedeVerRuta(acceso.user.rol, acceso.user.paginas ?? null, `/api/gestion/${m}`)) return;
      const u = new URL(req.url);
      u.pathname = `/api/gestion/${m}`;
      u.search = m === "presupuesto" ? `?anio=${anio}` : "?avisos=1";
      try {
        const r = await getBase(new NextRequest(u, { headers: req.headers }), { params: Promise.resolve({ modulo: m }) });
        if (r.status === 200) data[m] = await r.json();
      } catch (e) {
        console.error("campana", m, e);
      }
    })
  );
  return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(req: NextRequest, ctx: Params) {
  return conEtag(req, await getBase(req, ctx));
}

async function getBase(req: NextRequest, { params }: Params) {
  const { modulo } = await params;
  if (modulo === "campana") return await campana(req);
  if (!MODULOS.includes(modulo)) return err("No encontrado", 404);
  const acceso = await exigirSesion();
  if (acceso.error) return acceso.error;
  try {
    await ensureSchema();
    const hoy = hoyLima();
    const campus = acceso.user.campus; // cada campus ve solo sus datos
    switch (modulo) {
      case "garantias":
        return await verGarantias(req, hoy, campus);
      case "agenda":
        return await verAgenda(req, hoy, campus);
      case "presupuesto":
        return await verPresupuesto(req, hoy, campus);
      case "preventivos": {
        const preventivos = await registros<Preventivo>(campus, "preventivo");
        // ?avisos=1 (campana): solo lo necesario para calcular vencimientos, sin historial ni notas.
        if (req.nextUrl.searchParams.get("avisos") === "1") {
          const lite = preventivos.filter((r) => r.datos.activo !== false && r.datos.ultimo).map((r) => ({
            id: r.id,
            datos: { servicio: r.datos.servicio, ultimo: r.datos.ultimo, frecuencia_meses: r.datos.frecuencia_meses, activo: r.datos.activo, itse: r.datos.itse, programado: r.datos.programado ?? null },
          }));
          return NextResponse.json({ data: { hoy, preventivos: lite } }, { headers: sinCache });
        }
        return NextResponse.json({ data: { hoy, preventivos } }, { headers: sinCache });
      }
      case "plan": {
        const desde = `${Number(hoy.slice(0, 4)) - 2}-01-01`;
        const [planes, ejecuciones] = await Promise.all([
          registros<PlanPreventivo>(campus, "plan_prev"),
          registros<EjecucionPreventivo>(campus, "plan_ejec", "datos->>'fecha' >= $2", [desde]),
        ]);
        return NextResponse.json({ data: { hoy, planes, ejecuciones } }, { headers: sinCache });
      }
      case "planos": {
        const archivo = req.nextUrl.searchParams.get("archivo");
        if (archivo) return await verArchivoPlano(entero(archivo, 1, 1e9), campus, req.nextUrl.searchParams.get("descargar") === "1");
        const [planos, archivos] = await Promise.all([
          registros(campus, "plano"),
          sql`SELECT id, plano_id, clase, nombre, tamano, subido_por, creado_en FROM planos_archivos
              WHERE campus = ${campus} AND completo AND clase NOT IN ('ticket', 'lectura')
                AND plano_id IN (SELECT id FROM gestion_registros WHERE tipo = 'plano') ORDER BY id`,
        ]);
        return NextResponse.json({ data: { hoy, planos, archivos } }, { headers: sinCache });
      }
      case "seguridad": {
        // PDF del certificado ITSE: se abre por esta página (quien ve Seguridad no necesita acceso a Planos).
        const archivoCert = req.nextUrl.searchParams.get("archivo");
        if (archivoCert) {
          const id = entero(archivoCert, 1, 1e9);
          const es = await sql`SELECT 1 FROM planos_archivos a JOIN gestion_registros r ON r.id = a.plano_id
                               WHERE a.id = ${id} AND a.campus = ${campus} AND r.tipo = 'cert_itse'`;
          if (!es.length) return err("No encontrado", 404);
          return await verArchivoPlano(id, campus, req.nextUrl.searchParams.get("descargar") === "1");
        }
        // ?avisos=1 (campana): solo las observaciones pendientes con el plazo vencido, sin el plano.
        if (req.nextUrl.searchParams.get("avisos") === "1") {
          const obs = (await registros<ObservacionItse>(campus, "obs_itse"))
            .filter((r) => r.datos.estado !== "Levantada" && r.datos.limite && r.datos.limite < hoy)
            .map((r) => ({ id: r.id, datos: { titulo: r.datos.titulo, limite: r.datos.limite, responsable: r.datos.responsable ?? "", estado: r.datos.estado } }));
          const c = (await registros<CertificadoItse>(campus, "cert_itse")).at(-1)?.datos ?? null;
          const cert = c ? { numero: c.numero, renovacion: c.renovacion, caducidad: c.caducidad } : null;
          return NextResponse.json({ data: { hoy, observaciones: obs, cert } }, { headers: sinCache });
        }
        const [observaciones, planos, preventivos, certs0] = await Promise.all([
          registros<ObservacionItse>(campus, "obs_itse"),
          registros<PlanoSeguridad>(campus, "plano_seguridad"),
          registros<Preventivo>(campus, "preventivo"),
          registros<CertificadoItse>(campus, "cert_itse"),
        ]);
        // San Isidro arranca con su certificado ITSE N° 0302-2026 ya registrado (se puede editar o borrar).
        let certs = certs0;
        if (!certs.length && campus === CAMPUS_PRINCIPAL) {
          await sql`
            INSERT INTO gestion_registros (tipo, campus, clave, datos, usuario)
            VALUES ('cert_itse', ${campus}, 'vigente', ${JSON.stringify(CERT_ITSE_SAN_ISIDRO)}::jsonb, 'sistema')
            ON CONFLICT (campus, tipo, clave) WHERE clave IS NOT NULL DO NOTHING
          `;
          certs = await registros<CertificadoItse>(campus, "cert_itse");
        }
        const cert = certs.at(-1) ?? null;
        // Checklist de control de acceso: San Isidro arranca con el del 10/07/2026 (una sola vez: marca «acceso_semilla»).
        if (campus === CAMPUS_PRINCIPAL) {
          const marca = (await sql`
            INSERT INTO gestion_registros (tipo, campus, clave, datos, usuario)
            VALUES ('acceso_semilla', ${campus}, 'checklist', '{}'::jsonb, 'sistema')
            ON CONFLICT (campus, tipo, clave) WHERE clave IS NOT NULL DO NOTHING RETURNING id
          `) as { id: number }[];
          if (marca.length) {
            await sql`
              INSERT INTO gestion_registros (tipo, campus, clave, datos, usuario)
              VALUES ('acceso', ${campus}, 'checklist', ${JSON.stringify(CHECKLIST_ACCESO_SAN_ISIDRO)}::jsonb, 'sistema')
              ON CONFLICT (campus, tipo, clave) WHERE clave IS NOT NULL DO NOTHING
            `;
          }
        }
        const acceso = (await registros<ChecklistAcceso>(campus, "acceso")).at(-1) ?? null;
        const certArchivos = cert
          ? await sql`SELECT id, plano_id, clase, nombre, tamano, subido_por, creado_en FROM planos_archivos
                      WHERE campus = ${campus} AND plano_id = ${cert.id} AND completo AND clase NOT IN ('ticket', 'lectura', 'miniatura') ORDER BY id`
          : [];
        return NextResponse.json(
          { data: { hoy, observaciones, plano: planos.at(-1) ?? null, itse: preventivos.filter((p) => p.datos.itse && p.datos.activo !== false), cert, certArchivos, acceso } },
          { headers: sinCache }
        );
      }
      case "contratos": {
        // PDF de un contrato: se abre por esta página (quien ve Contratos no necesita acceso a Planos).
        const archivo = req.nextUrl.searchParams.get("archivo");
        if (archivo) {
          const id = entero(archivo, 1, 1e9);
          const es = await sql`SELECT 1 FROM planos_archivos a JOIN gestion_registros r ON r.id = a.plano_id
                               WHERE a.id = ${id} AND a.campus = ${campus} AND r.tipo = 'contrato'`;
          if (!es.length) return err("No encontrado", 404);
          return await verArchivoPlano(id, campus, req.nextUrl.searchParams.get("descargar") === "1");
        }
        let contratos = await registros<Contrato>(campus, "contrato");
        if (req.nextUrl.searchParams.get("avisos") === "1") {
          const lite = contratos.map((r) => ({ id: r.id, datos: { numero: r.datos.numero, proveedor: r.datos.proveedor, servicio: r.datos.servicio, inicio: r.datos.inicio, fin: r.datos.fin } }));
          // Seguimiento: garantías y entregables, e incidencias abiertas (la campana avisa de las vencidas).
          const obligaciones = (await registros<CtObligacion>(campus, "ct_obligacion")).map((r) => ({ id: r.id, datos: r.datos }));
          const incidencias = (await registros<CtIncidencia>(campus, "ct_incidencia", "datos->>'estado' = 'abierta'")).map((r) => ({ id: r.id, datos: r.datos }));
          return NextResponse.json({ data: { hoy, contratos: lite, obligaciones, incidencias } }, { headers: sinCache });
        }
        // San Isidro arranca con el contrato de climatización ID 23264 (HV Comercial) y el de técnicos in house de
        // Sodexo ya registrados. Cada uno se siembra una sola vez (marca «contrato_semilla»): si se borra, no vuelve.
        if (campus === CAMPUS_PRINCIPAL) {
          for (const [clave, base] of [["id-23264", CONTRATO_HV_COMERCIAL], ["id-sd-sodexo", CONTRATO_SODEXO_SD]] as const) {
            const marca = (await sql`
              INSERT INTO gestion_registros (tipo, campus, clave, datos, usuario)
              VALUES ('contrato_semilla', ${campus}, ${clave}, '{}'::jsonb, 'sistema')
              ON CONFLICT (campus, tipo, clave) WHERE clave IS NOT NULL DO NOTHING RETURNING id
            `) as { id: number }[];
            if (marca.length && !contratos.some((r) => r.datos.numero === base.numero)) {
              await sql`INSERT INTO gestion_registros (tipo, campus, datos, usuario) VALUES ('contrato', ${campus}, ${JSON.stringify(base)}::jsonb, 'sistema')`;
              contratos = await registros<Contrato>(campus, "contrato");
            }
          }
        }
        // El contrato HVC sembrado antes de cargar la hoja de ruta: se le agregan los artículos y las fechas de PeopleSoft
        // (solo si aún no los tiene; las tarifas no se editan desde el formulario).
        const sinPs = contratos.find((r) => r.datos.numero === CONTRATO_HV_COMERCIAL.numero && !r.datos.peoplesoft);
        if (sinPs) {
          const d = sinPs.datos;
          const nuevo: Contrato = {
            ...d,
            inicio: d.inicio === "2026-04-07" ? CONTRATO_HV_COMERCIAL.inicio : d.inicio,
            fin: d.fin === "2028-04-07" ? CONTRATO_HV_COMERCIAL.fin : d.fin,
            notas: d.notas === SEMILLA_NOTAS_HVC ? CONTRATO_HV_COMERCIAL.notas : d.notas,
            tarifas_correctivo: CONTRATO_HV_COMERCIAL.tarifas_correctivo,
            peoplesoft: CONTRATO_HV_COMERCIAL.peoplesoft,
          };
          await sql`UPDATE gestion_registros SET datos = ${JSON.stringify(nuevo)}::jsonb, actualizado_en = now() WHERE id = ${sinPs.id} AND tipo = 'contrato'`;
          contratos = await registros<Contrato>(campus, "contrato");
        }
        // Seguimiento de los contratos sembrados: la lista base de garantías, documentos y entregables se carga una sola vez.
        for (const hvc of contratos.filter((r) => r.datos.numero === CONTRATO_HV_COMERCIAL.numero || r.datos.numero === CONTRATO_SODEXO_SD.numero)) {
          const marca = (await sql`
            INSERT INTO gestion_registros (tipo, campus, clave, datos, usuario)
            VALUES ('ct_semilla', ${campus}, ${String(hvc.id)}, '{}'::jsonb, 'sistema')
            ON CONFLICT (campus, tipo, clave) WHERE clave IS NOT NULL DO NOTHING RETURNING id
          `) as { id: number }[];
          if (marca.length) {
            for (const o of obligacionesBase(hvc.datos)) {
              await sql`INSERT INTO gestion_registros (tipo, campus, datos, usuario) VALUES ('ct_obligacion', ${campus}, ${JSON.stringify({ ...o, contrato_id: hvc.id })}::jsonb, 'sistema')`;
            }
          }
        }
        const archivos = contratos.length
          ? await sql`SELECT id, plano_id, clase, nombre, tamano, subido_por, creado_en FROM planos_archivos
                      WHERE campus = ${campus} AND completo AND clase NOT IN ('ticket', 'lectura', 'miniatura')
                        AND plano_id = ANY(${contratos.map((r) => r.id)}::int[]) ORDER BY id`
          : [];
        const seguimiento = {
          obligaciones: await registros<CtObligacion>(campus, "ct_obligacion"),
          incidencias: await registros<CtIncidencia>(campus, "ct_incidencia"),
          periodos: await registros<CtPeriodo>(campus, "ct_periodo"),
          consumos: await registros<CtConsumo>(campus, "ct_consumo"),
        };
        return NextResponse.json({ data: { hoy, contratos, archivos, seguimiento } }, { headers: sinCache });
      }
      case "reportes": {
        const reps = await sql`
          SELECT r.id, r.datos, r.usuario, r.actualizado_en, r.creado_en,
                 (SELECT MIN(f.id) FROM materiales_fotos f WHERE f.clave = 'reporte:' || r.id) AS foto_id
          FROM gestion_registros r WHERE r.tipo = 'reporte' AND r.campus = ${campus} ORDER BY r.id DESC LIMIT 500`;
        return NextResponse.json({ data: { hoy, reportes: reps } }, { headers: sinCache });
      }
      default:
        return await verInforme(req, hoy, campus);
    }
  } catch (e) {
    console.error(e);
    return err("No se pudieron leer los datos", 500);
  }
}

// ───────── escritura ─────────

const texto = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const fechaValida = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
};
/** Solo enlaces http(s): nada de "javascript:". */
const enlace = (v: unknown) => {
  const s = texto(v, 600);
  return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : "";
};
const entero = (v: unknown, min: number, max: number): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const monto = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v) * 100) / 100;
  return Number.isFinite(n) && n >= 0 && n <= 1e10 ? n : null;
};

type Validado = { clave: string | null; datos: Record<string, unknown> } | { error: string };

/** Valida los datos de cada tipo de registro y arma su clave única (si la tiene). */
function validar(tipo: string, d: Record<string, unknown>, previo: Record<string, unknown> | null): Validado {
  switch (tipo) {
    case "garantia": {
      const id = entero(d.correctivo_id, 1, 1e9);
      if (!id) return { error: "Falta el ticket" };
      const meses = d.meses === null || d.meses === "" || d.meses === undefined ? null : entero(d.meses, 1, 240);
      if (d.meses && meses === null) return { error: "Los meses de garantía deben ser un número entre 1 y 240" };
      const r = d.reclamo as Record<string, unknown> | null | undefined;
      const reclamo =
        r && (ESTADOS_RECLAMO as readonly string[]).includes(String(r.estado))
          ? { estado: String(r.estado), fecha: fechaValida(r.fecha) ?? hoyLima(), nota: texto(r.nota, 500) }
          : null;
      return { clave: String(id), datos: { correctivo_id: id, meses, nota: texto(d.nota, 500), reclamo } };
    }
    case "permiso": {
      const id = entero(d.correctivo_id, 1, 1e9);
      if (!id) return { error: "Falta el ticket" };
      const riesgos = Array.isArray(d.riesgos) ? d.riesgos.map(String).filter((x) => (RIESGOS as readonly string[]).includes(x)) : [];
      const estado = (ESTADOS_PERMISO as readonly string[]).includes(String(d.estado)) ? String(d.estado) : "Pendiente";
      return { clave: String(id), datos: { correctivo_id: id, riesgos: [...new Set(riesgos)], estado, numero: texto(d.numero, 60), nota: texto(d.nota, 500) } };
    }
    case "contratista": {
      const proveedor = texto(d.proveedor, 200);
      if (!proveedor) return { error: "Falta el nombre del contratista" };
      const documentos = (Array.isArray(d.documentos) ? d.documentos : []).slice(0, 30).map((x: Record<string, unknown>) => ({
        tipo: (DOCUMENTOS_CONTRATISTA as readonly string[]).includes(String(x?.tipo)) ? String(x.tipo) : texto(x?.tipo, 80) || "Otro",
        vence: fechaValida(x?.vence),
        enlace: enlace(x?.enlace),
      }));
      const personal = (Array.isArray(d.personal) ? d.personal : []).slice(0, 200)
        .map((x: Record<string, unknown>) => ({ nombre: texto(x?.nombre, 120), cargo: texto(x?.cargo, 80) }))
        .filter((x) => x.nombre);
      return { clave: claveTexto(proveedor), datos: { proveedor, documentos, personal, contacto: texto(d.contacto, 200), notas: texto(d.notas, 1000) } };
    }
    case "presupuesto": {
      const anio = entero(d.anio, 2000, 2100);
      const cuenta = texto(d.cuenta, 120);
      const m = monto(d.monto);
      if (!anio || !cuenta || m === null) return { error: "Indica el año, la cuenta y un monto válido" };
      return { clave: `${anio}|${claveTexto(cuenta)}`, datos: { anio, cuenta, monto: m, nota: texto(d.nota, 300) } };
    }
    case "preventivo": {
      const servicio = texto(d.servicio, 200);
      const frecuencia = entero(d.frecuencia_meses, 1, 120);
      if (!servicio || !frecuencia) return { error: "Indica el servicio y su frecuencia en meses (1 a 120)" };
      return {
        clave: null,
        datos: {
          servicio, categoria: texto(d.categoria, 80) || "Otro", proveedor: texto(d.proveedor, 200), frecuencia_meses: frecuencia,
          ultimo: fechaValida(d.ultimo), ubicacion: texto(d.ubicacion, 200), itse: d.itse === true, contrato: texto(d.contrato, 80),
          monto: monto(d.monto), enlace: enlace(d.enlace), notas: texto(d.notas, 1000), activo: d.activo !== false,
          // Fecha programada para la próxima visita (orden de trabajo preventiva).
          programado: fechaValida(d.programado),
          // El historial solo crece con "Registrar realizado": no se reemplaza desde el formulario.
          historial: Array.isArray(previo?.historial) ? previo!.historial : [],
        },
      };
    }
    case "reporte": {
      if (!previo) return { error: "Los reportes llegan solo desde el formulario público" };
      const estado = (ESTADOS_REPORTE as readonly string[]).includes(String(d.estado)) ? String(d.estado) : String(previo.estado);
      return { clave: null, datos: { ...previo, estado, nota: texto(d.nota, 1000), ticket_texto: texto(d.ticket_texto, 50) } };
    }
    case "cert_itse": {
      const numero = texto(d.numero, 80);
      if (!numero) return { error: "Falta el número del certificado" };
      const num = (x: unknown, max: number) => { const n = Number(x); return x === null || x === "" || !Number.isFinite(n) || n < 0 || n > max ? null : Math.round(n * 100) / 100; };
      return {
        clave: "vigente",
        datos: {
          numero, nivel: texto(d.nivel, 60), resolucion: texto(d.resolucion, 120), expediente: texto(d.expediente, 80),
          expedicion: fechaValida(d.expedicion), renovacion: fechaValida(d.renovacion), caducidad: fechaValida(d.caducidad),
          aforo: num(d.aforo, 100000), area_ocupada: num(d.area_ocupada, 1e7), area_techada: num(d.area_techada, 1e7),
          giro: texto(d.giro, 200), direccion: texto(d.direccion, 200), diligencia: fechaValida(d.diligencia),
          licencia: texto(d.licencia, 80), licencia_fecha: fechaValida(d.licencia_fecha), notas: texto(d.notas, 2000),
        },
      };
    }
    case "acceso": {
      // Checklist completo de control de acceso (se reemplaza en cada revisión o al editar un dispositivo).
      const lista = Array.isArray(d.dispositivos) ? d.dispositivos.slice(0, 2000) : [];
      if (!lista.length) return { error: "El checklist no tiene dispositivos" };
      const t = (x: unknown, n: number) => texto(x, n);
      const chq = (x: unknown) => (["SÍ", "NO", "N/A"].includes(String(x)) ? String(x) : "");
      return {
        clave: "checklist",
        datos: {
          local: texto(d.local, 120), archivo: texto(d.archivo, 200), cargado: fechaValida(d.cargado) ?? hoyLima(),
          dispositivos: lista.filter((x: unknown) => x && typeof x === "object").map((x: Record<string, unknown>, i: number) => ({
            item: entero(x.item, 1, 1e6) || i + 1, cant: entero(x.cant, 1, 1e4) || 1, parte: t(x.parte, 60), nombre: t(x.nombre, 120), marca: t(x.marca, 60),
            modelo: t(x.modelo, 80), codigo: t(x.codigo, 60), tablero: t(x.tablero, 40), direccion: t(x.direccion, 20), ubicacion: t(x.ubicacion, 160),
            piso: t(x.piso, 30), pabellon: t(x.pabellon, 20), ip: t(x.ip, 40),
            estado: (ESTADOS_ACCESO as readonly string[]).includes(String(x.estado)) ? String(x.estado) : t(x.estado, 30).toUpperCase(),
            fecha: fechaValida(x.fecha), observaciones: t(x.observaciones, 1000),
            chequeos: (Array.isArray(x.chequeos) ? x.chequeos : []).slice(0, 8).map(chq),
          })),
        },
      };
    }
    case "ct_obligacion": {
      const contrato_id = entero(d.contrato_id, 1, 1e9);
      const nombre = texto(d.nombre, 200);
      if (!contrato_id || !nombre) return { error: "Falta el nombre de la garantía, documento o entregable" };
      const grupo = String(d.grupo) in GRUPOS_OBLIGACION ? String(d.grupo) : "documento";
      return { clave: null, datos: { contrato_id, grupo, nombre, detalle: texto(d.detalle, 500), entregado: fechaValida(d.entregado), vence: fechaValida(d.vence), notas: texto(d.notas, 1000) } };
    }
    case "ct_incidencia": {
      const contrato_id = entero(d.contrato_id, 1, 1e9);
      const fecha = fechaValida(d.fecha);
      const tipo = texto(d.tipo, 300);
      if (!contrato_id || !fecha || !tipo) return { error: "Falta la fecha o el tipo de la incidencia" };
      const estado = ["abierta", "subsanada", "penalizada", "descartada"].includes(String(d.estado)) ? String(d.estado) : "abierta";
      const pct = d.porcentaje === null || d.porcentaje === "" || d.porcentaje === undefined ? porcentajePenalidad(tipo) : Math.min(100, Math.max(0, Number(d.porcentaje) || 0));
      const base = d.base === null || d.base === "" || d.base === undefined ? null : Math.max(0, Math.round(Number(d.base) * 100) / 100) || null;
      return {
        clave: null,
        datos: {
          contrato_id, fecha, tipo, sede: texto(d.sede, 120), descripcion: texto(d.descripcion, 2000), trabajador: texto(d.trabajador, 200),
          equipo: texto(d.equipo, 40).toUpperCase(),
          limite: fechaValida(d.limite), subsanado: fechaValida(d.subsanado), estado, porcentaje: pct, base,
          monto: pct !== null && base !== null ? Math.round(base * pct) / 100 : null, notas: texto(d.notas, 1000),
        },
      };
    }
    case "ct_periodo": {
      const contrato_id = entero(d.contrato_id, 1, 1e9);
      const periodo = entero(d.periodo, 1, 40);
      const sede = texto(d.sede, 120);
      if (!contrato_id || !periodo || !sede) return { error: "Falta la sede o el trimestre" };
      return {
        // Un registro por contrato, sede y trimestre.
        clave: `${contrato_id}|${sede.toLowerCase()}|${periodo}`,
        datos: { contrato_id, sede, periodo, ejecutado: fechaValida(d.ejecutado), informe: fechaValida(d.informe), conformidad: fechaValida(d.conformidad), notas: texto(d.notas, 1000) },
      };
    }
    case "ct_consumo": {
      const contrato_id = entero(d.contrato_id, 1, 1e9);
      const fecha = fechaValida(d.fecha);
      const monto = Number(d.monto);
      if (!contrato_id || !fecha) return { error: "Falta la fecha" };
      if (!Number.isFinite(monto) || monto <= 0 || monto > 1e9) return { error: "Ingresa el monto con IGV" };
      return {
        clave: null,
        datos: {
          contrato_id, fecha, tipo: String(d.tipo) in TIPOS_CONSUMO ? String(d.tipo) : "otro", sede: texto(d.sede, 120), descripcion: texto(d.descripcion, 500),
          articulo: texto(d.articulo, 30).toUpperCase(), oc: texto(d.oc, 40), factura: texto(d.factura, 40), monto: Math.round(monto * 100) / 100,
          conformidad: fechaValida(d.conformidad), pagado: fechaValida(d.pagado), notas: texto(d.notas, 1000),
        },
      };
    }
    case "contrato": {
      const proveedor = texto(d.proveedor, 200);
      const servicio = texto(d.servicio, 200);
      if (!proveedor || !servicio) return { error: "Falta el proveedor o el servicio del contrato" };
      const num = (x: unknown, max: number) => { const n = Number(x); return x === null || x === "" || x === undefined || !Number.isFinite(n) || n < 0 || n > max ? null : Math.round(n * 100) / 100; };
      const lista = <T,>(v: unknown, prev: unknown, f: (x: Record<string, unknown>) => T, max: number): T[] =>
        (Array.isArray(v) ? v : Array.isArray(prev) ? prev : []).filter((x) => x && typeof x === "object").slice(0, max).map((x) => f(x as Record<string, unknown>));
      const inicio = fechaValida(d.inicio), fin = fechaValida(d.fin);
      if (inicio && fin && fin < inicio) return { error: "La fecha de fin es anterior a la de inicio" };
      return {
        clave: null,
        datos: {
          numero: texto(d.numero, 80), proveedor, ruc: texto(d.ruc, 20).replace(/\D/g, ""), servicio,
          categoria: texto(d.categoria, 60) || "Otro", descripcion: texto(d.descripcion, 2000), instituciones: texto(d.instituciones, 200),
          firma: fechaValida(d.firma), inicio, fin, plazo_meses: num(d.plazo_meses, 240),
          monto: num(d.monto, 1e10), monto_upc: num(d.monto_upc, 1e10), equipos_upc: num(d.equipos_upc, 1e6),
          pago: texto(d.pago, 1000), sedes: texto(d.sedes, 3000), garantias: texto(d.garantias, 3000), condiciones: texto(d.condiciones, 4000),
          representante: texto(d.representante, 200), contacto_proveedor: texto(d.contacto_proveedor, 400), contacto_upc: texto(d.contacto_upc, 400),
          notas: texto(d.notas, 3000),
          penalidades: lista(d.penalidades, previo?.penalidades, (x) => ({ concepto: texto(x.concepto, 400), valor: texto(x.valor, 120) }), 50),
          valor_agregado: lista(d.valor_agregado, previo?.valor_agregado, (x) => ({ concepto: texto(x.concepto, 300), monto: num(x.monto, 1e9) }), 50),
          tarifas_preventivo: lista(d.tarifas_preventivo, previo?.tarifas_preventivo,
            (x) => ({ equipo: texto(x.equipo, 160), cantidad: num(x.cantidad, 1e6), precio: num(x.precio, 1e8), visitas: num(x.visitas, 365) }), 300),
          tarifas_correctivo: lista(d.tarifas_correctivo, previo?.tarifas_correctivo, (x) => ({
            sistema: texto(x.sistema, 120), actividad: texto(x.actividad, 200), detalle: texto(x.detalle, 400), marca: texto(x.marca, 120),
            procedencia: texto(x.procedencia, 60), cantidad: num(x.cantidad, 1e6), precio: num(x.precio, 1e8),
            articulo: texto(x.articulo, 30).toUpperCase(),
          }), 500),
          personal: lista(d.personal, previo?.personal, (x) => ({
            puesto: texto(x.puesto, 120), cantidad: num(x.cantidad, 1e4), tarifa: num(x.tarifa, 1e8), detalle: texto(x.detalle, 300),
          }), 50),
          peoplesoft: (() => {
            const ps = (d.peoplesoft && typeof d.peoplesoft === "object" ? d.peoplesoft : previo?.peoplesoft) as Record<string, unknown> | null | undefined;
            if (!ps || typeof ps !== "object") return null;
            return {
              contrato: texto(ps.contrato, 40), unidad: texto(ps.unidad, 20), comprador: texto(ps.comprador, 120), administrador: texto(ps.administrador, 120),
              subcategoria: texto(ps.subcategoria, 200), monto: num(ps.monto, 1e10), con_igv: typeof ps.con_igv === "boolean" ? ps.con_igv : null,
              inicio: fechaValida(ps.inicio), fin: fechaValida(ps.fin), renovacion: texto(ps.renovacion, 40), hoja_ruta: texto(ps.hoja_ruta, 300),
            };
          })(),
        },
      };
    }
    case "plano": {
      const titulo = texto(d.titulo, 200);
      if (!titulo) return { error: "Falta el título del plano" };
      const etiquetas = (Array.isArray(d.etiquetas) ? d.etiquetas : []).map((x) => texto(x, 40)).filter(Boolean).slice(0, 20);
      return {
        clave: null,
        datos: {
          codigo: texto(d.codigo, 60), titulo,
          disciplina: (DISCIPLINAS_PLANO as readonly string[]).includes(String(d.disciplina)) ? String(d.disciplina) : "Otro",
          ubicacion: texto(d.ubicacion, 200), revision: texto(d.revision, 30), fecha: fechaValida(d.fecha),
          estado: (ESTADOS_PLANO as readonly string[]).includes(String(d.estado)) ? String(d.estado) : "Vigente",
          autor: texto(d.autor, 120), notas: texto(d.notas, 3000), etiquetas: [...new Set(etiquetas)],
          enlace: /^https:\/\/[^\s<>"]{8,1000}$/.test(String(d.enlace ?? "").trim()) ? String(d.enlace).trim() : "",
        },
      };
    }
    case "obs_itse": {
      const titulo = texto(d.titulo, LIMITES_OBS.titulo);
      if (!titulo) return { error: "Describe la observación" };
      const estado = (ESTADOS_OBS_ITSE as readonly string[]).includes(String(d.estado)) ? String(d.estado) : "Abierta";
      const clave = texto(d.clave, 120) || null;
      return {
        clave,
        datos: {
          titulo, detalle: texto(d.detalle, LIMITES_OBS.texto), ubicacion: texto(d.ubicacion, 200), origen: texto(d.origen, 120),
          prioridad: (PRIORIDADES_OBS as readonly string[]).includes(String(d.prioridad)) ? String(d.prioridad) : "Media",
          estado, responsable: texto(d.responsable, 120), limite: fechaValida(d.limite),
          levantada: estado === "Levantada" ? fechaValida(d.levantada) ?? hoyLima() : null,
          evidencia: enlace(d.evidencia), clave: clave ?? "", norma: texto(d.norma, 300),
        },
      };
    }
    case "plano_seguridad": {
      const tipos = new Set(TIPOS_SEGURIDAD.map((t) => t.tipo));
      const niveles = (Array.isArray(d.niveles) ? d.niveles : []).map((x) => texto(x, 80)).filter(Boolean).slice(0, 120);
      const bloques = (Array.isArray(d.bloques) ? d.bloques : []).slice(0, 3000).map((x: Record<string, unknown>) => {
        const porNivel: Record<string, number> = {};
        for (const [k, v] of Object.entries((x?.porNivel as Record<string, unknown>) ?? {}).slice(0, 150)) {
          const n = entero(v, 0, 1e6);
          if (n) porNivel[texto(k, 80)] = n;
        }
        const tipo = texto(x?.tipo, 80);
        return { bloque: texto(x?.bloque, 120), capa: texto(x?.capa, 120), tipo: tipos.has(tipo) ? tipo : null, porNivel };
      }).filter((b) => b.bloque);
      const mapa: Record<string, string> = {};
      for (const [k, v] of Object.entries((d.mapa as Record<string, unknown>) ?? {}).slice(0, 3000)) {
        const t = texto(v, 80);
        if (tipos.has(t) || t === "No es de seguridad") mapa[texto(k, 120)] = t;
      }
      if (!bloques.length) return { error: "El plano no trae bloques para contar" };
      return { clave: "plano", datos: { archivo: texto(d.archivo, 200), bloques, niveles, mapa, cargado: hoyLima() } };
    }
    case "plan_prev": {
      const nombre = texto(d.nombre, 160);
      const frecuencia = entero(d.frecuencia_meses, 1, 60);
      const mes = entero(d.mes_inicio, 1, 12);
      if (!nombre || !frecuencia || !mes) return { error: "Indica el nombre, la frecuencia (1 a 60 meses) y el mes de inicio" };
      const lista = (v: unknown, max: number, largo: number) =>
        [...new Set((Array.isArray(v) ? v : []).map((x) => texto(x, largo)).filter(Boolean))].slice(0, max);
      const tareas = lista(d.tareas, 40, 200);
      return {
        clave: null,
        datos: {
          nombre, sistema: texto(d.sistema, 120), tipos: lista(d.tipos, 60, 120), codigos: lista(d.codigos, 2000, 60),
          excluidos: lista(d.excluidos, 2000, 60), frecuencia_meses: frecuencia, mes_inicio: mes, tareas,
          responsable: texto(d.responsable, 200), activo: d.activo !== false, notas: texto(d.notas, 1000),
        },
      };
    }
    case "plan_ejec": {
      const plan = entero(d.plan_id, 1, 1e9);
      const f = fechaValida(d.fecha);
      const codigos = [...new Set((Array.isArray(d.codigos) ? d.codigos : []).map((x) => texto(x, 60)).filter(Boolean))].slice(0, 2000);
      if (!plan || !f || codigos.length === 0) return { error: "Indica el plan, la fecha y al menos un equipo" };
      if (f > hoyLima()) return { error: "La fecha no puede ser futura" };
      const total = entero(d.total, 0, 40) ?? 0;
      const hechas = [...new Set((Array.isArray(d.hechas) ? d.hechas : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < total))].sort((a, b) => a - b);
      const resultado = (RESULTADOS_PREVENTIVO as readonly string[]).includes(String(d.resultado)) ? String(d.resultado) : "Conforme";
      return { clave: null, datos: { plan_id: plan, codigos, fecha: f, hechas, total, resultado, tecnico: texto(d.tecnico, 120), nota: texto(d.nota, 1000), enlace: enlace(d.enlace) } };
    }
    case "informe_nota": {
      const mes = String(d.mes ?? "");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return { error: "Mes inválido" };
      return { clave: mes, datos: { mes, nota: texto(d.nota, 4000) } };
    }
  }
  return { error: "Tipo de registro desconocido" };
}

/** Firma corta del lugar del QR (compartida con el Inventario). */
const firma = firmaReporte;

const MAX_FOTO = 4 * 1024 * 1024;
function tipoImagen(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Reporte público (sin sesión): lo envía el formulario de /reportar. */
async function recibirReporte(req: NextRequest): Promise<NextResponse> {
  const form = await req.formData().catch(() => null);
  if (!form) return err("Formulario inválido");
  // Campo trampa (invisible para personas) y tiempo mínimo de llenado: frena robots sin molestar a nadie.
  const iniciado = Number(form.get("t"));
  if (texto(form.get("web"), 50) || !Number.isFinite(iniciado) || Date.now() - iniciado < 3000) {
    return NextResponse.json({ ok: true }); // se responde "ok" para no darle pistas al robot
  }
  const lugar = texto(form.get("lugar"), LIMITES_REPORTE.lugar);
  const descripcion = texto(form.get("descripcion"), LIMITES_REPORTE.descripcion);
  const categoria = (CATEGORIAS_REPORTE as readonly string[]).includes(String(form.get("categoria"))) ? String(form.get("categoria")) : "Otro";
  if (lugar.length < 2 || descripcion.length < 5) return err("Indica el lugar y describe brevemente el problema");
  // Campus del QR (?c=); sin él, el principal. Uno desconocido se rechaza.
  const c = String(form.get("c") ?? "") || CAMPUS_PRINCIPAL;
  if (!esCampus(c)) return err("Campus desconocido");
  const ip = ipDe(req);
  const claveIp = `rep:${createHash("sha256").update(ip).digest("hex").slice(0, 24)}`;
  await ensureSchema();
  // Hasta 6 reportes cada 15 minutos por conexión y 80 en total; y no más de 300 sin revisar.
  if ((await bloqueado(claveIp, 6)) || (await bloqueado("rep:todos", 80))) {
    return err("Se recibieron muchos reportes seguidos. Intenta de nuevo en unos minutos.", 429);
  }
  const [{ n }] = (await sql`SELECT COUNT(*)::int AS n FROM gestion_registros WHERE tipo = 'reporte' AND campus = ${c} AND datos->>'estado' = 'Nuevo'`) as { n: number }[];
  if (n >= 300) return err("La bandeja de reportes está llena. Avisa al personal de mantenimiento.", 503);
  await Promise.all([registrarFallo(claveIp), registrarFallo("rep:todos")]);

  let foto: { buf: Buffer; tipo: string; nombre: string } | null = null;
  const archivo = form.get("foto");
  if (archivo instanceof File && archivo.size > 0) {
    if (archivo.size > MAX_FOTO) return err("La foto pesa más de 4 MB");
    const buf = Buffer.from(await archivo.arrayBuffer());
    const tipo = tipoImagen(buf);
    if (!tipo) return err("La foto debe ser JPG, PNG o WEBP");
    foto = { buf, tipo, nombre: `reporte.${tipo.split("/")[1]}` };
  }
  const datos: Reporte = {
    lugar, categoria, descripcion, contacto: texto(form.get("contacto"), LIMITES_REPORTE.contacto),
    qr: firma(lugar, c) === String(form.get("s") ?? ""), estado: "Nuevo", foto: !!foto,
  };
  const [fila] = (await sql`
    INSERT INTO gestion_registros (tipo, campus, datos, usuario) VALUES ('reporte', ${c}, ${JSON.stringify(datos)}::jsonb, NULL) RETURNING id
  `) as { id: number }[];
  if (foto) {
    const enBlob = await guardarEnBlob(foto.nombre, foto.tipo, foto.buf);
    await sql`
      INSERT INTO materiales_fotos (clave, nombre, tipo, tamano, data, blob_path, blob_url, subido_por)
      VALUES (${`reporte:${fila.id}`}, ${foto.nombre}, ${foto.tipo}, ${foto.buf.length},
              CASE WHEN ${!!enBlob}::boolean THEN NULL ELSE decode(${enBlob ? "" : foto.buf.toString("base64")}::text, 'base64') END,
              ${enBlob?.path ?? null}, ${enBlob?.url ?? null}, 'reporte público')
    `;
  }
  return NextResponse.json({ ok: true, numero: fila.id });
}

export async function POST(req: NextRequest, { params }: Params) {
  const { modulo } = await params;
  try {
    if (modulo === "reportar") return await recibirReporte(req);
    if (!MODULOS.includes(modulo)) return err("No encontrado", 404);
    const acceso = await exigirAdmin();
    if (acceso.error) return acceso.error;
    await ensureSchema();
    // Parte de un archivo de plano: llega en binario (no en JSON).
    if (modulo === "planos" && req.nextUrl.searchParams.get("accion") === "parte") return await recibirParte(req, acceso.user.campus);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return err("Solicitud inválida");
    const accion = req.nextUrl.searchParams.get("accion");
    const usuario = acceso.user.username;
    const campus = acceso.user.campus; // todo se escribe en el campus elegido

    if (modulo === "reportes" && accion === "qr") {
      const lugares = (Array.isArray(body.lugares) ? body.lugares : []).map((x) => texto(x, LIMITES_REPORTE.lugar)).filter((x) => x.length >= 2).slice(0, 500);
      return NextResponse.json({ data: [...new Set(lugares)].map((lugar) => ({ lugar, s: firma(lugar, campus), c: campus })) });
    }

    if (modulo === "preventivos" && accion === "realizado") {
      const id = entero(body.id, 1, 1e9);
      const f = fechaValida(body.fecha);
      if (!id || !f) return err("Indica el servicio y la fecha en que se hizo");
      if (f > hoyLima()) return err("La fecha no puede ser futura");
      const entrada = { fecha: f, nota: texto(body.nota, 500), enlace: enlace(body.enlace), usuario };
      // Una sola sentencia: agrega al historial y mueve "último" solo si esta fecha es más reciente.
      const filas = (await sql`
        UPDATE gestion_registros
        SET datos = jsonb_set(
                      jsonb_set(datos, '{historial}', COALESCE(datos->'historial', '[]'::jsonb) || ${JSON.stringify(entrada)}::jsonb),
                      '{ultimo}',
                      to_jsonb(GREATEST(COALESCE(NULLIF(datos->>'ultimo', ''), ${f}), ${f}))),
            usuario = ${usuario}, actualizado_en = now()
        WHERE id = ${id} AND tipo = 'preventivo' AND campus = ${campus}
        RETURNING id, datos, usuario, actualizado_en
      `) as Registro<Preventivo>[];
      if (!filas[0]) return err("No existe ese servicio", 404);
      return NextResponse.json({ data: filas[0] });
    }

    if (modulo === "planos" && accion === "iniciar") {
      // Empieza la subida de un archivo: { plano_id, nombre, tamano } → { id, parte, partes }.
      const planoId = entero(body.plano_id, 1, 1e9);
      const nombre = texto(body.nombre, 160).replace(/[\\/"]/g, "_");
      const tamano = entero(body.tamano, 1, MAX_PLANO);
      const clase = body.miniatura === true ? "miniatura" : claseArchivoPlano(nombre);
      if (!planoId || !nombre) return err("Falta el plano o el nombre del archivo");
      if (!clase) return err("Formato no admitido: sube DWG, DXF, PDF o imágenes (PNG, JPG)");
      if (!tamano) return err(`El archivo debe pesar menos de ${MAX_PLANO / 1024 / 1024} MB`);
      // Los archivos se cuelgan de un plano, del certificado ITSE (resolución, certificado, DJ) o de un contrato.
      const existe = await sql`SELECT 1 FROM gestion_registros WHERE id = ${planoId} AND tipo IN ('plano', 'cert_itse', 'contrato') AND campus = ${campus}`;
      if (!existe.length) return err("Ese plano ya no existe", 404);
      const partes = Math.ceil(tamano / PARTE_PLANO);
      const f = (await sql`
        INSERT INTO planos_archivos (plano_id, campus, clase, nombre, tamano, partes, subido_por)
        VALUES (${planoId}, ${campus}, ${clase}, ${nombre}, ${tamano}, ${partes}, ${usuario}) RETURNING id
      `) as { id: number }[];
      // Subidas que quedaron a medias hace más de un día: se limpian.
      const viejas = (await sql`
        DELETE FROM planos_partes WHERE archivo_id IN (SELECT id FROM planos_archivos WHERE NOT completo AND creado_en < now() - INTERVAL '1 day')
        RETURNING blob_url`) as { blob_url: string | null }[];
      await sql`DELETE FROM planos_archivos WHERE NOT completo AND creado_en < now() - INTERVAL '1 day'`;
      await borrarDeBlob(viejas.map((x) => x.blob_url));
      return NextResponse.json({ data: { id: f[0].id, parte: PARTE_PLANO, partes } });
    }

    if (modulo === "planos" && accion === "terminar") {
      // Cierra la subida: comprueba que llegaron todas las partes y que el contenido es del formato dicho.
      const id = entero(body.id, 1, 1e9);
      const a = (await sql`SELECT id, clase, tamano, partes, plano_id FROM planos_archivos WHERE id = ${id} AND campus = ${campus} AND NOT completo AND clase NOT IN ('ticket', 'lectura')`) as
        { id: number; clase: string; tamano: number; partes: number; plano_id: number }[];
      if (!a[0]) return err("Esa subida ya no existe", 404);
      const p = (await sql`SELECT COUNT(*)::int AS n, COALESCE(SUM(tamano), 0)::int AS bytes FROM planos_partes WHERE archivo_id = ${id}`) as { n: number; bytes: number }[];
      if (p[0].n !== a[0].partes || p[0].bytes !== a[0].tamano) return err("No llegó el archivo completo: vuelve a subirlo");
      // Una miniatura nueva reemplaza a la anterior del mismo plano.
      if (a[0].clase === "miniatura") await borrarArchivosPlano(sql`SELECT id FROM planos_archivos WHERE plano_id = ${a[0].plano_id} AND clase = 'miniatura' AND completo AND campus = ${campus}`);
      const f = (await sql`UPDATE planos_archivos SET completo = true WHERE id = ${id} RETURNING id, plano_id, clase, nombre, tamano, subido_por, creado_en`) as unknown[];
      return NextResponse.json({ data: f[0] });
    }

    const tipo = String(body.tipo ?? "");
    if (!TIPOS[modulo].includes(tipo)) return err("Este registro no corresponde a esta página");
    const id = body.id === undefined || body.id === null ? null : entero(body.id, 1, 1e9);
    const entrada = body.datos && typeof body.datos === "object" ? (body.datos as Record<string, unknown>) : {};
    let previo: Record<string, unknown> | null = null;
    if (id) {
      const p = (await sql`SELECT datos FROM gestion_registros WHERE id = ${id} AND tipo = ${tipo} AND campus = ${campus}`) as { datos: Record<string, unknown> }[];
      if (!p[0]) return err("Ese registro ya no existe", 404);
      previo = p[0].datos;
    }
    const v = validar(tipo, entrada, previo);
    if ("error" in v) return err(v.error);
    if (tipo.startsWith("ct_")) {
      const ct = (await sql`SELECT 1 FROM gestion_registros WHERE id = ${v.datos.contrato_id as number} AND tipo = 'contrato' AND campus = ${campus}`) as unknown[];
      if (!ct[0]) return err("Ese contrato ya no existe", 404);
    }
    if (tipo === "plan_ejec") {
      const pl = (await sql`SELECT 1 FROM gestion_registros WHERE id = ${v.datos.plan_id as number} AND tipo = 'plan_prev' AND campus = ${campus}`) as unknown[];
      if (!pl[0]) return err("Ese plan ya no existe", 404);
    }
    if (tipo === "reporte" && v.datos.ticket_texto) {
      // "Enlazar a ticket": por N° Ref. o N° de ticket.
      const t = String(v.datos.ticket_texto);
      const enc = (await sql`
        SELECT id FROM correctivos WHERE eliminado_en IS NULL AND campus = ${campus} AND (refer::text = ${t} OR LOWER(BTRIM(ticket)) = LOWER(${t})) LIMIT 1
      `) as { id: number }[];
      if (!enc[0]) return err(`No hay ningún ticket con N° Ref. o ticket "${t}"`);
      v.datos.ticket_id = enc[0].id;
      // Recién enlazado: el ticket guarda de dónde vino y, si el reporte salió del QR de un equipo
      // («Equipo CÓDIGO · …»), el ticket queda enlazado a ese equipo (cuenta para sus fallas repetidas).
      if (previo?.ticket_id !== enc[0].id) {
        const codigo = /^Equipo (\S+) ·/.exec(String((previo ?? v.datos).lugar ?? ""))?.[1] ?? null;
        await sql`INSERT INTO historial (correctivo_id, usuario, detalle) VALUES (${enc[0].id}, ${usuario}, ${`Enlazado al reporte por QR N° ${id ?? ""} (${String((previo ?? v.datos).lugar ?? "").slice(0, 120)})`})`.catch(() => {});
        if (codigo) {
          await sql`
            INSERT INTO equipo_correctivos (correctivo_id, codigo, usuario) VALUES (${enc[0].id}, ${codigo}, ${usuario})
            ON CONFLICT (correctivo_id) DO NOTHING
          `.catch(() => {});
        }
      }
    } else if (tipo === "reporte") v.datos.ticket_id = null;
    const json = JSON.stringify(v.datos);
    let filas: Registro<unknown>[];
    if (id) {
      filas = (await sql`
        UPDATE gestion_registros SET datos = ${json}::jsonb, clave = ${v.clave}, usuario = ${usuario}, actualizado_en = now()
        WHERE id = ${id} AND tipo = ${tipo} AND campus = ${campus} RETURNING id, datos, usuario, actualizado_en
      `) as Registro<unknown>[];
    } else if (v.clave !== null) {
      filas = (await sql`
        INSERT INTO gestion_registros (tipo, campus, clave, datos, usuario) VALUES (${tipo}, ${campus}, ${v.clave}, ${json}::jsonb, ${usuario})
        ON CONFLICT (campus, tipo, clave) WHERE clave IS NOT NULL
        DO UPDATE SET datos = EXCLUDED.datos, usuario = EXCLUDED.usuario, actualizado_en = now()
        RETURNING id, datos, usuario, actualizado_en
      `) as Registro<unknown>[];
    } else {
      filas = (await sql`
        INSERT INTO gestion_registros (tipo, campus, datos, usuario) VALUES (${tipo}, ${campus}, ${json}::jsonb, ${usuario})
        RETURNING id, datos, usuario, actualizado_en
      `) as Registro<unknown>[];
    }
    return NextResponse.json({ data: filas[0] });
  } catch (e) {
    console.error(e);
    if (e && typeof e === "object" && (e as { code?: string }).code === "23505") {
      return err("Ya existe un registro con ese nombre (proveedor, cuenta o mes)", 409);
    }
    return err("No se pudo guardar", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const { modulo } = await params;
  if (!MODULOS.includes(modulo)) return err("No encontrado", 404);
  const acceso = await exigirAdmin();
  if (acceso.error) return acceso.error;
  const archivo = entero(req.nextUrl.searchParams.get("archivo"), 1, 1e9);
  if (modulo === "planos" && archivo) {
    try {
      await ensureSchema();
      const n = await borrarArchivosPlano(sql`SELECT id FROM planos_archivos WHERE id = ${archivo} AND campus = ${acceso.user.campus} AND clase NOT IN ('ticket', 'lectura')`);
      return n ? NextResponse.json({ ok: true }) : err("Ese archivo ya no existe", 404);
    } catch (e) {
      console.error(e);
      return err("No se pudo borrar el archivo", 500);
    }
  }
  const id = entero(req.nextUrl.searchParams.get("id"), 1, 1e9);
  if (!id) return err("Registro inválido");
  try {
    await ensureSchema();
    const filas = (await sql`DELETE FROM gestion_registros WHERE id = ${id} AND campus = ${acceso.user.campus} AND tipo = ANY(${TIPOS[modulo]}::text[]) RETURNING id, tipo`) as { id: number; tipo: string }[];
    if (!filas[0]) return err("Ese registro ya no existe", 404);
    if (filas[0].tipo === "plan_prev") {
      // Las visitas registradas del plan se van con él.
      await sql`DELETE FROM gestion_registros WHERE tipo = 'plan_ejec' AND campus = ${acceso.user.campus} AND datos->>'plan_id' = ${String(id)}`;
    }
    if (filas[0].tipo === "contrato") {
      // El seguimiento del contrato se va con él.
      await sql`DELETE FROM gestion_registros WHERE tipo IN ('ct_obligacion', 'ct_incidencia', 'ct_periodo', 'ct_consumo') AND campus = ${acceso.user.campus} AND datos->>'contrato_id' = ${String(id)}`;
    }
    if (filas[0].tipo === "plano" || filas[0].tipo === "cert_itse" || filas[0].tipo === "contrato") {
      await borrarArchivosPlano(sql`SELECT id FROM planos_archivos WHERE plano_id = ${id} AND campus = ${acceso.user.campus} AND clase NOT IN ('ticket', 'lectura')`);
    }
    if (filas[0].tipo === "reporte") {
      const fotos = (await sql`DELETE FROM materiales_fotos WHERE clave = ${`reporte:${id}`} RETURNING blob_url`) as { blob_url: string | null }[];
      await borrarDeBlob(fotos.map((f) => f.blob_url));
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return err("No se pudo borrar", 500);
  }
}

// ───────── archivos de planos ─────────

/** Comprueba por los primeros bytes que el archivo es lo que dice (DWG/DXF, PDF o imagen). */
function contenidoValido(clase: string, b: Buffer): boolean {
  const ini = b.toString("latin1", 0, 6);
  if (clase === "dwg") return /^AC10\d\d/.test(ini) || /^\s*0\s*$/m.test(b.toString("latin1", 0, 40)); // DWG («AC1032»…) o DXF de texto
  if (clase === "pdf") return ini.startsWith("%PDF-");
  return tipoImagen(b) !== null;
}

/** Recibe una parte (binaria, hasta 3 MB) de un archivo en subida: ?accion=parte&id=N&n=0.. */
async function recibirParte(req: NextRequest, campus: string): Promise<NextResponse> {
  const id = entero(req.nextUrl.searchParams.get("id"), 1, 1e9);
  const n = entero(req.nextUrl.searchParams.get("n"), 0, 1000);
  if (!id || n === null) return err("Parte inválida");
  const a = (await sql`SELECT clase, tamano, partes, nombre FROM planos_archivos WHERE id = ${id} AND campus = ${campus} AND NOT completo AND clase NOT IN ('ticket', 'lectura')`) as
    { clase: string; tamano: number; partes: number; nombre: string }[];
  if (!a[0] || n >= a[0].partes) return err("Esa subida ya no existe", 404);
  const buf = Buffer.from(await req.arrayBuffer());
  const esperado = n < a[0].partes - 1 ? PARTE_PLANO : a[0].tamano - PARTE_PLANO * (a[0].partes - 1);
  if (buf.length !== esperado) return err("La parte llegó incompleta: vuelve a intentar");
  if (n === 0 && !contenidoValido(a[0].clase, buf)) {
    await sql`DELETE FROM planos_archivos WHERE id = ${id}`;
    return err("El contenido del archivo no corresponde a su formato (DWG, PDF o imagen)", 415);
  }
  const enBlob = await guardarEnBlob(`${a[0].nombre}.parte${n}`, "application/octet-stream", buf);
  await sql`
    INSERT INTO planos_partes (archivo_id, n, tamano, data, blob_path, blob_url)
    VALUES (${id}, ${n}, ${buf.length},
            CASE WHEN ${!!enBlob}::boolean THEN NULL ELSE decode(${enBlob ? "" : buf.toString("base64")}::text, 'base64') END,
            ${enBlob?.path ?? null}, ${enBlob?.url ?? null})
    ON CONFLICT (archivo_id, n) DO UPDATE SET tamano = EXCLUDED.tamano, data = EXCLUDED.data, blob_path = EXCLUDED.blob_path, blob_url = EXCLUDED.blob_url
  `;
  return NextResponse.json({ ok: true });
}

/** Borra archivos de planos (sus partes y lo que haya en Blob). `ids` es una consulta que devuelve los id. */
async function borrarArchivosPlano(ids: Promise<unknown>): Promise<number> {
  const lista = ((await ids) as { id: number }[]).map((x) => x.id);
  if (!lista.length) return 0;
  const urls = (await sql`SELECT blob_url FROM planos_partes WHERE archivo_id = ANY(${lista}::int[]) AND blob_url IS NOT NULL`) as { blob_url: string }[];
  await sql`DELETE FROM planos_archivos WHERE id = ANY(${lista}::int[])`;
  await borrarDeBlob(urls.map((u) => u.blob_url));
  return lista.length;
}

/** Envía un archivo de plano, parte por parte (sin cargarlo entero en memoria). PDF e imágenes se ven en la página. */
async function verArchivoPlano(id: number | null, campus: string, descargar: boolean): Promise<NextResponse> {
  if (!id) return err("Archivo inválido");
  const a = (await sql`SELECT clase, nombre, tamano, partes FROM planos_archivos WHERE id = ${id} AND campus = ${campus} AND completo AND clase NOT IN ('ticket', 'lectura')`) as
    { clase: string; nombre: string; tamano: number; partes: number }[];
  if (!a[0]) return err("No encontrado", 404);
  const { clase, nombre, tamano, partes } = a[0];
  const ext = /\.([a-z0-9]+)$/i.exec(nombre)?.[1]?.toLowerCase() ?? "";
  const tipo =
    clase === "pdf" ? "application/pdf"
    : clase === "dwg" ? "application/octet-stream"
    : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png";
  const enLinea = !descargar && clase !== "dwg";
  const cuerpo = new ReadableStream<Uint8Array>({
    async start(c) {
      try {
        for (let n = 0; n < partes; n++) {
          const p = (await sql`SELECT blob_path, CASE WHEN blob_path IS NULL THEN encode(data, 'base64') END AS b64 FROM planos_partes WHERE archivo_id = ${id} AND n = ${n}`) as
            { blob_path: string | null; b64: string | null }[];
          if (!p[0]) throw new Error(`falta la parte ${n}`);
          if (p[0].blob_path) {
            const flujo = await abrirDeBlob(p[0].blob_path);
            if (!flujo) throw new Error("almacén no disponible");
            const r = flujo.getReader();
            for (;;) {
              const { done, value } = await r.read();
              if (done) break;
              c.enqueue(value);
            }
          } else c.enqueue(new Uint8Array(Buffer.from(p[0].b64 ?? "", "base64")));
        }
        c.close();
      } catch (e) {
        console.error("[planos] no se pudo leer", id, e);
        c.error(e);
      }
    },
  });
  return new NextResponse(cuerpo, {
    headers: {
      "Content-Type": tipo,
      "Content-Length": String(tamano),
      "Content-Disposition": `${enLinea ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      "X-Content-Type-Options": "nosniff",
      // Las miniaturas no cambian (cada una tiene su id); los planos no se guardan en el disco del navegador.
      // Un archivo de plano no cambia (otra versión crea otro archivo): el navegador lo guarda 7 días y no lo
      // vuelve a descargar por la función (ahorra la cuota de Vercel).
      "Cache-Control": "private, max-age=604800, immutable",
    },
  });
}

