import { exigirSesion, exigirAdmin, conEtag, condCampus } from "@/lib/server/utils";
import { hoyLima, sumarDias } from "@/lib/shared";
import { abrirDeBlob } from "@/lib/server/almacen";
import {
  estadoIncidencia, TIPO_OBSERVACION, accesoConFalla, esControlador, type ChecklistAcceso, type Contrato, type CtIncidencia, type CtPeriodo, type ObservacionItse, type Reporte, type ObservacionPanel,
} from "@/lib/gestion";
import { sql, ensureSchema } from "@/lib/server/db";
import { NextResponse } from "next/server";
import { calcularPanel } from "@/lib/server/lista";
const olvidarPanel = () => (globalThis as typeof globalThis & { __panelMemo?: Map<string, unknown> }).__panelMemo?.clear();
import { cronometro } from "@/lib/server/utils";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (sp.get("observaciones") === "1") return await observaciones();
  if (sp.get("reportes") === "1") return await reportesFalla();
  if (sp.has("reporteFoto")) return await fotoReporte(Number(sp.get("reporteFoto")));
  return conEtag(req, await getBase());
}

/**
 * Reportes de falla (los que llegan por QR o por el formulario público), para verlos desde el Panel:
 * basta con tener acceso al Panel (no hace falta la página Gestión → Reportes, que es donde se gestionan).
 */
async function reportesFalla() {
  try {
    const acceso = await exigirSesion();
    if (acceso.error) return acceso.error;
    await ensureSchema();
    const reportes = await sql.query(
      `SELECT r.id, r.datos, r.creado_en, r.actualizado_en,
              (SELECT MIN(f.id) FROM materiales_fotos f WHERE f.clave = 'reporte:' || r.id) AS foto_id
       FROM gestion_registros r WHERE r.tipo = 'reporte' AND ${condCampus(acceso.user.campus)} ORDER BY r.id DESC LIMIT 500`, [],
    );
    return NextResponse.json({ data: { hoy: hoyLima(), reportes } }, { headers: { "Cache-Control": "private, no-cache", Vary: "Cookie" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "No se pudieron cargar los reportes" }, { status: 500 });
  }
}

/** Foto de un reporte de falla (solo fotos de reportes: el Panel no da acceso al resto de fotos). */
async function fotoReporte(id: number) {
  const acceso = await exigirSesion();
  if (acceso.error) return acceso.error;
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Foto inválida" }, { status: 400 });
  await ensureSchema();
  const f = ((await sql`
    SELECT nombre, tipo, blob_path, CASE WHEN blob_path IS NULL THEN encode(data, 'base64') END AS b64
    FROM materiales_fotos WHERE id = ${id} AND clave LIKE 'reporte:%'
  `) as { nombre: string; tipo: string; blob_path: string | null; b64: string | null }[])[0];
  if (!f) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
  const cuerpo = f.blob_path ? await abrirDeBlob(f.blob_path) : f.b64 ? Buffer.from(f.b64, "base64") : null;
  if (!cuerpo) return NextResponse.json({ error: "No se pudo leer la foto" }, { status: 502 });
  return new NextResponse(cuerpo as BodyInit, {
    headers: {
      "Content-Type": ["image/jpeg", "image/png", "image/webp"].includes(f.tipo) ? f.tipo : "application/octet-stream",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.nombre)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=604800, immutable",
    },
  });
}

/**
 * Todas las observaciones de la app en una lista, para monitorearlas desde el Panel. Cada usuario ve solo las de
 * las páginas a las que tiene acceso: incidencias y notas de preventivos de contratos, observaciones de Seguridad
 * e ITSE, reportes por QR, equipos del inventario con observación o inoperativos, y notas de verificación en campo.
 */
async function observaciones() {
  try {
    const acceso = await exigirSesion();
    if (acceso.error) return acceso.error;
    const u = acceso.user;
    const campus = u.campus;
    const ve = (pagina: string) => u.rol === "admin" || !u.paginas || u.paginas.includes(pagina);
    await ensureSchema();
    const hoy = hoyLima();
    const items: ObservacionPanel[] = [];
    const reg = async <T,>(tipo: string, extra = "TRUE") =>
      (await sql.query(
        `SELECT id, datos, creado_en FROM gestion_registros WHERE tipo = $1 AND ${condCampus(campus)} AND (${extra}) ORDER BY id`, [tipo],
      )) as { id: number; datos: T; creado_en: string }[];
    const dia = (f: unknown) => (f ? new Date(String(f)).toLocaleDateString("en-CA", { timeZone: "America/Lima" }) : null);

    if (ve("/gestion/contratos")) {
      const contratos = new Map((await reg<Contrato>("contrato")).map((r) => [r.id, r.datos]));
      const nombre = (id: number) => contratos.get(id)?.proveedor ?? "contrato";
      for (const r of await reg<CtIncidencia>("ct_incidencia")) {
        const d = r.datos;
        const e = estadoIncidencia(d, hoy);
        items.push({
          id: `ci${r.id}`, origen: "contrato", titulo: d.descripcion || d.tipo, detalle: `${nombre(d.contrato_id)} · ${d.tipo === TIPO_OBSERVACION ? "Observación" : d.tipo}${d.monto !== null ? ` · penalidad ${d.monto.toFixed(2)}` : ""}`,
          lugar: d.sede, equipo: d.equipo ?? "", fecha: d.fecha, limite: d.estado === "abierta" ? d.limite : null,
          estado: { abierta: "Abierta", vencida: "Plazo vencido", subsanada: "Subsanada", penalizada: "Penalizada", descartada: "Descartada" }[e],
          abierta: d.estado === "abierta", prioridad: e === "vencida" ? "Alta" : "", responsable: d.trabajador, href: "/gestion/contratos",
        });
      }
      for (const r of await reg<CtPeriodo>("ct_periodo", "COALESCE(datos->>'notas', '') <> ''")) {
        const d = r.datos;
        items.push({
          id: `cp${r.id}`, origen: "preventivo", titulo: d.notas, detalle: `${nombre(d.contrato_id)} · preventivo T${d.periodo}`, lugar: d.sede, equipo: "",
          fecha: d.ejecutado ?? dia(r.creado_en), limite: null, estado: d.conformidad ? "Conforme" : d.informe ? "Con informe" : d.ejecutado ? "Ejecutado" : "Sin ejecutar",
          abierta: !d.conformidad, prioridad: "", responsable: "", href: "/gestion/contratos",
        });
      }
    }
    if (ve("/gestion/seguridad")) {
      for (const r of await reg<ObservacionItse>("obs_itse")) {
        const d = r.datos;
        const abierta = d.estado !== "Levantada";
        items.push({
          id: `oi${r.id}`, origen: "itse", titulo: d.titulo, detalle: [d.origen, d.detalle, d.norma].filter(Boolean).join(" · "), lugar: d.ubicacion ?? "", equipo: "",
          fecha: dia(r.creado_en), limite: abierta ? d.limite : null, estado: d.limite && abierta && d.limite < hoy ? "Plazo vencido" : d.estado,
          abierta, prioridad: d.prioridad, responsable: d.responsable ?? "", href: "/gestion/seguridad",
        });
      }
    }
    if (ve("/gestion/seguridad")) {
      // Control de acceso: dispositivos observados, intermitentes, en mantenimiento o fuera de servicio, y los
      // controladores con alarmas activas (una sola fila).
      const ck = (await reg<ChecklistAcceso>("acceso")).at(-1);
      if (ck) {
        const ds = ck.datos.dispositivos ?? [];
        for (const d of ds.filter(accesoConFalla)) {
          items.push({
            id: `ac${ck.id}-${d.item}`, origen: "acceso", titulo: `${d.nombre}${d.codigo ? ` ${d.codigo}` : ""}${d.observaciones ? `: ${d.observaciones}` : ""}`,
            detalle: [d.marca, d.modelo, d.tablero ? `tablero ${d.tablero}` : ""].filter(Boolean).join(" · "),
            lugar: [d.pabellon ? `Pab. ${d.pabellon}` : "", d.piso, d.ubicacion].filter(Boolean).join(" · "), equipo: d.codigo, fecha: d.fecha, limite: null,
            estado: d.estado.charAt(0) + d.estado.slice(1).toLowerCase(), abierta: true, prioridad: d.estado === "FUERA DE SERVICIO" ? "Alta" : "Media",
            responsable: "", href: "/gestion/seguridad",
          });
        }
        const alarmas = ds.filter((d) => esControlador(d) && d.chequeos[7] === "NO");
        if (alarmas.length) {
          items.push({
            id: `ac${ck.id}-alarmas`, origen: "acceso", titulo: `${alarmas.length} controlador(es) con alarmas activas`,
            detalle: `Pedir al proveedor el detalle de las alarmas · tableros ${[...new Set(alarmas.map((d) => d.tablero).filter(Boolean))].join(", ")}`,
            lugar: "", equipo: "", fecha: alarmas[0].fecha, limite: null, estado: "Alarmas activas", abierta: true, prioridad: "Media", responsable: "", href: "/gestion/seguridad",
          });
        }
      }
    }
    {
      // Los reportes de falla se ven desde el Panel aunque no se tenga la página Reportes (allí se gestionan).
      for (const r of await reg<Reporte>("reporte")) {
        const d = r.datos;
        const abierta = d.estado === "Nuevo" || d.estado === "En atención";
        if (!abierta && dia(r.creado_en)! < sumarDias(hoy, -90, false)) continue; // los cerrados, solo los últimos 3 meses
        items.push({
          id: `rq${r.id}`, origen: "reporte", titulo: d.descripcion, detalle: [d.categoria, d.ticket_id ? `ticket enlazado` : ""].filter(Boolean).join(" · "),
          lugar: d.lugar, equipo: /^Equipo (\S+) ·/.exec(d.lugar)?.[1] ?? "", fecha: dia(r.creado_en), limite: null, estado: d.estado, abierta,
          prioridad: "", responsable: "", href: "/gestion/reportes",
        });
      }
    }
    if (ve("/inventario")) {
      const eq = (await sql`
        SELECT e->>'codigo' AS codigo, e->>'nombre' AS nombre, e->>'ubicacion' AS ubicacion, e->>'pabellon' AS pabellon, e->>'piso' AS piso,
               e->>'estado' AS estado, e->>'observaciones' AS observaciones, e->>'alerta' AS alerta, e->>'informe' AS informe, e->>'ultimo_mant' AS ultimo
        FROM jsonb_array_elements((SELECT datos->'equipos' FROM inventario_equipos WHERE campus = ${campus} ORDER BY id DESC LIMIT 1)) e
        WHERE e->>'estado' IN ('OPERATIVO CON OBSERVACION', 'INOPERATIVO')
      `) as Record<string, string | null>[];
      for (const e of eq) {
        const obs = (e.observaciones ?? "").replace(/\s*\n\s*/g, " · ").trim();
        const inop = e.estado === "INOPERATIVO";
        items.push({
          id: `eq${e.codigo ?? e.nombre}`, origen: "equipo", titulo: `${e.nombre ?? "Equipo"}${e.codigo ? ` ${e.codigo}` : ""}`,
          detalle: [obs && obs !== "Sin observaciones (NA)" ? obs : "", e.alerta].filter(Boolean).join(" · "),
          lugar: [e.pabellon, e.piso, e.ubicacion].filter(Boolean).join(" · "), equipo: e.codigo ?? "", fecha: e.ultimo || null, limite: null,
          estado: inop ? "Inoperativo" : "Operativo con observación", abierta: true, prioridad: inop ? "Alta" : "Media", responsable: "",
          href: e.codigo ? `/inventario?equipo=${encodeURIComponent(e.codigo)}` : "/inventario",
        });
      }
      const notas = (await sql`
        SELECT id, codigo, detalle->>'nota' AS nota, usuario, creado_en FROM inventario_bitacora
        WHERE campus = ${campus} AND tipo = 'verificacion' AND COALESCE(detalle->>'nota', '') <> '' AND creado_en > now() - interval '90 days'
        ORDER BY creado_en DESC LIMIT 200
      `) as { id: number; codigo: string; nota: string; usuario: string | null; creado_en: string }[];
      for (const n of notas) {
        items.push({
          id: `vb${n.id}`, origen: "verificacion", titulo: n.nota, detalle: "Nota de la verificación en campo", lugar: "", equipo: n.codigo,
          fecha: dia(n.creado_en), limite: null, estado: "Nota", abierta: false, prioridad: "", responsable: n.usuario ?? "",
          href: `/inventario?equipo=${encodeURIComponent(n.codigo)}`,
        });
      }
    }
    return NextResponse.json({ data: { hoy, items } }, { headers: { "Cache-Control": "private, no-cache", Vary: "Cookie" } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "No se pudieron cargar las observaciones" }, { status: 500 });
  }
}

async function getBase() {
  try {
    const reloj = cronometro();
    const acceso = await exigirSesion();
    if (acceso.error) return acceso.error;
    reloj.paso("sesion");
    const datos = await calcularPanel(acceso.user.rol === "admin", acceso.user.campus);
    reloj.paso("base_datos");
    return NextResponse.json(datos, { headers: { "Cache-Control": "private, max-age=15", Vary: "Cookie", "Server-Timing": reloj.cabecera() } });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Error al obtener el dashboard" },
      { status: 500 }
    );
  }
}

/** Guarda el presupuesto anual del campus: { anio, total, porTipo: { [tipo de trabajo]: monto } }. Solo administradores. */
export async function POST(req: Request) {
  olvidarPanel();
  try {
    const acceso = await exigirAdmin();
    if (acceso.error) return acceso.error;
    const body = (await req.json().catch(() => null)) as { anio?: number; total?: number; porTipo?: Record<string, number> } | null;
    const anio = Number(body?.anio);
    if (!body || !Number.isInteger(anio) || anio < 2020 || anio > 2100) {
      return NextResponse.json({ error: "Año inválido" }, { status: 400 });
    }
    const monto = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) < 1e12 ? Math.round(Number(v) * 100) / 100 : 0);
    const porTipo = Object.fromEntries(
      Object.entries(body.porTipo ?? {}).slice(0, 50).map(([k, v]) => [String(k).slice(0, 80), monto(v)]).filter(([, v]) => (v as number) > 0)
    );
    const valor = JSON.stringify({ total: monto(body.total), porTipo });
    await ensureSchema();
    await sql`
      INSERT INTO ajustes (clave, valor, usuario) VALUES (${`presupuesto:${acceso.user.campus}:${anio}`}, ${valor}::jsonb, ${acceso.user.username})
      ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, usuario = EXCLUDED.usuario, actualizado_en = now()
    `;
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "No se pudo guardar el presupuesto" }, { status: 500 });
  }
}
