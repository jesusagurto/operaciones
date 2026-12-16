"use client";

// Páginas de Gestión: Garantías, Agenda y contratistas, Presupuesto, Preventivos contratados, Reportes por QR e
// Informe mensual (la página que las muestra es app/gestion/[modulo]/page.tsx). Todo se guarda solo, al escribir:
// sin botón "Guardar" ni mensajes emergentes; al lado de cada bloque se ve "Guardando…" / "Guardado".
import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatoFecha, formatoSoles, hoyLima, sumarDias, sumarMeses, diasEntre, nombreCampus, URL_VISOR_TABLEROS } from "@/lib/shared";
import { useConfirmarEnLinea, useMe } from "@/lib/client";
import { qrSvg } from "@/lib/qr";
import { descargarExcelInventario, leerArchivoExcel } from "@/lib/importarExcel";
import FotosMaterial from "@/components/materiales/FotosMaterial";
import {
  type AjusteGarantia, type Contratista, type Garantia, type GastoCuenta, type InformeMes, type LineaPresupuesto, type Permiso,
  type Preventivo, type Registro, type Reporte, type Semaforo, type TicketGestion,
  ALERTA_PRESUPUESTO, CATEGORIAS_PREVENTIVO, CATEGORIAS_REPORTE, DOCUMENTOS_CONTRATISTA, ESTADOS_PERMISO, ESTADOS_RECLAMO,
  ESTADOS_REPORTE, RIESGOS, SEMAFORO_COLOR, SEMAFORO_TEXTO, SERVICIOS_SUGERIDOS,
  alertasContratista, claveTexto, cumplimientoPreventivo, proximoPreventivo, rangoTrabajo, riesgosSugeridos, semaforo,
  type ArchivoPlano, type Plano, DISCIPLINAS_PLANO, ESTADOS_PLANO, MAX_PLANO, claseArchivoPlano, datosDesdeNombre,
  type ObservacionItse, type PlanoSeguridad, ESTADOS_OBS_ITSE, PRIORIDADES_OBS, LIMITES_OBS, TIPOS_SEGURIDAD, tipoSeguridad, nivelDeTitulo, ordenNivel,
  type PlanPreventivo, type EjecucionPreventivo, type EstadoVisita, RESULTADOS_PREVENTIVO, FRECUENCIAS_PLAN, MESES_CORTOS,
  textoFrecuencia, equipoEnPlan, mesesProgramados, visitasDelAnio, plantillaPlan,
  NORMAS_TECNICAS, BASES_SUGERIDAS, VIGENCIA_NORMAS_REVISADA, type CertificadoItse, AVISO_RENOVACION_ITSE_DIAS,
  type ChecklistAcceso, type DispositivoAcceso, type ResultadoChequeo, CHEQUEOS_ACCESO, ESTADOS_ACCESO, AVISO_REVISION_ACCESO_DIAS,
  accesoConFalla, esControlador, inconsistenciasAcceso, leerChecklistAcceso,
  type Contrato, type TarifaPreventivo, AVISO_CONTRATO_DIAS, CATEGORIAS_CONTRATO, estadoContrato, IGV,
  type CtObligacion, type CtIncidencia, type CtPeriodo, type CtConsumo, type EstadoObligacion, type EstadoPeriodo, type EstadoIncidencia,
  type GrupoObligacion, type TipoConsumo, GRUPOS_OBLIGACION, TIPOS_CONSUMO, AVISO_OBLIGACION_DIAS, PLAZO_SUBSANAR_HORAS, TIPO_OBSERVACION, DIAS_PAGO_CONTRATO,
  estadoObligacion, estadoIncidencia, estadoPeriodo, periodosContrato, sedesContrato, porcentajePenalidad, vencePago, obligacionesBase,
} from "@/lib/gestion";

// ───────── piezas comunes ─────────

export const BOTON =
  "border border-line-strong rounded-md px-3 py-1.5 text-sm font-medium bg-white hover:bg-concrete-dim disabled:opacity-50";
const BOTON_P = "rounded-md px-3 py-1.5 text-sm font-medium bg-ink text-white hover:bg-black disabled:opacity-50";
export const TARJETA = "bg-white border border-line rounded-lg";
const INPUT_B = "border border-line-strong rounded-md px-2 py-1.5 text-sm bg-white min-w-0";
const INPUT = `${INPUT_B} w-full`;
const TH = "text-left font-medium text-[11px] uppercase tracking-wider text-ink-soft px-3 py-2 whitespace-nowrap";
const TD = "px-3 py-2 align-top";

/** Pide datos a /api/gestion/<modulo> y los vuelve a pedir con `recargar`. */
// Lo ya leído se reutiliza 2 minutos al ir y volver entre páginas (cada consulta despierta Neon y pasa por
// una función de Vercel). «recargar» (después de guardar) siempre consulta de nuevo.
const memoriaApi = new Map<string, { t: number; data: unknown }>();
function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(() => (url ? ((memoriaApi.get(url)?.data as T) ?? null) : null));
  const [error, setError] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!url) return;
    const m = memoriaApi.get(url);
    if (n === 0 && m && Date.now() - m.t < 2 * 60_000) {
      setData(m.data as T); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    let vivo = true;
    fetch(url)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) setError(d?.error || "No se pudieron leer los datos");
        else {
          setError("");
          setData(d.data as T);
          memoriaApi.set(url, { t: Date.now(), data: d.data });
        }
      })
      .catch(() => vivo && setError("Sin conexión: no se pudieron leer los datos"));
    return () => {
      vivo = false;
    };
  }, [url, n]);
  return { data, setData, error, recargar: useCallback(() => setN((x) => x + 1), []) };
}

async function enviar<T = unknown>(modulo: string, body: unknown, accion?: string): Promise<T> {
  for (const k of memoriaApi.keys()) if (k.startsWith(`/api/gestion/${modulo}`)) memoriaApi.delete(k);
  const r = await fetch(`/api/gestion/${modulo}${accion ? `?accion=${accion}` : ""}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error || "No se pudo guardar");
  return d.data as T;
}
async function borrar(modulo: string, id: number) {
  for (const k of memoriaApi.keys()) if (k.startsWith(`/api/gestion/${modulo}`)) memoriaApi.delete(k);
  const r = await fetch(`/api/gestion/${modulo}?id=${id}`, { method: "DELETE" });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || "No se pudo borrar");
}

type EstadoGuardado = "" | "guardando" | "guardado" | { error: string };
/**
 * Guarda solo: espera a que se deje de escribir (1,2 s) y envía. Devuelve el estado para mostrarlo al lado.
 * `guardar` recibe el valor y devuelve una promesa; si falla queda el mensaje y se reintenta al volver a escribir.
 */
function useAutoGuardar<T>(valor: T, guardar: (v: T) => Promise<unknown>, activo = true, ms = 1200): EstadoGuardado {
  const [estado, setEstado] = useState<EstadoGuardado>("");
  const ultimo = useRef(JSON.stringify(valor));
  const fn = useRef(guardar);
  useEffect(() => {
    fn.current = guardar;
  });
  useEffect(() => {
    const json = JSON.stringify(valor);
    if (!activo || json === ultimo.current) return;
    const t = setTimeout(async () => {
      setEstado("guardando");
      try {
        await fn.current(valor);
        ultimo.current = json;
        setEstado("guardado");
      } catch (e) {
        setEstado({ error: e instanceof Error ? e.message : "No se pudo guardar" });
      }
    }, ms);
    return () => clearTimeout(t);
  }, [valor, activo, ms]);
  return estado;
}
function Guardado({ estado }: { estado: EstadoGuardado }) {
  if (!estado) return null;
  if (typeof estado === "object") return <span className="text-xs text-danger">{estado.error}</span>;
  return <span className="text-xs text-ink-soft">{estado === "guardando" ? "Guardando…" : "Guardado ✓"}</span>;
}

function Kpi({ titulo, valor, detalle, tono = "", activo, onClick }: {
  titulo: string; valor: ReactNode; detalle?: ReactNode; tono?: string; activo?: boolean; onClick?: () => void;
}) {
  const cuerpo = (
    <>
      <span className="block text-[11px] uppercase tracking-wider text-ink-soft">{titulo}</span>
      <span className={`block font-display font-bold text-3xl tabular-nums leading-tight ${tono}`}>{valor}</span>
      {detalle && <span className="block text-xs text-ink-soft">{detalle}</span>}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick}
      className={`${TARJETA} text-left px-4 py-3 ${activo ? "ring-1 ring-ink border-ink" : "hover:bg-page"}`}>
      {cuerpo}
    </button>
  ) : (
    <div className={`${TARJETA} px-4 py-3`}>{cuerpo}</div>
  );
}
function Chip({ s, texto }: { s: Semaforo; texto?: string }) {
  return <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${SEMAFORO_COLOR[s]}`}>{texto ?? SEMAFORO_TEXTO[s]}</span>;
}
function Seccion({ titulo, extra, children, className = "" }: { titulo: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${TARJETA} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-line">
        <h2 className="font-display font-bold text-xl tracking-tight">{titulo}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}
function Aviso({ children, tono = "info" }: { children: ReactNode; tono?: "info" | "error" }) {
  return (
    <p className={`text-sm border p-3 rounded-md ${tono === "error" ? "text-danger bg-[var(--danger-soft)] border-danger/30" : "text-ink-soft bg-white border-line"}`}>
      {children}
    </p>
  );
}
const Cargando = () => <div className="h-40 bg-white border border-line rounded-lg animate-pulse" aria-busy="true" />;
function RefTicket({ t }: { t: Pick<TicketGestion, "id" | "refer" | "ticket"> }) {
  return (
    <Link prefetch={false} href={`/correctivos/${t.id}`} className="font-mono text-xs underline decoration-line-strong hover:decoration-ink whitespace-nowrap">
      #{t.refer ?? t.id}
      {t.ticket ? ` · ${t.ticket}` : ""}
    </Link>
  );
}
/** Borrar en dos toques (sin ventana de confirmación). */
function BotonBorrar({ onBorrar, texto = "Borrar" }: { onBorrar: () => void; texto?: string }) {
  const [seguro, setSeguro] = useState(false);
  useEffect(() => {
    if (!seguro) return;
    const t = setTimeout(() => setSeguro(false), 4000);
    return () => clearTimeout(t);
  }, [seguro]);
  return (
    <button type="button" onClick={() => (seguro ? onBorrar() : setSeguro(true))}
      className={`text-xs px-2 py-1 rounded border ${seguro ? "bg-danger text-white border-danger" : "border-line-strong text-ink-soft hover:text-danger"}`}>
      {seguro ? "Toca otra vez para borrar" : texto}
    </button>
  );
}
const soles = (n: number | null | undefined) => formatoSoles(n ?? 0, 0);
const corta = (s: string | null | undefined, n = 90) => {
  const t = String(s ?? "");
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];
const nombreMes = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return `${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"][m - 1]} ${y}`;
};

// ───────── Garantías ─────────

type DatosGarantias = {
  hoy: string;
  garantias: Garantia[];
  sinGarantia: { id: number; refer: number | null; ticket: string | null; descripcion: string; proveedor: string | null; f_fin: string | null; monto: number | null }[];
  idAjuste: Record<string, number>;
};
type FiltroG = "todas" | "vigente" | "por_vencer" | "reclamo" | "vencida";

export function Garantias() {
  const me = useMe();
  const esAdmin = me?.rol === "admin";
  const campus = me?.campus;
  const { data, error, recargar } = useApi<DatosGarantias>("/api/gestion/garantias");
  const [filtro, setFiltro] = useState<FiltroG>("vigente");
  const [q, setQ] = useState("");
  const [prov, setProv] = useState("");
  const [abierta, setAbierta] = useState<number | null>(null);
  const [verSin, setVerSin] = useState(false);

  const lista = data?.garantias ?? [];
  const kpi = useMemo(() => ({
    vigente: lista.filter((g) => g.dias >= 0).length,
    por_vencer: lista.filter((g) => g.estado === "por_vencer").length,
    reclamo: lista.filter((g) => g.dias >= 0 && g.posibles.length > 0).length,
    vencida: lista.filter((g) => g.dias < 0).length,
    monto: lista.filter((g) => g.dias >= 0).reduce((s, g) => s + (g.t.monto ?? 0), 0),
  }), [lista]);
  const proveedores = useMemo(() => [...new Set(lista.map((g) => g.t.proveedor).filter(Boolean) as string[])].sort(), [lista]);
  const visibles = lista.filter((g) => {
    if (filtro === "vigente" && g.dias < 0) return false;
    if (filtro === "por_vencer" && g.estado !== "por_vencer") return false;
    if (filtro === "reclamo" && !(g.dias >= 0 && g.posibles.length > 0)) return false;
    if (filtro === "vencida" && g.dias >= 0) return false;
    if (prov && g.t.proveedor !== prov) return false;
    if (q && !claveTexto(`${g.t.descripcion} ${g.t.refer} ${g.t.ticket} ${g.t.proveedor} ${g.t.lugar}`).includes(claveTexto(q))) return false;
    return true;
  });

  function exportar() {
    descargarExcelInventario(
      [
        { titulo: "N° Ref.", ancho: 9 }, { titulo: "Ticket", ancho: 12 }, { titulo: "Trabajo", ancho: 60 }, { titulo: "Proveedor", ancho: 30 },
        { titulo: "Monto", ancho: 12 }, { titulo: "Terminó", ancho: 11 }, { titulo: "Meses", ancho: 7 }, { titulo: "Vence", ancho: 11 },
        { titulo: "Estado", ancho: 11 }, { titulo: "Origen", ancho: 12 }, { titulo: "Posibles reclamos (N° Ref.)", ancho: 24 }, { titulo: "Reclamo", ancho: 22 },
      ],
      visibles.map((g) => [
        g.t.refer, g.t.ticket, g.t.descripcion, g.t.proveedor, g.t.monto, g.desde, g.meses, g.hasta, SEMAFORO_TEXTO[g.estado],
        g.fuente === "manual" ? "Manual" : "Cotización", g.posibles.map((p) => p.refer ?? p.id).join(", "), g.ajuste?.reclamo?.estado ?? "",
      ]),
      { titulo: `Garantías de trabajos · ${nombreCampus(campus)}`, detalle: `Al ${formatoFecha(data?.hoy ?? hoyLima())} · ${visibles.length} garantía(s)` },
      "garantias",
      "Garantías"
    );
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Vigentes" valor={kpi.vigente} detalle={`${soles(kpi.monto)} en trabajos cubiertos`} activo={filtro === "vigente"} onClick={() => setFiltro("vigente")} />
        <Kpi titulo="Vencen en 30 días" valor={kpi.por_vencer} tono={kpi.por_vencer ? "text-aviso" : ""} detalle="revisa antes de que venzan" activo={filtro === "por_vencer"} onClick={() => setFiltro("por_vencer")} />
        <Kpi titulo="Posible reclamo" valor={kpi.reclamo} tono={kpi.reclamo ? "text-danger" : ""} detalle="falla repetida dentro de la garantía" activo={filtro === "reclamo"} onClick={() => setFiltro("reclamo")} />
        <Kpi titulo="Vencidas (último año)" valor={kpi.vencida} activo={filtro === "vencida"} onClick={() => setFiltro("vencida")} />
        <Kpi titulo="Todas" valor={lista.length} detalle="del último año y vigentes" activo={filtro === "todas"} onClick={() => setFiltro("todas")} />
      </div>

      <Seccion
        titulo={`Garantías (${visibles.length})`}
        extra={
          <div className="flex flex-wrap gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar trabajo, N°, ambiente…" className={`${INPUT_B} w-56`} />
            <select value={prov} onChange={(e) => setProv(e.target.value)} className={`${INPUT_B} w-48`}>
              <option value="">Todos los proveedores</option>
              {proveedores.map((p) => <option key={p}>{p}</option>)}
            </select>
            <button type="button" onClick={exportar} disabled={!visibles.length} className={BOTON}>Descargar Excel</button>
          </div>
        }
      >
        {visibles.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">
            No hay garantías en este grupo. La garantía se toma de la cotización del ticket (se lee sola al cargarla) o se
            agrega a mano en “Trabajos sin garantía registrada”.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-page border-b border-line">
                <tr><th className={TH}>Ticket</th><th className={TH}>Trabajo</th><th className={TH}>Proveedor</th><th className={TH}>Terminó</th>
                  <th className={TH}>Garantía</th><th className={TH}>Vence</th><th className={TH}>Posible reclamo</th><th className={TH}></th></tr>
              </thead>
              <tbody>
                {visibles.map((g) => (
                  <FilaGarantia key={g.t.id} g={g} abierta={abierta === g.t.id} onAbrir={() => setAbierta(abierta === g.t.id ? null : g.t.id)}
                    esAdmin={esAdmin} idAjuste={data.idAjuste[g.t.id]} onCambio={recargar} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>

      <Seccion
        titulo={`Trabajos sin garantía registrada (${data.sinGarantia.length})`}
        extra={<button type="button" className={BOTON} onClick={() => setVerSin(!verSin)}>{verSin ? "Ocultar" : "Ver"}</button>}
      >
        {verSin && <SinGarantia filas={data.sinGarantia} esAdmin={esAdmin} onCambio={recargar} />}
        {!verSin && <p className="px-4 py-3 text-sm text-ink-soft">Finalizados en el último año cuya cotización no indicaba garantía. Puedes agregarles los meses a mano.</p>}
      </Seccion>
    </div>
  );
}

function FilaGarantia({ g, abierta, onAbrir, esAdmin, idAjuste, onCambio }: {
  g: Garantia; abierta: boolean; onAbrir: () => void; esAdmin: boolean; idAjuste?: number; onCambio: () => void;
}) {
  const [aj, setAj] = useState<AjusteGarantia>(g.ajuste ?? { correctivo_id: g.t.id, meses: null, nota: "", reclamo: null });
  const estado = useAutoGuardar(aj, (v) => enviar("garantias", { tipo: "garantia", datos: v }), esAdmin && abierta);
  const reclamo = g.ajuste?.reclamo?.estado;
  return (
    <>
      <tr className={`border-b border-line ${g.posibles.length && g.dias >= 0 ? "bg-danger-soft/40" : ""}`}>
        <td className={TD}><RefTicket t={g.t} /></td>
        <td className={`${TD} max-w-md`}>{corta(g.t.descripcion, 120)}</td>
        <td className={TD}>{g.t.proveedor ?? "—"}</td>
        <td className={`${TD} whitespace-nowrap`}>{formatoFecha(g.desde)}</td>
        <td className={`${TD} whitespace-nowrap`}>{g.meses} {g.meses === 1 ? "mes" : "meses"}{g.fuente === "manual" && <span className="text-ink-soft"> · manual</span>}</td>
        <td className={`${TD} whitespace-nowrap`}>
          {formatoFecha(g.hasta)} <Chip s={g.estado} texto={g.dias >= 0 ? `${g.dias} d` : "Vencida"} />
        </td>
        <td className={TD}>
          {g.posibles.length === 0 ? <span className="text-ink-soft">—</span> : (
            <div className="flex flex-wrap gap-1">{g.posibles.map((p) => <RefTicket key={p.id} t={p} />)}</div>
          )}
          {reclamo && <span className="block text-xs mt-0.5">Reclamo: <b>{reclamo}</b></span>}
        </td>
        <td className={TD}><button type="button" onClick={onAbrir} className={BOTON}>{abierta ? "Cerrar" : esAdmin ? "Gestionar" : "Ver"}</button></td>
      </tr>
      {abierta && (
        <tr className="border-b border-line bg-page/60">
          <td colSpan={8} className="px-3 py-3">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2 text-sm">
                <p><b>Garantía de la cotización:</b> {g.t.garantia_texto || (g.t.garantia_meses ? `${g.t.garantia_meses} meses` : "no indicada")}</p>
                {g.posibles.length > 0 && (
                  <div>
                    <p className="font-medium">Tickets abiertos durante la garantía, en el mismo equipo o ambiente:</p>
                    <ul className="list-disc pl-5">
                      {g.posibles.map((p) => <li key={p.id}><RefTicket t={p} /> {formatoFecha(p.f_reg)} · {corta(p.descripcion, 100)} {p.proveedor ? `· ${p.proveedor}` : ""}</li>)}
                    </ul>
                  </div>
                )}
              </div>
              {esAdmin ? (
                <div className="grid gap-2 sm:grid-cols-2 text-sm">
                  <label>Meses de garantía (si la cotización no los traía o son otros)
                    <input type="number" min={1} max={240} value={aj.meses ?? ""} className={INPUT}
                      onChange={(e) => setAj({ ...aj, meses: e.target.value ? Number(e.target.value) : null })} />
                  </label>
                  <label>Reclamo al proveedor
                    <select className={INPUT} value={aj.reclamo?.estado ?? ""}
                      onChange={(e) => setAj({ ...aj, reclamo: e.target.value ? { estado: e.target.value as (typeof ESTADOS_RECLAMO)[number], fecha: aj.reclamo?.fecha ?? hoyLima(), nota: aj.reclamo?.nota ?? "" } : null })}>
                      <option value="">Sin reclamo</option>
                      {ESTADOS_RECLAMO.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </label>
                  {aj.reclamo && (
                    <label>Fecha del reclamo
                      <input type="date" className={INPUT} value={aj.reclamo.fecha} onChange={(e) => setAj({ ...aj, reclamo: { ...aj.reclamo!, fecha: e.target.value } })} />
                    </label>
                  )}
                  <label className={aj.reclamo ? "" : "sm:col-span-2"}>Nota
                    <input className={INPUT} value={aj.nota ?? ""} maxLength={500} onChange={(e) => setAj({ ...aj, nota: e.target.value })} placeholder="Ej.: proveedor confirmó visita el lunes" />
                  </label>
                  <div className="sm:col-span-2 flex items-center justify-between gap-2">
                    <Guardado estado={estado} />
                    {idAjuste && (
                      <BotonBorrar texto="Quitar ajuste manual" onBorrar={() => borrar("garantias", idAjuste).then(onCambio).catch(() => {})} />
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-sm">{g.ajuste?.nota || ""}</p>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function SinGarantia({ filas, esAdmin, onCambio }: { filas: DatosGarantias["sinGarantia"]; esAdmin: boolean; onCambio: () => void }) {
  const [q, setQ] = useState("");
  const [meses, setMeses] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const vis = filas.filter((f) => !q || claveTexto(`${f.descripcion} ${f.refer} ${f.proveedor}`).includes(claveTexto(q))).slice(-200).reverse();
  async function agregar(id: number) {
    try {
      setError("");
      await enviar("garantias", { tipo: "garantia", datos: { correctivo_id: id, meses: Number(meses[id]) } });
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    }
  }
  return (
    <div className="p-3 space-y-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" className={`${INPUT_B} max-w-xs`} />
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="overflow-x-auto max-h-[28rem]">
        <table className="w-full text-sm">
          <tbody>
            {vis.map((f) => (
              <tr key={f.id} className="border-b border-line">
                <td className={TD}><RefTicket t={f} /></td>
                <td className={TD}>{corta(f.descripcion, 110)}</td>
                <td className={TD}>{f.proveedor ?? "—"}</td>
                <td className={`${TD} whitespace-nowrap`}>{formatoFecha(f.f_fin)}</td>
                {esAdmin && (
                  <td className={`${TD} whitespace-nowrap`}>
                    <input type="number" min={1} max={240} placeholder="meses" value={meses[f.id] ?? ""} className={`${INPUT_B} w-20 inline-block`}
                      onChange={(e) => setMeses({ ...meses, [f.id]: e.target.value })} />{" "}
                    <button type="button" className={BOTON} disabled={!Number(meses[f.id])} onClick={() => agregar(f.id)}>Agregar</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ───────── Agenda y contratistas ─────────

type DatosAgenda = {
  hoy: string; desde: string; hasta: string;
  enObra: TicketGestion[];
  porProgramar: TicketGestion[];
  contratistas: Registro<Contratista>[];
  permisos: Registro<Permiso>[];
  proveedores: { proveedor: string; n: number; ultimo: string | null }[];
};
const ICONO_RIESGO: Record<string, string> = {
  "Trabajo en altura": "🪜", "Trabajo en caliente": "🔥", "Riesgo eléctrico": "⚡", "Espacio confinado": "🕳",
};
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
function lunesDe(f: string) {
  const [y, m, d] = f.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return sumarDias(f, -dow, false);
}

export function Agenda() {
  const esAdmin = useMe()?.rol === "admin";
  const [vista, setVista] = useState<"semana" | "contratistas">("semana");
  const [lunes, setLunes] = useState(() => lunesDe(hoyLima()));
  const domingo = sumarDias(lunes, 6, false);
  const { data, error, recargar } = useApi<DatosAgenda>(`/api/gestion/agenda?desde=${lunes}&hasta=${domingo}`);
  const docs = useMemo(() => new Map((data?.contratistas ?? []).map((c) => [claveTexto(c.datos.proveedor), c])), [data]);
  const permisos = useMemo(() => new Map((data?.permisos ?? []).map((p) => [p.datos.correctivo_id, p.datos])), [data]);

  const hoy = data?.hoy ?? hoyLima();
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i, false));
  const enObra = data?.enObra ?? [];
  const alertasDe = (prov: string | null) => (prov ? alertasContratista(docs.get(claveTexto(prov))?.datos, hoy) : []);
  const riesgosDe = (t: TicketGestion) => permisos.get(t.id)?.riesgos ?? riesgosSugeridos(t.descripcion);
  const provSemana = [...new Set(enObra.map((t) => t.proveedor).filter(Boolean) as string[])];
  const provConAlerta = provSemana.filter((p) => alertasDe(p).some((a) => a.grave));
  const sinPermiso = enObra.filter((t) => riesgosDe(t).length > 0 && (permisos.get(t.id)?.estado ?? "Pendiente") === "Pendiente");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-line-strong overflow-hidden">
          {(["semana", "contratistas"] as const).map((v) => (
            <button key={v} type="button" onClick={() => setVista(v)}
              className={`px-3 py-1.5 text-sm font-medium ${vista === v ? "bg-ink text-white" : "bg-white hover:bg-concrete-dim"}`}>
              {v === "semana" ? "Agenda de la semana" : "Contratistas y documentos"}
            </button>
          ))}
        </div>
        {vista === "semana" && (
          <div className="flex items-center gap-1 ml-auto">
            <button type="button" className={BOTON} onClick={() => setLunes(sumarDias(lunes, -7, false))} aria-label="Semana anterior">◀</button>
            <button type="button" className={BOTON} onClick={() => setLunes(lunesDe(hoyLima()))}>Esta semana</button>
            <button type="button" className={BOTON} onClick={() => setLunes(sumarDias(lunes, 7, false))} aria-label="Semana siguiente">▶</button>
            <span className="text-sm text-ink-soft ml-2">{formatoFecha(lunes)} al {formatoFecha(domingo)}</span>
          </div>
        )}
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!data && !error && <Cargando />}
      {data && vista === "semana" && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
            <Kpi titulo="Trabajos en obra" valor={enObra.length} detalle="esta semana" />
            <Kpi titulo="Contratistas" valor={provSemana.length} detalle="distintos en el campus" />
            <Kpi titulo="Con documentos faltantes" valor={provConAlerta.length} tono={provConAlerta.length ? "text-danger" : ""} detalle="SCTR vencido o sin registrar" />
            <Kpi titulo="Riesgo sin permiso" valor={sinPermiso.length} tono={sinPermiso.length ? "text-danger" : ""} detalle="altura, caliente, eléctrico, confinado" />
            <Kpi titulo="Por programar" valor={data.porProgramar.length} detalle="con OC y sin fecha de inicio" />
          </div>

          <Seccion titulo="Calendario">
            <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-line">
              {dias.map((d, i) => {
                const del = enObra.filter((t) => {
                  const r = rangoTrabajo(t);
                  return r && r.desde <= d && r.hasta >= d;
                });
                return (
                  <div key={d} className={`min-h-28 p-2 ${d === hoy ? "bg-aviso-soft/60" : ""}`}>
                    <p className={`text-xs font-medium mb-1 ${d === hoy ? "text-amber-hover" : "text-ink-soft"}`}>
                      {DIAS[i]} {d.slice(8)}/{d.slice(5, 7)} {del.length ? `· ${del.length}` : ""}
                    </p>
                    <ul className="space-y-1">
                      {del.map((t) => {
                        const grave = alertasDe(t.proveedor).some((a) => a.grave);
                        return (
                          <li key={t.id} className={`text-xs rounded border px-1.5 py-1 ${grave ? "border-danger/40 bg-[var(--danger-soft)]" : "border-line bg-white"}`}>
                            <Link prefetch={false} href={`/correctivos/${t.id}`} className="font-mono">#{t.refer ?? t.id}</Link>{" "}
                            {riesgosDe(t).map((r) => <span key={r} title={r}>{ICONO_RIESGO[r]}</span>)}
                            <span className="block font-medium truncate" title={t.proveedor ?? ""}>{t.proveedor ?? "Sin proveedor"}</span>
                            <span className="block text-ink-soft truncate" title={t.descripcion}>{t.descripcion}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </Seccion>

          <Seccion titulo={`Trabajos de la semana y permisos de trabajo (${enObra.length})`}>
            {enObra.length === 0 ? (
              <p className="p-4 text-sm text-ink-soft">No hay trabajos con fechas en esta semana. Las fechas salen de cada ticket (inicio, fin o entrega de la OC).</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-page border-b border-line">
                    <tr><th className={TH}>Ticket</th><th className={TH}>Contratista</th><th className={TH}>Trabajo</th><th className={TH}>Fechas</th>
                      <th className={TH}>Riesgos</th><th className={TH}>Permiso de trabajo</th></tr>
                  </thead>
                  <tbody>
                    {enObra.map((t) => (
                      <FilaPermiso key={t.id} t={t} permiso={permisos.get(t.id)} alertas={alertasDe(t.proveedor)} esAdmin={esAdmin} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Seccion>

          {data.porProgramar.length > 0 && (
            <Seccion titulo={`Por programar (${data.porProgramar.length})`}>
              <ul className="divide-y divide-line text-sm">
                {data.porProgramar.map((t) => (
                  <li key={t.id} className="px-4 py-2 flex flex-wrap gap-x-3">
                    <RefTicket t={t} /> <span className="font-medium">{t.proveedor ?? "Sin proveedor"}</span>
                    {riesgosSugeridos(t.descripcion).map((r) => <span key={r} title={`${r}: tramita el permiso antes de empezar`}>{ICONO_RIESGO[r]}</span>)}
                    <span className="text-ink-soft">{t.estado}</span> <span className="flex-1 min-w-0">{corta(t.descripcion, 120)}</span>
                  </li>
                ))}
              </ul>
            </Seccion>
          )}
        </>
      )}
      {data && vista === "contratistas" && <Contratistas data={data} esAdmin={esAdmin} onCambio={recargar} />}
    </div>
  );
}

function FilaPermiso({ t, permiso, alertas, esAdmin }: {
  t: TicketGestion; permiso?: Permiso; alertas: { texto: string; grave: boolean }[]; esAdmin: boolean;
}) {
  const sugeridos = riesgosSugeridos(t.descripcion);
  const [p, setP] = useState<Permiso>(permiso ?? { correctivo_id: t.id, riesgos: sugeridos, estado: "Pendiente", numero: "", nota: "" });
  const estado = useAutoGuardar(p, (v) => enviar("agenda", { tipo: "permiso", datos: v }), esAdmin);
  const r = rangoTrabajo(t);
  return (
    <tr className="border-b border-line">
      <td className={TD}><RefTicket t={t} /></td>
      <td className={TD}>
        <span className="font-medium">{t.proveedor ?? "—"}</span>
        {alertas.map((a) => (
          <span key={a.texto} className={`block text-[11px] ${a.grave ? "text-danger" : "text-aviso"}`}>⚠ {a.texto}</span>
        ))}
      </td>
      <td className={`${TD} max-w-sm`}>{corta(t.descripcion, 110)}</td>
      <td className={`${TD} whitespace-nowrap text-xs`}>{r ? `${formatoFecha(r.desde)} → ${formatoFecha(r.hasta)}` : "—"}</td>
      <td className={TD}>
        <div className="flex flex-wrap gap-1">
          {RIESGOS.map((x) => {
            const on = p.riesgos.includes(x);
            return (
              <button key={x} type="button" disabled={!esAdmin} title={sugeridos.includes(x) ? `${x} (sugerido por la descripción)` : x}
                onClick={() => setP({ ...p, riesgos: on ? p.riesgos.filter((y) => y !== x) : [...p.riesgos, x] })}
                className={`text-[11px] rounded-full border px-2 py-0.5 ${on ? "bg-ink text-white border-ink" : "border-line-strong text-ink-soft"}`}>
                {ICONO_RIESGO[x]} {x.replace("Trabajo en ", "").replace("Riesgo ", "").replace("Espacio ", "")}
              </button>
            );
          })}
        </div>
      </td>
      <td className={`${TD} min-w-48`}>
        {p.riesgos.length === 0 ? <span className="text-xs text-ink-soft">No requiere</span> : (
          <div className="flex flex-col gap-1">
            <select className={`${INPUT} ${p.estado === "Pendiente" ? "border-danger text-danger" : ""}`} disabled={!esAdmin} value={p.estado}
              onChange={(e) => setP({ ...p, estado: e.target.value as Permiso["estado"] })}>
              {ESTADOS_PERMISO.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input className={INPUT} disabled={!esAdmin} placeholder="N° de permiso" value={p.numero ?? ""} maxLength={60}
              onChange={(e) => setP({ ...p, numero: e.target.value })} />
          </div>
        )}
        <Guardado estado={estado} />
      </td>
    </tr>
  );
}

function Contratistas({ data, esAdmin, onCambio }: { data: DatosAgenda; esAdmin: boolean; onCambio: () => void }) {
  const [q, setQ] = useState("");
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState("");
  const hoy = data.hoy;
  const filas = useMemo(() => {
    const m = new Map<string, { proveedor: string; n: number; reg?: Registro<Contratista> }>();
    for (const p of data.proveedores) m.set(claveTexto(p.proveedor), { proveedor: p.proveedor, n: p.n });
    for (const c of data.contratistas) {
      const k = claveTexto(c.datos.proveedor);
      m.set(k, { proveedor: m.get(k)?.proveedor ?? c.datos.proveedor, n: m.get(k)?.n ?? 0, reg: c });
    }
    return [...m.values()];
  }, [data]);
  const enSemana = new Set(data.enObra.map((t) => claveTexto(t.proveedor)));
  const vis = filas
    .map((f) => ({ ...f, alertas: alertasContratista(f.reg?.datos, hoy), semana: enSemana.has(claveTexto(f.proveedor)) }))
    .filter((f) => (!q || claveTexto(f.proveedor).includes(claveTexto(q))) && (!soloAlertas || f.alertas.some((a) => a.grave)))
    .sort((a, b) => Number(b.semana) - Number(a.semana) || b.n - a.n);
  return (
    <Seccion
      titulo={`Contratistas (${vis.length})`}
      extra={
        <div className="flex flex-wrap items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar contratista…" className={`${INPUT_B} w-56`} />
          <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} /> Solo con faltantes</label>
          {esAdmin && (
            <>
              <input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Otro contratista…" className={`${INPUT_B} w-48`} />
              <button type="button" className={BOTON} disabled={nuevo.trim().length < 2}
                onClick={() => enviar("agenda", { tipo: "contratista", datos: { proveedor: nuevo.trim(), documentos: [], personal: [] } }).then(() => { setNuevo(""); onCambio(); }).catch(() => {})}>
                Agregar
              </button>
            </>
          )}
        </div>
      }
    >
      <p className="px-4 pt-3 text-xs text-ink-soft">
        Obligatorios para entrar a trabajar: SCTR salud y SCTR pensión vigentes. Se avisa {30} días antes de que venzan. Los que trabajan esta semana van primero.
      </p>
      <ul className="divide-y divide-line">
        {vis.map((f) => {
          const k = claveTexto(f.proveedor);
          return (
            <li key={k} className="px-4 py-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{f.proveedor}</span>
                {f.semana && <span className="text-[11px] rounded bg-concrete-dim px-1.5">trabaja esta semana</span>}
                <span className="text-xs text-ink-soft">{f.n} ticket(s) en 2 años · {f.reg?.datos.personal.length ?? 0} persona(s) autorizada(s)</span>
                <span className="flex flex-wrap gap-1 flex-1">
                  {f.alertas.length === 0 ? <Chip s="al_dia" texto="Documentos al día" /> :
                    f.alertas.map((a) => <Chip key={a.texto} s={a.grave ? "vencido" : "por_vencer"} texto={a.texto} />)}
                </span>
                <button type="button" className={BOTON} onClick={() => setAbierto(abierto === k ? null : k)}>{abierto === k ? "Cerrar" : esAdmin ? "Editar" : "Ver"}</button>
              </div>
              {abierto === k && <EditorContratista inicial={f.reg?.datos ?? { proveedor: f.proveedor, documentos: [], personal: [] }} esAdmin={esAdmin} hoy={hoy} />}
            </li>
          );
        })}
      </ul>
    </Seccion>
  );
}

function EditorContratista({ inicial, esAdmin, hoy }: { inicial: Contratista; esAdmin: boolean; hoy: string }) {
  const [c, setC] = useState<Contratista>(inicial);
  const estado = useAutoGuardar(c, (v) => enviar("agenda", { tipo: "contratista", datos: v }), esAdmin);
  const docsFaltan = DOCUMENTOS_CONTRATISTA.filter((t) => t !== "Otro" && !c.documentos.some((d) => d.tipo === t));
  return (
    <div className="mt-2 grid gap-4 lg:grid-cols-2 text-sm bg-page/60 border border-line rounded-md p-3">
      <div>
        <p className="font-medium mb-1">Documentos</p>
        <table className="w-full">
          <tbody>
            {c.documentos.map((d, i) => (
              <tr key={i}>
                <td className="pr-1 py-0.5">
                  <select className={INPUT} disabled={!esAdmin} value={d.tipo}
                    onChange={(e) => setC({ ...c, documentos: c.documentos.map((x, j) => (j === i ? { ...x, tipo: e.target.value } : x)) })}>
                    {[...new Set([...DOCUMENTOS_CONTRATISTA, d.tipo])].map((x) => <option key={x}>{x}</option>)}
                  </select>
                </td>
                <td className="pr-1 py-0.5 w-36">
                  <input type="date" className={INPUT} disabled={!esAdmin} value={d.vence ?? ""}
                    onChange={(e) => setC({ ...c, documentos: c.documentos.map((x, j) => (j === i ? { ...x, vence: e.target.value || null } : x)) })} />
                </td>
                <td className="pr-1 py-0.5"><Chip s={semaforo(d.vence, hoy)} /></td>
                <td className="pr-1 py-0.5">
                  {esAdmin ? (
                    <input className={INPUT} placeholder="Enlace (SharePoint…)" value={d.enlace ?? ""}
                      onChange={(e) => setC({ ...c, documentos: c.documentos.map((x, j) => (j === i ? { ...x, enlace: e.target.value } : x)) })} />
                  ) : d.enlace ? <a href={d.enlace} target="_blank" rel="noreferrer" className="underline">Abrir</a> : null}
                </td>
                {esAdmin && <td><button type="button" className="text-ink-soft hover:text-danger px-1" aria-label="Quitar" onClick={() => setC({ ...c, documentos: c.documentos.filter((_, j) => j !== i) })}>✕</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {esAdmin && (
          <div className="flex flex-wrap gap-1 mt-1">
            {docsFaltan.map((t) => (
              <button key={t} type="button" className="text-xs border border-dashed border-line-strong rounded px-2 py-0.5 hover:bg-white"
                onClick={() => setC({ ...c, documentos: [...c.documentos, { tipo: t, vence: null, enlace: "" }] })}>+ {t}</button>
            ))}
            <button type="button" className="text-xs border border-dashed border-line-strong rounded px-2 py-0.5 hover:bg-white"
              onClick={() => setC({ ...c, documentos: [...c.documentos, { tipo: "Otro", vence: null, enlace: "" }] })}>+ Otro</button>
          </div>
        )}
      </div>
      <div>
        <p className="font-medium mb-1">Personal autorizado ({c.personal.length})</p>
        <ul className="space-y-1">
          {c.personal.map((x, i) => (
            <li key={i} className="flex gap-1">
              <input className={INPUT} disabled={!esAdmin} placeholder="Nombre" value={x.nombre}
                onChange={(e) => setC({ ...c, personal: c.personal.map((y, j) => (j === i ? { ...y, nombre: e.target.value } : y)) })} />
              <input className={`${INPUT_B} w-40`} disabled={!esAdmin} placeholder="Cargo" value={x.cargo ?? ""}
                onChange={(e) => setC({ ...c, personal: c.personal.map((y, j) => (j === i ? { ...y, cargo: e.target.value } : y)) })} />
              {esAdmin && <button type="button" className="text-ink-soft hover:text-danger px-1" aria-label="Quitar" onClick={() => setC({ ...c, personal: c.personal.filter((_, j) => j !== i) })}>✕</button>}
            </li>
          ))}
        </ul>
        {esAdmin && (
          <button type="button" className="text-xs border border-dashed border-line-strong rounded px-2 py-0.5 mt-1 hover:bg-white"
            onClick={() => setC({ ...c, personal: [...c.personal, { nombre: "", cargo: "" }] })}>+ Persona</button>
        )}
        <div className="grid gap-2 sm:grid-cols-2 mt-3">
          <label>Contacto<input className={INPUT} disabled={!esAdmin} value={c.contacto ?? ""} onChange={(e) => setC({ ...c, contacto: e.target.value })} placeholder="Supervisor, teléfono" /></label>
          <label>Notas<input className={INPUT} disabled={!esAdmin} value={c.notas ?? ""} onChange={(e) => setC({ ...c, notas: e.target.value })} /></label>
        </div>
        <div className="mt-2"><Guardado estado={estado} /></div>
      </div>
    </div>
  );
}

// ───────── Presupuesto ─────────

type DatosPresupuesto = {
  hoy: string; anio: number;
  lineas: Registro<LineaPresupuesto>[];
  gasto: GastoCuenta[];
  materiales: { mes: number; n: number; total: number }[];
  anios: number[];
};

export function Presupuesto() {
  const esAdmin = useMe()?.rol === "admin";
  const [anio, setAnio] = useState(() => Number(hoyLima().slice(0, 4)));
  const { data, error, recargar } = useApi<DatosPresupuesto>(`/api/gestion/presupuesto?anio=${anio}`);
  const [nueva, setNueva] = useState("");
  const [extra, setExtra] = useState<string[]>([]);

  const filas = useMemo(() => {
    if (!data) return [];
    const m = new Map<string, { cuenta: string; asignado: number | null; comprometido: number; ejecutado: number; n: number; porMes: number[] }>();
    const fila = (cuenta: string) => {
      const k = claveTexto(cuenta);
      if (!m.has(k)) m.set(k, { cuenta, asignado: null, comprometido: 0, ejecutado: 0, n: 0, porMes: Array(12).fill(0) });
      return m.get(k)!;
    };
    for (const l of data.lineas) fila(l.datos.cuenta).asignado = l.datos.monto;
    for (const g of data.gasto) {
      const f = fila(g.cuenta);
      f.comprometido += g.comprometido;
      f.ejecutado += g.ejecutado;
      f.n += g.n;
      f.porMes[g.mes - 1] += g.comprometido + g.ejecutado;
    }
    for (const c of extra) fila(c);
    return [...m.values()].sort((a, b) => (b.asignado ?? 0) - (a.asignado ?? 0) || b.comprometido + b.ejecutado - (a.comprometido + a.ejecutado));
  }, [data, extra]);

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;

  const asignado = filas.reduce((s, f) => s + (f.asignado ?? 0), 0);
  const gastado = filas.reduce((s, f) => s + f.comprometido + f.ejecutado, 0);
  const ejecutado = filas.reduce((s, f) => s + f.ejecutado, 0);
  const mat = data.materiales.reduce((s, x) => s + x.total, 0);
  const anioActual = Number(data.hoy.slice(0, 4));
  const mesesTranscurridos = anio < anioActual ? 12 : anio > anioActual ? 0 : Number(data.hoy.slice(5, 7));
  const proyeccion = mesesTranscurridos > 0 ? (gastado / mesesTranscurridos) * 12 : 0;
  const porMes = Array.from({ length: 12 }, (_, i) => filas.reduce((s, f) => s + f.porMes[i], 0));
  const maxMes = Math.max(1, ...porMes, asignado / 12);
  const pct = asignado ? gastado / asignado : 0;
  const alertas = filas.filter((f) => f.asignado && (f.comprometido + f.ejecutado) / f.asignado >= ALERTA_PRESUPUESTO);
  const anios = [...new Set([anioActual + 1, anioActual, ...data.anios])].sort((a, b) => b - a);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm">Año{" "}
          <select value={anio} onChange={(e) => setAnio(Number(e.target.value))} className={`${INPUT_B} w-28 inline-block`}>
            {anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <p className="text-xs text-ink-soft">
          Gasto = monto de los tickets del año (por fecha de OC; si no tiene, por fecha de registro). Comprometido: con monto y aún sin finalizar. Ejecutado: finalizado.
        </p>
      </div>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Presupuesto" valor={soles(asignado)} detalle={asignado ? `${filas.filter((f) => f.asignado).length} cuenta(s)` : "aún sin cargar"} />
        <Kpi titulo="Gastado" valor={soles(gastado)} detalle={asignado ? `${Math.round(pct * 100)} % del presupuesto` : `${filas.reduce((s, f) => s + f.n, 0)} ticket(s)`}
          tono={pct >= 1 ? "text-danger" : pct >= ALERTA_PRESUPUESTO ? "text-aviso" : ""} />
        <Kpi titulo="Disponible" valor={soles(Math.max(0, asignado - gastado))} detalle={`ejecutado ${soles(ejecutado)}`} />
        <Kpi titulo="Al ritmo actual" valor={soles(proyeccion)} detalle={asignado ? `cerrarías el año en ${Math.round((proyeccion / asignado) * 100)} %` : "proyección del año"}
          tono={asignado && proyeccion > asignado ? "text-danger" : ""} />
        <Kpi titulo="Materiales pedidos" valor={soles(mat)} detalle={`${data.materiales.reduce((s, x) => s + x.n, 0)} solicitud(es), sin IGV`} />
      </div>
      {alertas.length > 0 && (
        <Aviso tono="error">
          {alertas.map((f) => `${f.cuenta}: ${Math.round(((f.comprometido + f.ejecutado) / f.asignado!) * 100)} % usado`).join(" · ")}
          {" "}— a partir del {Math.round(ALERTA_PRESUPUESTO * 100)} % conviene revisar antes de aprobar más gastos.
        </Aviso>
      )}

      <Seccion titulo="Gasto por mes">
        <div className="px-4 py-3">
          <div className="flex items-end gap-1 sm:gap-2 h-44">
            {porMes.map((v, i) => (
              <div key={i} className="flex-1 flex flex-col items-center justify-end h-full" title={`${MESES[i]}: ${soles(v)}`}>
                <span className="text-[10px] text-ink-soft tabular-nums mb-0.5">{v ? Math.round(v / 1000) + "k" : ""}</span>
                <div className="w-full relative" style={{ height: `${(v / maxMes) * 100}%` }}>
                  <div className={`absolute inset-0 rounded-t ${asignado && v > asignado / 12 ? "bg-amber" : "bg-slate-ink"}`} />
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-1 sm:gap-2 border-t border-line mt-1 pt-1">
            {MESES.map((m) => <span key={m} className="flex-1 text-center text-[11px] text-ink-soft">{m}</span>)}
          </div>
          {asignado > 0 && <p className="text-xs text-ink-soft mt-2">En rojo, los meses que superan la doceava parte del presupuesto ({soles(asignado / 12)}).</p>}
        </div>
      </Seccion>

      <Seccion
        titulo="Por cuenta"
        extra={esAdmin ? (
          <div className="flex gap-2">
            <input value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Agregar cuenta…" className={`${INPUT_B} w-52`} />
            <button type="button" className={BOTON} disabled={nueva.trim().length < 2} onClick={() => { setExtra([...extra, nueva.trim()]); setNueva(""); }}>Agregar</button>
          </div>
        ) : undefined}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-page border-b border-line">
              <tr><th className={TH}>Cuenta</th><th className={TH}>Presupuesto {anio}</th><th className={TH}>Comprometido</th><th className={TH}>Ejecutado</th>
                <th className={TH}>Usado</th><th className={TH}>Disponible</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => <FilaPresupuesto key={claveTexto(f.cuenta) + anio} anio={anio} f={f} esAdmin={esAdmin} onCambio={recargar} />)}
              {filas.length === 0 && <tr><td colSpan={6} className="p-4 text-ink-soft">Sin gastos ni presupuesto en {anio}.</td></tr>}
            </tbody>
          </table>
        </div>
      </Seccion>
    </div>
  );
}

function FilaPresupuesto({ anio, f, esAdmin, onCambio }: {
  anio: number; f: { cuenta: string; asignado: number | null; comprometido: number; ejecutado: number; n: number }; esAdmin: boolean; onCambio: () => void;
}) {
  const [valor, setValor] = useState(f.asignado === null ? "" : String(f.asignado));
  const estado = useAutoGuardar(valor, async (v) => {
    if (v === "" || Number.isNaN(Number(v))) return;
    await enviar("presupuesto", { tipo: "presupuesto", datos: { anio, cuenta: f.cuenta, monto: Number(v) } });
    onCambio();
  }, esAdmin, 1500);
  const usado = f.comprometido + f.ejecutado;
  const asig = Number(valor) || 0;
  const p = asig ? usado / asig : 0;
  return (
    <tr className="border-b border-line">
      <td className={TD}><span className="font-medium">{f.cuenta}</span><span className="block text-xs text-ink-soft">{f.n} ticket(s)</span></td>
      <td className={`${TD} w-44`}>
        {esAdmin ? (
          <input type="number" min={0} step="0.01" className={INPUT} value={valor} placeholder="S/ asignado" onChange={(e) => setValor(e.target.value)} />
        ) : soles(f.asignado)}
        <Guardado estado={estado} />
      </td>
      <td className={`${TD} tabular-nums`}>{soles(f.comprometido)}</td>
      <td className={`${TD} tabular-nums`}>{soles(f.ejecutado)}</td>
      <td className={`${TD} min-w-40`}>
        {asig ? (
          <>
            <div className="h-2 bg-concrete-dim rounded overflow-hidden">
              <div className={`h-full ${p >= 1 ? "bg-danger" : p >= ALERTA_PRESUPUESTO ? "bg-aviso" : "bg-teal"}`} style={{ width: `${Math.min(100, p * 100)}%` }} />
            </div>
            <span className={`text-xs tabular-nums ${p >= ALERTA_PRESUPUESTO ? "text-danger font-medium" : "text-ink-soft"}`}>{Math.round(p * 100)} %</span>
          </>
        ) : <span className="text-xs text-ink-soft">sin presupuesto</span>}
      </td>
      <td className={`${TD} tabular-nums ${asig && usado > asig ? "text-danger" : ""}`}>{asig ? soles(asig - usado) : "—"}</td>
    </tr>
  );
}

// ───────── Preventivos contratados ─────────

type FiltroP = "todos" | "vencido" | "por_vencer" | "itse";
const PREVENTIVO_VACIO: Preventivo = {
  servicio: "", categoria: "Otro", proveedor: "", frecuencia_meses: 6, ultimo: null, ubicacion: "", itse: false,
  contrato: "", monto: null, enlace: "", notas: "", activo: true, historial: [],
};

export function Preventivos() {
  const me = useMe();
  const esAdmin = me?.rol === "admin";
  const campus = me?.campus;
  const { data, error, recargar } = useApi<{ hoy: string; preventivos: Registro<Preventivo>[] }>("/api/gestion/preventivos");
  const [filtro, setFiltro] = useState<FiltroP>("todos");
  const [cat, setCat] = useState("");
  const [abierto, setAbierto] = useState<number | null>(null);
  const [agregar, setAgregar] = useState<"" | "uno" | "sugeridos">("");
  const hoy = data?.hoy ?? hoyLima();
  const activos = (data?.preventivos ?? []).filter((p) => p.datos.activo !== false);
  const estadoDe = (p: Preventivo): Semaforo => (p.ultimo ? semaforo(proximoPreventivo(p), hoy) : "sin_dato");
  const kpi = {
    vencido: activos.filter((p) => estadoDe(p.datos) === "vencido" || estadoDe(p.datos) === "sin_dato").length,
    por_vencer: activos.filter((p) => estadoDe(p.datos) === "por_vencer").length,
    al_dia: activos.filter((p) => estadoDe(p.datos) === "al_dia").length,
    itse: activos.filter((p) => p.datos.itse && estadoDe(p.datos) !== "al_dia").length,
  };
  const lista = (data?.preventivos ?? [])
    .filter((p) => {
      const e = estadoDe(p.datos);
      if (filtro === "vencido" && e !== "vencido" && e !== "sin_dato") return false;
      if (filtro === "por_vencer" && e !== "por_vencer") return false;
      if (filtro === "itse" && !(p.datos.itse && e !== "al_dia")) return false;
      if (filtro !== "todos" && p.datos.activo === false) return false;
      return !cat || p.datos.categoria === cat;
    })
    .sort((a, b) => Number(b.datos.activo !== false) - Number(a.datos.activo !== false) || (proximoPreventivo(a.datos) ?? "0").localeCompare(proximoPreventivo(b.datos) ?? "0"));
  const meses = Array.from({ length: 12 }, (_, i) => sumarMeses(`${hoy.slice(0, 7)}-01`, i).slice(0, 7));

  function exportar() {
    descargarExcelInventario(
      [
        { titulo: "Servicio", ancho: 44 }, { titulo: "Categoría", ancho: 24 }, { titulo: "Proveedor", ancho: 28 }, { titulo: "Frecuencia (meses)", ancho: 10 },
        { titulo: "Último", ancho: 11 }, { titulo: "Próximo", ancho: 11 }, { titulo: "Estado", ancho: 11 }, { titulo: "ITSE", ancho: 6 },
        { titulo: "Ubicación", ancho: 24 }, { titulo: "Contrato", ancho: 14 }, { titulo: "Monto", ancho: 12 }, { titulo: "Informe / certificado", ancho: 40 },
      ],
      lista.map(({ datos: p }) => [
        p.servicio, p.categoria, p.proveedor ?? "", p.frecuencia_meses, p.ultimo, proximoPreventivo(p), p.activo === false ? "Inactivo" : SEMAFORO_TEXTO[estadoDe(p)],
        p.itse ? "Sí" : "", p.ubicacion ?? "", p.contrato ?? "", p.monto ?? null, p.enlace ?? "",
      ]),
      { titulo: `Mantenimientos preventivos contratados · ${nombreCampus(campus)}`, detalle: `Al ${formatoFecha(hoy)} · ${lista.length} servicio(s)` },
      "preventivos-contratados",
      "Preventivos"
    );
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;
  const ya = new Set<string>(data.preventivos.map((p) => claveTexto(p.datos.servicio)));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Servicios activos" valor={activos.length} activo={filtro === "todos"} onClick={() => setFiltro("todos")} />
        <Kpi titulo="Vencidos o sin registro" valor={kpi.vencido} tono={kpi.vencido ? "text-danger" : ""} activo={filtro === "vencido"} onClick={() => setFiltro("vencido")} />
        <Kpi titulo="Vencen en 30 días" valor={kpi.por_vencer} tono={kpi.por_vencer ? "text-aviso" : ""} activo={filtro === "por_vencer"} onClick={() => setFiltro("por_vencer")} />
        <Kpi titulo="Al día" valor={kpi.al_dia} tono="text-teal" />
        <Kpi titulo="ITSE pendientes" valor={kpi.itse} detalle="lo que revisa Defensa Civil" tono={kpi.itse ? "text-danger" : ""} activo={filtro === "itse"} onClick={() => setFiltro("itse")} />
      </div>

      <Seccion
        titulo={`Servicios (${lista.length})`}
        extra={
          <div className="flex flex-wrap gap-2">
            <select value={cat} onChange={(e) => setCat(e.target.value)} className={`${INPUT_B} w-52`}>
              <option value="">Todas las categorías</option>
              {CATEGORIAS_PREVENTIVO.map((c) => <option key={c}>{c}</option>)}
            </select>
            <button type="button" className={BOTON} onClick={exportar} disabled={!lista.length}>Descargar Excel</button>
            {esAdmin && <button type="button" className={BOTON} onClick={() => setAgregar(agregar === "uno" ? "" : "uno")}>+ Servicio</button>}
            {esAdmin && <button type="button" className={BOTON} onClick={() => setAgregar(agregar === "sugeridos" ? "" : "sugeridos")}>+ Servicios sugeridos</button>}
          </div>
        }
      >
        {agregar === "uno" && <NuevoPreventivo onListo={() => { setAgregar(""); recargar(); }} />}
        {agregar === "sugeridos" && <Sugeridos ya={ya} onListo={() => { setAgregar(""); recargar(); }} />}
        {data.preventivos.length === 0 && agregar === "" && (
          <p className="p-4 text-sm text-ink-soft">
            Aún no hay servicios. Usa “+ Servicios sugeridos” para cargar los más comunes (puertas cortafuego, ascensores, pozos a tierra,
            cisternas, extintores…) y luego indica la fecha del último servicio de cada uno.
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            {lista.length > 0 && (
              <thead className="bg-page border-b border-line">
                <tr><th className={TH}>Servicio</th><th className={TH}>Proveedor</th><th className={TH}>Cada</th><th className={TH}>Último</th>
                  <th className={TH}>Próximo</th><th className={TH}>Informe</th><th className={TH}></th></tr>
              </thead>
            )}
            <tbody>
              {lista.map((r) => (
                <FilaPreventivo key={r.id} r={r} hoy={hoy} esAdmin={esAdmin} abierto={abierto === r.id}
                  onAbrir={() => setAbierto(abierto === r.id ? null : r.id)} onCambio={recargar} />
              ))}
            </tbody>
          </table>
        </div>
      </Seccion>

      {activos.length > 0 && (
        <Seccion titulo="Calendario de los próximos 12 meses">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className={TH}>Servicio</th>
                  {meses.map((m) => <th key={m} className="px-1 py-2 text-center font-medium text-ink-soft">{MESES[Number(m.slice(5)) - 1]}<br />{m.slice(2, 4)}</th>)}
                </tr>
              </thead>
              <tbody>
                {activos.map(({ id, datos: p }) => {
                  const toca = new Set<string>();
                  const prox = proximoPreventivo(p);
                  const prog = p.programado && p.programado >= hoy ? p.programado.slice(0, 7) : null;
                  if (prox) for (let f = prox, i = 0; i < 24 && f.slice(0, 7) <= meses[11]; f = sumarMeses(f, p.frecuencia_meses), i++) toca.add(f.slice(0, 7));
                  const atrasado = !p.ultimo || (prox && prox < hoy);
                  return (
                    <tr key={id} className="border-b border-line">
                      <td className="px-3 py-1.5 whitespace-nowrap">{corta(p.servicio, 46)} {p.itse && <span className="text-[10px] text-danger font-medium">ITSE</span>}</td>
                      {meses.map((m, i) => (
                        <td key={m} className="text-center px-1">
                          {prog === m ? <span title={`Programado el ${formatoFecha(p.programado!)}`} className="inline-block w-3 h-3 rounded-sm bg-teal" /> :
                            i === 0 && atrasado ? <span title="Atrasado" className="inline-block w-3 h-3 rounded-full bg-danger" /> :
                            toca.has(m) ? <span title={`Toca en ${m}`} className="inline-block w-3 h-3 rounded-full bg-slate-ink" /> : null}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-2 text-xs text-ink-soft">● toca ese mes · <span className="text-teal">■</span> visita programada · <span className="text-danger">●</span> atrasado o sin fecha del último servicio.</p>
        </Seccion>
      )}

      {activos.length > 0 && <CumplimientoProveedores activos={activos} />}
    </div>
  );
}

function FilaPreventivo({ r, hoy, esAdmin, abierto, onAbrir, onCambio }: {
  r: Registro<Preventivo>; hoy: string; esAdmin: boolean; abierto: boolean; onAbrir: () => void; onCambio: () => void;
}) {
  const p = r.datos;
  const prox = proximoPreventivo(p);
  const s: Semaforo = p.ultimo ? semaforo(prox, hoy) : "sin_dato";
  const inactivo = p.activo === false;
  return (
    <>
      <tr className={`border-b border-line ${inactivo ? "opacity-50" : ""}`}>
        <td className={TD}>
          <span className="font-medium">{p.servicio}</span> {p.itse && <span className="text-[10px] rounded bg-danger-soft text-danger px-1 font-medium">ITSE</span>}
          <span className="block text-xs text-ink-soft">{p.categoria}{p.ubicacion ? ` · ${p.ubicacion}` : ""}</span>
        </td>
        <td className={TD}>{p.proveedor || "—"}</td>
        <td className={`${TD} whitespace-nowrap`}>{p.frecuencia_meses} {p.frecuencia_meses === 1 ? "mes" : "meses"}</td>
        <td className={`${TD} whitespace-nowrap`}>{formatoFecha(p.ultimo)}</td>
        <td className={`${TD} whitespace-nowrap`}>
          {prox ? formatoFecha(prox) : "—"}{" "}
          {p.programado && !inactivo && <span className="block text-[11px] text-teal">programado {formatoFecha(p.programado)}</span>}
          {!inactivo && <Chip s={s} texto={s === "sin_dato" ? "Sin registro" : s === "vencido" ? `Vencido ${-diasEntre(hoy, prox!)} d` : s === "por_vencer" ? `En ${diasEntre(hoy, prox!)} d` : "Al día"} />}
        </td>
        <td className={TD}>{p.enlace ? <a href={p.enlace} target="_blank" rel="noreferrer" className="underline">Abrir</a> : "—"}</td>
        <td className={TD}><button type="button" className={BOTON} onClick={onAbrir}>{abierto ? "Cerrar" : esAdmin ? "Gestionar" : "Ver"}</button></td>
      </tr>
      {abierto && (
        <tr className="border-b border-line bg-page/60">
          <td colSpan={7} className="px-3 py-3">
            <DetallePreventivo r={r} esAdmin={esAdmin} onCambio={onCambio} />
          </td>
        </tr>
      )}
    </>
  );
}

function CamposPreventivo({ p, set, esAdmin }: { p: Preventivo; set: (p: Preventivo) => void; esAdmin: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm">
      <label className="lg:col-span-2">Servicio<input className={INPUT} disabled={!esAdmin} value={p.servicio} maxLength={200} onChange={(e) => set({ ...p, servicio: e.target.value })} /></label>
      <label>Categoría
        <select className={INPUT} disabled={!esAdmin} value={p.categoria} onChange={(e) => set({ ...p, categoria: e.target.value })}>
          {[...new Set([...CATEGORIAS_PREVENTIVO, p.categoria])].map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>Frecuencia (meses)<input type="number" min={1} max={120} className={INPUT} disabled={!esAdmin} value={p.frecuencia_meses || ""} onChange={(e) => set({ ...p, frecuencia_meses: Number(e.target.value) })} /></label>
      <label>Proveedor<input className={INPUT} disabled={!esAdmin} value={p.proveedor ?? ""} onChange={(e) => set({ ...p, proveedor: e.target.value })} /></label>
      <label>Último servicio<input type="date" className={INPUT} disabled={!esAdmin} value={p.ultimo ?? ""} max={hoyLima()} onChange={(e) => set({ ...p, ultimo: e.target.value || null })} /></label>
      <label>Ubicación<input className={INPUT} disabled={!esAdmin} value={p.ubicacion ?? ""} onChange={(e) => set({ ...p, ubicacion: e.target.value })} placeholder="Ej.: Pabellón A, sótano" /></label>
      <label>N° de contrato / OC<input className={INPUT} disabled={!esAdmin} value={p.contrato ?? ""} onChange={(e) => set({ ...p, contrato: e.target.value })} /></label>
      <label>Monto por servicio (S/)<input type="number" min={0} step="0.01" className={INPUT} disabled={!esAdmin} value={p.monto ?? ""} onChange={(e) => set({ ...p, monto: e.target.value === "" ? null : Number(e.target.value) })} /></label>
      <label className="lg:col-span-2">Enlace al último informe o certificado<input className={INPUT} disabled={!esAdmin} value={p.enlace ?? ""} onChange={(e) => set({ ...p, enlace: e.target.value })} placeholder="https://…sharepoint.com/…" /></label>
      <label>Próxima visita programada<input type="date" className={INPUT} disabled={!esAdmin} value={p.programado ?? ""} onChange={(e) => set({ ...p, programado: e.target.value || null })} /></label>
      <label className="flex items-center gap-2 mt-5"><input type="checkbox" disabled={!esAdmin} checked={p.itse} onChange={(e) => set({ ...p, itse: e.target.checked })} /> Lo revisa la ITSE</label>
      <label className="flex items-center gap-2 mt-5"><input type="checkbox" disabled={!esAdmin} checked={p.activo !== false} onChange={(e) => set({ ...p, activo: e.target.checked })} /> Activo</label>
      <label className="sm:col-span-2 lg:col-span-4">Notas<input className={INPUT} disabled={!esAdmin} value={p.notas ?? ""} onChange={(e) => set({ ...p, notas: e.target.value })} /></label>
    </div>
  );
}

function DetallePreventivo({ r, esAdmin, onCambio }: { r: Registro<Preventivo>; esAdmin: boolean; onCambio: () => void }) {
  const [p, setP] = useState<Preventivo>(r.datos);
  const valido = p.servicio.trim().length > 0 && p.frecuencia_meses >= 1;
  const estado = useAutoGuardar(p, (v) => enviar("preventivos", { tipo: "preventivo", id: r.id, datos: v }).then(onCambio), esAdmin && valido);
  const [hecho, setHecho] = useState({ fecha: hoyLima(), nota: "", enlace: "" });
  const [msg, setMsg] = useState("");
  async function registrar() {
    try {
      setMsg("");
      const d = await enviar<Registro<Preventivo>>("preventivos", { id: r.id, ...hecho }, "realizado");
      setP({ ...p, ultimo: d.datos.ultimo, historial: d.datos.historial });
      setHecho({ fecha: hoyLima(), nota: "", enlace: "" });
      setMsg("Registrado ✓");
      onCambio();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo registrar");
    }
  }
  return (
    <div className="space-y-3">
      <CamposPreventivo p={p} set={setP} esAdmin={esAdmin} />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-3">
          <Guardado estado={estado} />
          <button type="button" className={BOTON} onClick={() => imprimirOrdenPreventiva(p)}>Orden de trabajo (imprimir)</button>
        </span>
        {esAdmin && <BotonBorrar texto="Borrar servicio" onBorrar={() => borrar("preventivos", r.id).then(onCambio).catch(() => {})} />}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {esAdmin && (
          <div className="border border-line rounded-md bg-white p-3 text-sm space-y-2">
            <p className="font-medium">Registrar servicio realizado</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label>Fecha<input type="date" className={INPUT} max={hoyLima()} value={hecho.fecha} onChange={(e) => setHecho({ ...hecho, fecha: e.target.value })} /></label>
              <label className="sm:col-span-2">Enlace al informe<input className={INPUT} value={hecho.enlace} onChange={(e) => setHecho({ ...hecho, enlace: e.target.value })} placeholder="https://…" /></label>
              <label className="sm:col-span-3">Nota<input className={INPUT} value={hecho.nota} onChange={(e) => setHecho({ ...hecho, nota: e.target.value })} placeholder="Observaciones del proveedor" /></label>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className={BOTON_P} disabled={!hecho.fecha} onClick={registrar}>Registrar</button>
              {msg && <span className="text-xs text-ink-soft">{msg}</span>}
            </div>
          </div>
        )}
        <div className="text-sm">
          <p className="font-medium mb-1">Historial ({p.historial.length})</p>
          {p.historial.length === 0 ? <p className="text-ink-soft">Sin servicios registrados todavía.</p> : (
            <ul className="space-y-1">
              {[...p.historial].sort((a, b) => b.fecha.localeCompare(a.fecha)).map((h, i) => (
                <li key={i}>
                  <b>{formatoFecha(h.fecha)}</b> {h.nota ? `· ${h.nota}` : ""} {h.enlace && <a href={h.enlace} target="_blank" rel="noreferrer" className="underline">informe</a>}
                  {h.usuario && <span className="text-xs text-ink-soft"> · {h.usuario}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function NuevoPreventivo({ onListo }: { onListo: () => void }) {
  const [p, setP] = useState<Preventivo>(PREVENTIVO_VACIO);
  const [msg, setMsg] = useState("");
  return (
    <div className="p-3 border-b border-line bg-page/60 space-y-2">
      <CamposPreventivo p={p} set={setP} esAdmin />
      <div className="flex items-center gap-2">
        <button type="button" className={BOTON_P} disabled={!p.servicio.trim() || !p.frecuencia_meses}
          onClick={() => enviar("preventivos", { tipo: "preventivo", datos: p }).then(onListo).catch((e) => setMsg(e.message))}>Agregar servicio</button>
        {msg && <span className="text-xs text-danger">{msg}</span>}
      </div>
    </div>
  );
}

function Sugeridos({ ya, onListo }: { ya: Set<string>; onListo: () => void }) {
  const libres = SERVICIOS_SUGERIDOS.filter((s) => !ya.has(claveTexto(s.servicio)));
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(libres.map((s) => s.servicio)));
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState("");
  async function agregar() {
    setOcupado(true);
    try {
      for (const s of libres.filter((x) => marcados.has(x.servicio))) {
        await enviar("preventivos", { tipo: "preventivo", datos: { ...PREVENTIVO_VACIO, ...s } });
      }
      onListo();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo agregar");
    } finally {
      setOcupado(false);
    }
  }
  if (libres.length === 0) return <p className="p-3 text-sm text-ink-soft border-b border-line">Ya están todos los servicios sugeridos.</p>;
  return (
    <div className="p-3 border-b border-line bg-page/60 text-sm space-y-2">
      <p className="text-ink-soft">Frecuencias de referencia: ajústalas a tu contrato y a la norma vigente después de agregarlos.</p>
      <div className="grid gap-1 sm:grid-cols-2">
        {libres.map((s) => (
          <label key={s.servicio} className="flex items-center gap-2">
            <input type="checkbox" checked={marcados.has(s.servicio)}
              onChange={(e) => { const n = new Set(marcados); if (e.target.checked) n.add(s.servicio); else n.delete(s.servicio); setMarcados(n); }} />
            {s.servicio} <span className="text-xs text-ink-soft">cada {s.frecuencia_meses} m{s.itse ? " · ITSE" : ""}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={BOTON_P} disabled={ocupado || marcados.size === 0} onClick={agregar}>{ocupado ? "Agregando…" : `Agregar ${marcados.size}`}</button>
        {msg && <span className="text-xs text-danger">{msg}</span>}
      </div>
    </div>
  );
}

// ───────── Reportes por QR ─────────

type FilaRep = Registro<Reporte> & { creado_en: string; foto_id: number | null };
type FiltroR = "pendientes" | (typeof ESTADOS_REPORTE)[number] | "todos";

export function Reportes() {
  const esAdmin = useMe()?.rol === "admin";
  const { data, error, recargar } = useApi<{ hoy: string; reportes: FilaRep[] }>("/api/gestion/reportes");
  const [filtro, setFiltro] = useState<FiltroR>("pendientes");
  const [cat, setCat] = useState("");
  const [verQr, setVerQr] = useState(false);
  const reps = data?.reportes ?? [];
  const cuenta = (e: string) => reps.filter((r) => r.datos.estado === e).length;
  const hace30 = sumarDias(data?.hoy ?? hoyLima(), -30, false);
  const vis = reps.filter((r) => {
    if (filtro === "pendientes" && r.datos.estado !== "Nuevo" && r.datos.estado !== "En atención") return false;
    if (filtro !== "pendientes" && filtro !== "todos" && r.datos.estado !== filtro) return false;
    return !cat || r.datos.categoria === cat;
  });
  const porCat = CATEGORIAS_REPORTE.map((c) => ({ c, n: reps.filter((r) => r.datos.categoria === c && r.creado_en.slice(0, 10) >= hace30).length })).filter((x) => x.n);

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Pendientes" valor={cuenta("Nuevo") + cuenta("En atención")} activo={filtro === "pendientes"} onClick={() => setFiltro("pendientes")} />
        <Kpi titulo="Nuevos" valor={cuenta("Nuevo")} tono={cuenta("Nuevo") ? "text-danger" : ""} detalle="sin revisar" activo={filtro === "Nuevo"} onClick={() => setFiltro("Nuevo")} />
        <Kpi titulo="En atención" valor={cuenta("En atención")} activo={filtro === "En atención"} onClick={() => setFiltro("En atención")} />
        <Kpi titulo="Resueltos" valor={cuenta("Resuelto")} activo={filtro === "Resuelto"} onClick={() => setFiltro("Resuelto")} />
        <Kpi titulo="Todos" valor={reps.length} detalle={`${reps.filter((r) => r.creado_en.slice(0, 10) >= hace30).length} en 30 días`} activo={filtro === "todos"} onClick={() => setFiltro("todos")} />
      </div>
      {porCat.length > 0 && (
        <div className="flex flex-wrap gap-1 text-xs">
          <span className="text-ink-soft mr-1">Últimos 30 días:</span>
          {porCat.map((x) => (
            <button key={x.c} type="button" onClick={() => setCat(cat === x.c ? "" : x.c)}
              className={`rounded-full border px-2 py-0.5 ${cat === x.c ? "bg-ink text-white border-ink" : "border-line-strong bg-white"}`}>{x.c} · {x.n}</button>
          ))}
        </div>
      )}

      <Seccion
        titulo={`Bandeja (${vis.length})`}
        extra={esAdmin ? <button type="button" className={BOTON} onClick={() => setVerQr(!verQr)}>{verQr ? "Cerrar" : "Imprimir QR de ambientes"}</button> : undefined}
      >
        {verQr && <GeneradorQr />}
        {vis.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">
            No hay reportes en este grupo. Cualquier persona puede reportar una falla escaneando el QR pegado en el ambiente
            (o entrando a <span className="font-mono">/reportar</span>), sin iniciar sesión.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {vis.map((r) => <FilaReporte key={r.id} r={r} esAdmin={esAdmin} onCambio={recargar} />)}
          </ul>
        )}
      </Seccion>
    </div>
  );
}

function FilaReporte({ r, esAdmin, onCambio }: { r: FilaRep; esAdmin: boolean; onCambio: () => void }) {
  const [v, setV] = useState({ estado: r.datos.estado, ticket_texto: r.datos.ticket_texto ?? "", nota: r.datos.nota ?? "" });
  const estado = useAutoGuardar(v, (x) => enviar("reportes", { tipo: "reporte", id: r.id, datos: x }), esAdmin);
  const [copiado, setCopiado] = useState(false);
  const d = r.datos;
  const texto = `Reporte N° ${r.id} (${formatoFecha(r.creado_en)}) · ${d.lugar} · ${d.categoria}\n${d.descripcion}${d.contacto ? `\nContacto: ${d.contacto}` : ""}`;
  return (
    <li className={`px-4 py-3 grid gap-3 md:grid-cols-[1fr_20rem] ${d.estado === "Nuevo" ? "bg-aviso-soft/40" : ""}`}>
      <div className="text-sm min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs">N° {r.id}</span>
          <span className="text-xs text-ink-soft">{new Date(r.creado_en).toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" })}</span>
          <span className="font-medium">{d.lugar}</span>
          <span className="text-[11px] rounded bg-concrete-dim px-1.5">{d.categoria}</span>
          {d.qr ? <span className="text-[11px] text-teal">✓ desde QR</span> : <span className="text-[11px] text-aviso" title="No vino de un QR impreso por la app: revisa que el lugar sea real">sin QR válido</span>}
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words">{d.descripcion}</p>
        {d.contacto && <p className="text-xs text-ink-soft mt-0.5">Contacto: {d.contacto}</p>}
        {d.foto && <div className="mt-2"><FotosMaterial clave={`reporte:${r.id}`} descripcion={d.descripcion} editable={false} /></div>}
        {d.ticket_id && <p className="text-xs mt-1">Ticket: <Link prefetch={false} className="underline" href={`/correctivos/${d.ticket_id}`}>abrir</Link></p>}
      </div>
      <div className="space-y-1.5 text-sm">
        <select className={INPUT} disabled={!esAdmin} value={v.estado} onChange={(e) => setV({ ...v, estado: e.target.value as Reporte["estado"] })}>
          {ESTADOS_REPORTE.map((x) => <option key={x}>{x}</option>)}
        </select>
        <input className={INPUT} disabled={!esAdmin} placeholder="N° Ref. o ticket que lo atiende" value={v.ticket_texto} maxLength={50}
          onChange={(e) => setV({ ...v, ticket_texto: e.target.value.trim() })} />
        <input className={INPUT} disabled={!esAdmin} placeholder="Nota interna" value={v.nota} maxLength={1000} onChange={(e) => setV({ ...v, nota: e.target.value })} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={BOTON} onClick={() => navigator.clipboard?.writeText(texto).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); })}>
            {copiado ? "Copiado ✓" : "Copiar para el proveedor"}
          </button>
          {esAdmin && <BotonBorrar onBorrar={() => borrar("reportes", r.id).then(onCambio).catch(() => {})} />}
        </div>
        {esAdmin && !d.ticket_id && (
          // Del reporte al ticket: se pide la cotización con los datos ya escritos; al cargarla se crea el ticket
          // y basta con escribir su N° Ref. arriba (si el reporte es de un equipo, el ticket queda enlazado a él).
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <a className="underline font-medium"
              href={`mailto:?subject=${encodeURIComponent(`Solicitud de cotización · ${d.lugar}`.slice(0, 150))}&body=${encodeURIComponent(
                `Estimados:\n\nAgradeceremos enviarnos su cotización para atender la siguiente falla:\n\nLugar / equipo: ${d.lugar}\nCategoría: ${d.categoria}\nDescripción: ${d.descripcion}\n\nReporte N° ${r.id} del ${formatoFecha(r.creado_en)}.\n\nSaludos.`
              )}`}>
              Pedir cotización por correo
            </a>
            <Link prefetch={false} className="underline" href="/correctivos">Cargar la cotización →</Link>
            <span className="text-ink-soft">luego escribe su N° Ref. arriba</span>
          </div>
        )}
        <Guardado estado={estado} />
      </div>
    </li>
  );
}

function GeneradorQr() {
  const campus = useMe()?.campus;
  const [lugares, setLugares] = useState("");
  const [msg, setMsg] = useState("");
  async function delInventario() {
    setMsg("");
    try {
      let lista: { ubicacion?: string; pabellon?: string; piso?: string }[] = [];
      const r = await fetch("/api/inventario?equipos=1");
      if (r.ok) lista = await r.json();
      else if (!campus || campus === "principal") {
        const f = await fetch("/inventario-equipos.json");
        lista = f.ok ? ((await f.json()).equipos ?? []) : [];
      }
      const nombres = [...new Set(lista.map((e) => [e.pabellon, e.piso, e.ubicacion].filter(Boolean).join(" · ").trim()).filter((x) => x.length >= 2))].sort();
      const actuales = lugares.split("\n").map((x) => x.trim()).filter(Boolean);
      setLugares([...new Set([...actuales, ...nombres])].join("\n"));
      setMsg(`${nombres.length} ambiente(s) del inventario`);
    } catch {
      setMsg("No se pudo leer el inventario");
    }
  }
  async function imprimir() {
    const lista = lugares.split("\n").map((x) => x.trim()).filter((x) => x.length >= 2);
    if (!lista.length) return;
    const w = window.open("", "_blank");
    if (!w) return;
    try {
      const firmados = await enviar<{ lugar: string; s: string; c: string }[]>("reportes", { lugares: lista }, "qr");
      const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
      const base = `${window.location.origin}/reportar`;
      const et = firmados.map((f) => {
        // El campus va en el QR: el reporte llega a la bandeja de ese campus (el principal no lo necesita).
        const url = `${base}?l=${encodeURIComponent(f.lugar)}&s=${f.s}${f.c && f.c !== "principal" ? `&c=${f.c}` : ""}`;
        return `<div class="et"><p class="t">¿Algo no funciona aquí?</p>${qrSvg(url, 150)}<p class="s">Escanea con la cámara y repórtalo.<br>No necesitas usuario.</p><p class="l">${esc(f.lugar)}</p></div>`;
      }).join("");
      w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QR de reporte · ambientes</title>
<style>body{font-family:Arial,sans-serif;margin:12px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.et{border:1px dashed #999;padding:10px;text-align:center;break-inside:avoid}.et svg{display:block;margin:4px auto}
.t{font-weight:bold;font-size:15px;margin:0;color:#d0112d}.s{font-size:11px;margin:4px 0;color:#333}.l{font-size:12px;font-weight:bold;margin:4px 0 0}
button{margin:0 0 10px;padding:6px 12px}@media print{button{display:none}body{margin:6mm}}</style></head><body>
<button onclick="print()">Imprimir</button><div class="g">${et}</div></body></html>`);
      w.document.close();
    } catch (e) {
      w.close();
      setMsg(e instanceof Error ? e.message : "No se pudieron preparar los QR");
    }
  }
  return (
    <div className="p-3 border-b border-line bg-page/60 text-sm space-y-2">
      <p className="text-ink-soft">
        Un ambiente por línea (ej.: “Pabellón A · Piso 3 · Baño de damas”). Cada QR lleva una firma: así la bandeja distingue los reportes que
        vienen de un QR real de los que alguien escribió a mano.
      </p>
      <textarea rows={6} className={INPUT} value={lugares} onChange={(e) => setLugares(e.target.value)} placeholder={"Pabellón A · Piso 1 · Baño de varones\nPabellón B · Piso 4 · Aula B401"} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BOTON} onClick={delInventario}>Agregar ambientes del inventario</button>
        <button type="button" className={BOTON_P} disabled={!lugares.trim()} onClick={imprimir}>Preparar QR ({lugares.split("\n").filter((x) => x.trim().length >= 2).length})</button>
        {msg && <span className="text-xs text-ink-soft">{msg}</span>}
      </div>
    </div>
  );
}

// ───────── Informe mensual ─────────

export function Informe() {
  const me = useMe();
  const esAdmin = me?.rol === "admin";
  const campus = me?.campus;
  const hoy = hoyLima();
  const meses = Array.from({ length: 18 }, (_, i) => sumarMeses(`${hoy.slice(0, 7)}-01`, -i).slice(0, 7));
  // Por defecto, el mes que acaba de cerrar (en los primeros días del mes) o el actual.
  const [mes, setMes] = useState(() => (Number(hoy.slice(8)) <= 10 ? meses[1] : meses[0]));
  const { data, error } = useApi<InformeMes>(`/api/gestion/informe?mes=${mes}`);
  const nota = useRef<Record<string, string>>({});
  const [pdf, setPdf] = useState("");

  async function descargar() {
    if (!data) return;
    setPdf("Preparando…");
    try {
      const { crearPdfInforme } = await import("@/lib/solicitudPdf");
      const bytes = await crearPdfInforme({ ...data, nota: nota.current[data.mes] ?? data.nota }, nombreMes(data.mes), nombreCampus(campus));
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `informe-mensual-${campus && campus !== "principal" ? `${campus}-` : ""}${data.mes}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setPdf("");
    } catch (e) {
      setPdf(e instanceof Error ? e.message : "No se pudo crear el PDF");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm">Mes{" "}
          <select value={mes} onChange={(e) => setMes(e.target.value)} className={`${INPUT_B} w-44 inline-block capitalize`}>
            {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
          </select>
        </label>
        <button type="button" className={BOTON_P} disabled={!data} onClick={descargar}>Descargar PDF</button>
        {pdf && <span className="text-xs text-ink-soft">{pdf}</span>}
      </div>
      {error && <Aviso tono="error">{error}</Aviso>}
      {!data && !error && <Cargando />}
      {data && data.mes === mes && <VistaInforme d={data} />}
      {data && data.mes === mes && (
        <NotaInforme key={data.mes} mes={data.mes} inicial={data.nota} esAdmin={esAdmin} onCambio={(t) => (nota.current[data.mes] = t)} />
      )}
    </div>
  );
}

function NotaInforme({ mes, inicial, esAdmin, onCambio }: { mes: string; inicial: string; esAdmin: boolean; onCambio: (t: string) => void }) {
  const [texto, setTexto] = useState(inicial);
  const estado = useAutoGuardar(texto, (v) => enviar("informe", { tipo: "informe_nota", datos: { mes, nota: v } }), esAdmin, 1500);
  return (
    <Seccion titulo="Comentarios para gerencia" extra={<Guardado estado={estado} />}>
      <div className="p-3">
        <textarea rows={4} className={INPUT} disabled={!esAdmin} maxLength={4000} value={texto}
          onChange={(e) => { setTexto(e.target.value); onCambio(e.target.value); }}
          placeholder="Logros, riesgos y lo que necesitas de gerencia este mes. Va al final del PDF." />
      </div>
    </Seccion>
  );
}

function VistaInforme({ d }: { d: InformeMes }) {
  const t = d.tickets;
  const pct = d.gasto.presupuestoAnio ? Math.round((d.gasto.anio / d.gasto.presupuestoAnio) * 100) : null;
  const inv = d.inventario;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-7">
        <Kpi titulo="Tickets nuevos" valor={t.creados} detalle={`en ${nombreMes(d.mes)}`} />
        <Kpi titulo="Finalizados" valor={t.finalizados} detalle="en el mes" tono="text-teal" />
        <Kpi titulo="Abiertos hoy" valor={t.abiertos} detalle={`${t.atrasados} atrasado(s)`} tono={t.atrasados ? "text-danger" : ""} />
        <Kpi titulo="Gasto del mes" valor={soles(d.gasto.mes)} />
        <Kpi titulo="Gasto del año" valor={soles(d.gasto.anio)} detalle={pct !== null ? `${pct} % del presupuesto` : "sin presupuesto cargado"} tono={pct !== null && pct >= 80 ? "text-danger" : ""} />
        <Kpi titulo="Reportes por QR" valor={d.reportes.recibidos} detalle={`${d.reportes.pendientes} pendiente(s)`} />
        <Kpi titulo="SLA cotización → OC" valor={d.sla.promedio === null ? "—" : `${d.sla.promedio} d`}
          tono={d.sla.promedio !== null && d.sla.promedio > d.sla.meta ? "text-danger" : d.sla.promedio !== null ? "text-teal" : ""}
          detalle={d.sla.n ? `${d.sla.enMeta}/${d.sla.n} OC en meta (${d.sla.meta} d háb.)` : `meta ${d.sla.meta} días hábiles`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Seccion titulo="Tickets abiertos por estado">
          <ul className="p-3 text-sm space-y-1">
            {t.porEstado.map((x) => <li key={x.estado} className="flex justify-between"><span>{x.estado || "Sin estado"}</span><b className="tabular-nums">{x.n}</b></li>)}
          </ul>
          <p className="px-3 pb-1 text-xs font-medium text-ink-soft uppercase tracking-wider">Los más antiguos</p>
          <ul className="px-3 pb-3 text-sm space-y-1">
            {t.antiguos.map((x) => <li key={x.id}><RefTicket t={{ ...x, ticket: null }} /> {x.dias} días · {x.estado} · {corta(x.descripcion, 70)}</li>)}
          </ul>
        </Seccion>
        <Seccion titulo="Gasto del mes">
          <div className="p-3 grid gap-3 sm:grid-cols-2 text-sm">
            <div>
              <p className="text-xs font-medium text-ink-soft uppercase tracking-wider mb-1">Por cuenta</p>
              {d.gasto.porCuenta.length === 0 ? <p className="text-ink-soft">Sin gasto.</p> :
                d.gasto.porCuenta.map((x) => <p key={x.cuenta} className="flex justify-between gap-2"><span className="truncate">{x.cuenta}</span><b className="tabular-nums">{soles(x.monto)}</b></p>)}
            </div>
            <div>
              <p className="text-xs font-medium text-ink-soft uppercase tracking-wider mb-1">Principales proveedores</p>
              {d.gasto.proveedores.map((x) => <p key={x.proveedor} className="flex justify-between gap-2"><span className="truncate">{x.proveedor}</span><b className="tabular-nums">{soles(x.monto)}</b></p>)}
              <p className="mt-2 text-ink-soft">Materiales: {d.gasto.materiales.n} solicitud(es) · {soles(d.gasto.materiales.total)} sin IGV</p>
            </div>
          </div>
        </Seccion>
        {d.indicadores && <IndicadoresInforme ind={d.indicadores} />}
        <Seccion titulo="Preventivos contratados">
          <div className="p-3 text-sm space-y-2">
            <p>{d.preventivos.total} servicio(s) activos · {d.preventivos.realizados.length} realizado(s) en el mes · <span className={d.preventivos.vencidos.length ? "text-danger font-medium" : ""}>{d.preventivos.vencidos.length} vencido(s) o sin registro</span></p>
            {d.preventivos.realizados.length > 0 && <p><b>Realizados:</b> {d.preventivos.realizados.map((x) => `${x.servicio} (${formatoFecha(x.fecha)})`).join("; ")}</p>}
            {d.preventivos.vencidos.length > 0 && <p className="text-danger"><b>Vencidos:</b> {d.preventivos.vencidos.map((x) => x.servicio).join("; ")}</p>}
            {d.preventivos.proximos.length > 0 && <p><b>Próximos 30 días:</b> {d.preventivos.proximos.map((x) => `${x.servicio} (${formatoFecha(x.proximo)})`).join("; ")}</p>}
          </div>
        </Seccion>
        <Seccion titulo="Garantías y contratistas">
          <div className="p-3 text-sm space-y-2">
            <p>{d.garantias.vigentes} garantía(s) vigente(s) · <span className={d.garantias.posiblesReclamos ? "text-danger font-medium" : ""}>{d.garantias.posiblesReclamos} con posible reclamo</span></p>
            {d.garantias.porVencer.length > 0 && <p><b>Vencen en 30 días:</b> {d.garantias.porVencer.map((g) => `#${g.refer ?? "—"} ${g.proveedor ?? ""} (${formatoFecha(g.hasta)})`).join("; ")}</p>}
            {d.contratistas.conAlertas.length === 0 ? <p>Contratistas del mes con documentación completa.</p> : (
              <p className="text-danger"><b>Contratistas con faltantes:</b> {d.contratistas.conAlertas.map((c) => `${c.proveedor} (${c.alertas.join(", ")})`).join("; ")}</p>
            )}
          </div>
        </Seccion>
        <Seccion titulo="Reportes por QR">
          <div className="p-3 text-sm">
            {d.reportes.porCategoria.length === 0 ? <p className="text-ink-soft">Sin reportes en el mes.</p> :
              d.reportes.porCategoria.map((x) => <p key={x.categoria} className="flex justify-between"><span>{x.categoria}</span><b>{x.n}</b></p>)}
          </div>
        </Seccion>
        <Seccion titulo="Inventario de equipos">
          <div className="p-3 text-sm">
            {!inv ? <p className="text-ink-soft">Sin foto del inventario para este mes.</p> : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                <span>Equipos</span><b className="tabular-nums">{inv.total ?? 0}</b>
                <span>Operativos</span><b className="tabular-nums">{inv.operativos ?? 0}</b>
                <span>Con observación</span><b className="tabular-nums">{inv.observacion ?? 0}</b>
                <span>Inoperativos</span><b className="tabular-nums text-danger">{inv.inoperativos ?? 0}</b>
                <span>Para reemplazo</span><b className="tabular-nums">{inv.reemplazo ?? 0}</b>
                <span>Vida útil superada</span><b className="tabular-nums">{inv.vida_superada ?? 0}</b>
              </div>
            )}
          </div>
        </Seccion>
      </div>
    </div>
  );
}

// ───────── Planos ─────────

type DatosPlanos = { hoy: string; planos: Registro<Plano>[]; archivos: ArchivoPlano[] };
const URL_ARCHIVO = (id: number, descargar = false) => `/api/gestion/planos?archivo=${id}${descargar ? "&descargar=1" : ""}`;
/** PDF del certificado ITSE: se abren por Seguridad e ITSE (quien ve esa página no necesita acceso a Planos). */
const URL_ARCHIVO_CERT = (id: number, descargar = false) => `/api/gestion/seguridad?archivo=${id}${descargar ? "&descargar=1" : ""}`;
const pesoTexto = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const sinExt = (n: string) => n.replace(/\.[a-z0-9]+$/i, "");
const COLOR_DISCIPLINA: Record<string, string> = {
  Arquitectura: "#1e3a5f", "Seguridad / ITSE": "#d0112d", "Instalaciones eléctricas": "#d49a1e", "Instalaciones sanitarias": "#1f7ab8",
  "Instalaciones mecánicas (HVAC)": "#127a56", Estructuras: "#6b4f9e", "Comunicaciones / Data": "#2f8f9d", "Agua contra incendio": "#b5452c",
  Gas: "#8a6d1f", Otro: "#7a8190",
};
const COLOR_ESTADO_PLANO: Record<string, string> = {
  Vigente: "bg-teal-soft text-teal", "En revisión": "bg-aviso-soft text-aviso", Reemplazado: "bg-concrete-dim text-ink-soft",
};

/**
 * Miniatura que AutoCAD guarda dentro del DWG (una imagen PNG pequeña de la última vista): se extrae en el
 * navegador para mostrar el plano en la cuadrícula aunque no se haya subido su PDF.
 */
async function miniaturaDeDwg(f: File): Promise<Blob | null> {
  try {
    const b = new Uint8Array(await f.slice(0, 2 * 1024 * 1024).arrayBuffer());
    const firma = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    let i = -1;
    for (let k = 0; k < b.length - 8 && i < 0; k++) if (firma.every((x, j) => b[k + j] === x)) i = k;
    if (i < 0) return null;
    for (let k = i + 8; k < b.length - 8; k++) {
      if (b[k] === 0x49 && b[k + 1] === 0x45 && b[k + 2] === 0x4e && b[k + 3] === 0x44) return new Blob([b.slice(i, k + 8)], { type: "image/png" });
    }
  } catch {}
  return null;
}

/** Sube un archivo en partes de 3 MB (Vercel no acepta más de 4,5 MB por envío). Devuelve el archivo creado. */
async function subirArchivoPlano(planoId: number, archivo: Blob, nombre: string, alAvanzar: (p: number) => void, miniatura = false): Promise<ArchivoPlano> {
  const ini = await enviar<{ id: number; parte: number; partes: number }>("planos", { plano_id: planoId, nombre, tamano: archivo.size, miniatura }, "iniciar");
  for (let n = 0; n < ini.partes; n++) {
    const trozo = archivo.slice(n * ini.parte, Math.min(archivo.size, (n + 1) * ini.parte));
    let r: Response | null = null;
    for (let intento = 0; intento < 3; intento++) {
      r = await fetch(`/api/gestion/planos?accion=parte&id=${ini.id}&n=${n}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: trozo }).catch(() => null);
      if (r?.ok || (r && r.status < 500)) break;
    }
    if (!r?.ok) throw new Error((await r?.json().catch(() => ({})))?.error || "Se cortó la conexión al subir el archivo");
    alAvanzar((n + 1) / ini.partes);
  }
  return enviar<ArchivoPlano>("planos", { id: ini.id }, "terminar");
}

type Subida = { nombre: string; avance: number; error?: string; listo?: boolean };

function BibliotecaPlanos() {
  const esAdmin = useMe()?.rol === "admin";
  const { data, setData, error, recargar } = useApi<DatosPlanos>("/api/gestion/planos");
  const [q, setQ] = useState("");
  const [disc, setDisc] = useState("");
  const [estado, setEstado] = useState("");
  const [falta, setFalta] = useState<"" | "pdf" | "dwg">("");
  const [vista, setVista] = useState<"cuadricula" | "lista">("cuadricula");
  const [abierto, setAbierto] = useState<number | null>(null);
  const [subidas, setSubidas] = useState<Subida[]>([]);
  const [arrastrando, setArrastrando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem("planos:vista");
      if (v === "lista" || v === "cuadricula") setVista(v); // eslint-disable-line react-hooks/set-state-in-effect
    } catch {}
  }, []);
  const cambiarVista = (v: "cuadricula" | "lista") => {
    setVista(v);
    try {
      localStorage.setItem("planos:vista", v);
    } catch {}
  };

  const planos = useMemo(() => data?.planos ?? [], [data]);
  const archivosDe = useMemo(() => {
    const m = new Map<number, ArchivoPlano[]>();
    for (const a of data?.archivos ?? []) m.set(a.plano_id, [...(m.get(a.plano_id) ?? []), a]);
    return m;
  }, [data]);
  const tiene = (id: number, clase: string) => (archivosDe.get(id) ?? []).some((a) => a.clase === clase || (clase === "pdf" && a.clase === "imagen"));
  const vis = planos
    .filter((p) => {
      const d = p.datos;
      if (disc && d.disciplina !== disc) return false;
      if (estado && d.estado !== estado) return false;
      if (falta === "pdf" && tiene(p.id, "pdf")) return false;
      if (falta === "dwg" && tiene(p.id, "dwg")) return false;
      if (!q) return true;
      const t = claveTexto([d.codigo, d.titulo, d.disciplina, d.ubicacion, d.revision, d.autor, d.notas, ...(d.etiquetas ?? []), ...(archivosDe.get(p.id) ?? []).map((a) => a.nombre)].join(" "));
      return claveTexto(q).split(/\s+/).every((w) => !w || t.includes(w)) || t.includes(claveTexto(q));
    })
    .sort((a, b) => (a.datos.disciplina + a.datos.codigo + a.datos.titulo).localeCompare(b.datos.disciplina + b.datos.codigo + b.datos.titulo, "es", { numeric: true }));
  const porDisc = DISCIPLINAS_PLANO.map((d) => ({ d, n: planos.filter((p) => p.datos.disciplina === d).length })).filter((x) => x.n);
  const actual = planos.find((p) => p.id === abierto) ?? null;

  /** Registra los archivos elegidos: los que tienen el mismo nombre (sin extensión) van al mismo plano. */
  const ocupado = useRef(false);
  async function subirVarios(lista: FileList | File[]) {
    if (ocupado.current) return; // un doble evento no debe registrar los planos dos veces
    ocupado.current = true;
    try {
      await subirTodos(Array.from(lista));
    } finally {
      ocupado.current = false;
    }
  }
  async function subirTodos(files: File[]) {
    const malos = files.filter((f) => !claseArchivoPlano(f.name) || f.size > MAX_PLANO);
    const buenos = files.filter((f) => !malos.includes(f));
    setSubidas([
      ...malos.map((f) => ({ nombre: f.name, avance: 0, error: f.size > MAX_PLANO ? `Pesa más de ${MAX_PLANO / 1024 / 1024} MB` : "Formato no admitido" })),
      ...buenos.map((f) => ({ nombre: f.name, avance: 0 })),
    ]);
    const marcar = (nombre: string, cambio: Partial<Subida>) => setSubidas((s) => s.map((x) => (x.nombre === nombre ? { ...x, ...cambio } : x)));
    const grupos = new Map<string, File[]>();
    for (const f of buenos) grupos.set(claveTexto(sinExt(f.name)), [...(grupos.get(claveTexto(sinExt(f.name))) ?? []), f]);
    for (const [clave, grupo] of grupos) {
      // ¿Ya hay un plano con un archivo del mismo nombre? Se le agrega (p. ej. el PDF de un DWG ya subido).
      const existente = (data?.archivos ?? []).find((a) => a.clase !== "miniatura" && claveTexto(sinExt(a.nombre)) === clave);
      let planoId = existente?.plano_id ?? null;
      try {
        if (!planoId) {
          const base = grupo.find((f) => claseArchivoPlano(f.name) === "dwg") ?? grupo[0];
          const dd = datosDesdeNombre(base.name);
          const nuevo = await enviar<Registro<Plano>>("planos", {
            tipo: "plano",
            datos: { ...dd, revision: "", estado: "Vigente", autor: "", notas: "", etiquetas: [] },
          });
          planoId = nuevo.id;
        }
        for (const f of grupo) {
          await subirArchivoPlano(planoId, f, f.name, (p) => marcar(f.name, { avance: p }));
          if (claseArchivoPlano(f.name) === "dwg" && !tiene(planoId, "miniatura")) {
            const mini = await miniaturaDeDwg(f);
            if (mini) await subirArchivoPlano(planoId, mini, `${sinExt(f.name)}.png`, () => {}, true).catch(() => null);
          }
          marcar(f.name, { listo: true, avance: 1 });
        }
      } catch (e) {
        for (const f of grupo) marcar(f.name, { error: e instanceof Error ? e.message : "No se pudo subir" });
      }
      recargar();
    }
    if (entrada.current) entrada.current.value = "";
  }

  async function nuevoManual() {
    try {
      const nuevo = await enviar<Registro<Plano>>("planos", {
        tipo: "plano",
        datos: { codigo: "", titulo: "Plano nuevo", disciplina: "Otro", ubicacion: "", revision: "", fecha: null, estado: "Vigente", autor: "", notas: "", etiquetas: [] },
      });
      setData((d) => (d ? { ...d, planos: [...d.planos, nuevo] } : d));
      setAbierto(nuevo.id);
    } catch {}
  }

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;
  const sinPdf = planos.filter((p) => !tiene(p.id, "pdf")).length;
  const sinDwg = planos.filter((p) => !tiene(p.id, "dwg")).length;
  const pendientes = subidas.filter((s) => !s.listo && !s.error).length;

  return (
    <div
      className="space-y-4"
      onDragOver={(e) => {
        if (!esAdmin) return;
        e.preventDefault();
        setArrastrando(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setArrastrando(false);
      }}
      onDrop={(e) => {
        if (!esAdmin) return;
        e.preventDefault();
        setArrastrando(false);
        if (e.dataTransfer.files.length) void subirVarios(e.dataTransfer.files);
      }}
    >
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Planos" valor={planos.length} detalle={`${(data.archivos ?? []).filter((a) => a.clase !== "miniatura").length} archivos`} activo={!estado && !falta && !disc} onClick={() => { setEstado(""); setFalta(""); setDisc(""); }} />
        <Kpi titulo="Vigentes" valor={planos.filter((p) => p.datos.estado === "Vigente").length} activo={estado === "Vigente"} onClick={() => setEstado(estado === "Vigente" ? "" : "Vigente")} />
        <Kpi titulo="En revisión" valor={planos.filter((p) => p.datos.estado === "En revisión").length} tono={planos.some((p) => p.datos.estado === "En revisión") ? "text-aviso" : ""} activo={estado === "En revisión"} onClick={() => setEstado(estado === "En revisión" ? "" : "En revisión")} />
        <Kpi titulo="Sin PDF" valor={sinPdf} detalle="no se pueden ver en la app" tono={sinPdf ? "text-danger" : ""} activo={falta === "pdf"} onClick={() => setFalta(falta === "pdf" ? "" : "pdf")} />
        <Kpi titulo="Sin DWG" valor={sinDwg} detalle="falta el archivo editable" activo={falta === "dwg"} onClick={() => setFalta(falta === "dwg" ? "" : "dwg")} />
      </div>

      <div className={`${TARJETA} p-3 flex flex-wrap items-center gap-2`}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por código, título, ubicación, etiqueta o archivo…" aria-label="Buscar planos" className={`${INPUT_B} flex-1 min-w-[14rem]`} />
        <select value={disc} onChange={(e) => setDisc(e.target.value)} aria-label="Disciplina" className={INPUT_B}>
          <option value="">Todas las disciplinas</option>
          {DISCIPLINAS_PLANO.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <span className="inline-flex rounded-md border border-line-strong overflow-hidden text-xs" role="group" aria-label="Vista">
          {(["cuadricula", "lista"] as const).map((v) => (
            <button key={v} type="button" onClick={() => cambiarVista(v)} aria-pressed={vista === v}
              className={`px-3 py-1.5 ${v === "lista" ? "border-l border-line-strong" : ""} ${vista === v ? "bg-ink text-white" : "bg-white text-ink-soft hover:bg-concrete-dim"}`}>
              {v === "cuadricula" ? "Cuadrícula" : "Lista"}
            </button>
          ))}
        </span>
        {esAdmin && (
          <>
            <label className={`${BOTON_P} cursor-pointer ${pendientes ? "opacity-50 pointer-events-none" : ""}`}>
              <input ref={entrada} type="file" multiple accept=".dwg,.dxf,.pdf,.png,.jpg,.jpeg,.webp" className="sr-only" onChange={(e) => e.target.files && void subirVarios(e.target.files)} />
              {pendientes ? `Subiendo ${pendientes}…` : "Subir planos"}
            </label>
            <button type="button" className={BOTON} onClick={() => void nuevoManual()}>Nuevo sin archivo</button>
          </>
        )}
      </div>

      {porDisc.length > 1 && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {porDisc.map((x) => (
            <button key={x.d} type="button" onClick={() => setDisc(disc === x.d ? "" : x.d)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${disc === x.d ? "bg-ink text-white border-ink" : "border-line-strong bg-white"}`}>
              <span className="w-2 h-2 rounded-full" style={{ background: COLOR_DISCIPLINA[x.d] }} aria-hidden="true" />
              {x.d} · {x.n}
            </button>
          ))}
        </div>
      )}

      {esAdmin && (arrastrando || planos.length === 0) && (
        <div
          onClick={() => entrada.current?.click()}
          className={`rounded-lg border-2 border-dashed p-8 text-center text-sm cursor-pointer ${arrastrando ? "border-amber bg-aviso-soft/40" : "border-line-strong bg-white text-ink-soft"}`}
        >
          <p className="font-medium text-ink">Arrastra aquí los planos (DWG, PDF o imágenes) o toca para elegirlos</p>
          <p className="mt-1 text-xs">
            Se crea un plano por archivo y se completan código, título y disciplina desde el nombre. El DWG y su PDF con el mismo nombre quedan juntos.
            Hasta {MAX_PLANO / 1024 / 1024} MB por archivo. Para planos más pesados (o para ahorrar la cuota de Vercel), súbelos a SharePoint u OneDrive y pega su enlace en el plano.
          </p>
        </div>
      )}

      {subidas.length > 0 && (
        <div className={`${TARJETA} p-3 text-sm`}>
          <div className="flex items-center justify-between mb-2">
            <p className="font-medium">Subida de planos</p>
            {!pendientes && <button type="button" onClick={() => setSubidas([])} className="text-xs underline text-ink-soft">Ocultar</button>}
          </div>
          <ul className="space-y-1.5">
            {subidas.map((s) => (
              <li key={s.nombre} className="grid grid-cols-[1fr_10rem] gap-3 items-center text-xs">
                <span className="truncate" title={s.nombre}>{s.nombre}</span>
                {s.error ? <span className="text-danger">{s.error}</span> : s.listo ? <span className="text-teal font-medium">Listo</span> : (
                  <span className="h-1.5 rounded-full bg-concrete-dim overflow-hidden"><span className="block h-full bg-ink transition-all" style={{ width: `${Math.round(s.avance * 100)}%` }} /></span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {vis.length === 0 ? (
        planos.length > 0 && <p className="text-sm text-ink-soft bg-white border border-line rounded-lg p-4">Ningún plano coincide con la búsqueda.</p>
      ) : vista === "cuadricula" ? (
        <ul className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {vis.map((p) => {
            const arch = archivosDe.get(p.id) ?? [];
            const mini = arch.find((a) => a.clase === "miniatura") ?? arch.find((a) => a.clase === "imagen");
            return (
              <li key={p.id}>
                <button type="button" onClick={() => setAbierto(p.id)} className={`${TARJETA} w-full text-left overflow-hidden hover:shadow-card transition-shadow`}>
                  <span className="block aspect-[16/9] bg-page border-b border-line relative">
                    {mini ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={URL_ARCHIVO(mini.id)} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-contain p-2" style={{ imageRendering: "auto" }} />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center text-ink-soft">
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M3 9h18M9 9v11M14 14h4" /></svg>
                      </span>
                    )}
                    <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: COLOR_DISCIPLINA[p.datos.disciplina] ?? "#7a8190" }} aria-hidden="true" />
                  </span>
                  <span className="block p-3">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-ink-soft truncate">{p.datos.codigo || "Sin código"}{p.datos.revision ? ` · Rev. ${p.datos.revision}` : ""}</span>
                      <span className={`text-[10px] rounded-full px-2 py-0.5 shrink-0 ${COLOR_ESTADO_PLANO[p.datos.estado] ?? ""}`}>{p.datos.estado}</span>
                    </span>
                    <span className="block font-medium text-sm mt-0.5 line-clamp-2">{p.datos.titulo}</span>
                    <span className="block text-xs text-ink-soft mt-0.5 truncate">{[p.datos.disciplina, p.datos.ubicacion].filter(Boolean).join(" · ")}</span>
                    <span className="flex gap-1 mt-2">
                      {(["dwg", "pdf"] as const).map((c) => (
                        <span key={c} className={`text-[10px] font-semibold rounded px-1.5 py-0.5 border ${tiene(p.id, c) ? "border-ink/30 text-ink" : "border-dashed border-line-strong text-ink-soft/60 line-through"}`}>
                          {c.toUpperCase()}
                        </span>
                      ))}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={`${TARJETA} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="border-b border-line">
              <tr><th className={TH}>Código</th><th className={TH}>Título</th><th className={TH}>Disciplina</th><th className={TH}>Ubicación</th><th className={TH}>Rev.</th><th className={TH}>Fecha</th><th className={TH}>Estado</th><th className={TH}>Archivos</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {vis.map((p) => (
                <tr key={p.id} onClick={() => setAbierto(p.id)} className="cursor-pointer hover:bg-page">
                  <td className={`${TD} font-mono text-xs whitespace-nowrap`}>{p.datos.codigo || "—"}</td>
                  <td className={`${TD} font-medium`}>{p.datos.titulo}</td>
                  <td className={TD}><span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: COLOR_DISCIPLINA[p.datos.disciplina] }} />{p.datos.disciplina}</span></td>
                  <td className={TD}>{p.datos.ubicacion || "—"}</td>
                  <td className={TD}>{p.datos.revision || "—"}</td>
                  <td className={`${TD} whitespace-nowrap`}>{formatoFecha(p.datos.fecha) || "—"}</td>
                  <td className={TD}><span className={`text-[11px] rounded-full px-2 py-0.5 ${COLOR_ESTADO_PLANO[p.datos.estado] ?? ""}`}>{p.datos.estado}</span></td>
                  <td className={`${TD} text-xs whitespace-nowrap`}>{(["dwg", "pdf"] as const).filter((c) => tiene(p.id, c)).map((c) => c.toUpperCase()).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {actual && (
        <DetallePlano
          r={actual}
          archivos={archivosDe.get(actual.id) ?? []}
          esAdmin={esAdmin}
          onCerrar={() => setAbierto(null)}
          onCambio={recargar}
          onDatos={(datos) => setData((d) => (d ? { ...d, planos: d.planos.map((p) => (p.id === actual.id ? { ...p, datos } : p)) } : d))}
          onBorrado={() => {
            setAbierto(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}

/** Imagen de un plano con zoom (rueda o botones) y arrastre para moverse; doble clic vuelve a encajarla. */
function VisorImagen({ src, alt }: { src: string; alt: string }) {
  const [z, setZ] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  // Tamaño real de la imagen y del recuadro: el zoom cambia el ancho y alto de la imagen (no la estira con
  // «scale»), así el navegador la vuelve a dibujar con todo su detalle a cualquier acercamiento.
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [marco, setMarco] = useState({ w: 0, h: 0 });
  const ini = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const ajuste = nat && marco.w && marco.h ? Math.min(marco.w / nat.w, marco.h / nat.h) : 0;
  // Se puede acercar hasta 8 veces el encaje o hasta ver la imagen al 300 % de su resolución real.
  const zMax = ajuste ? Math.max(8, 3 / ajuste) : 8;
  const zoomEn = (f: number, cx = 0, cy = 0) => {
    const nz = Math.max(1, Math.min(zMax, z * f));
    const k = nz / z;
    setPos(nz === 1 ? { x: 0, y: 0 } : { x: cx - (cx - pos.x) * k, y: cy - (cy - pos.y) * k });
    setZ(nz);
  };
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setMarco({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      const rc = el.getBoundingClientRect();
      zoomEn(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rc.left - rc.width / 2, e.clientY - rc.top - rc.height / 2);
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  });
  const boton = "w-8 h-8 border border-line-strong rounded-md bg-white text-sm font-semibold hover:bg-concrete-dim";
  const ancho = nat && ajuste ? nat.w * ajuste * z : undefined;
  const alto = nat && ajuste ? nat.h * ajuste * z : undefined;
  // Al pasar del 100 % de la resolución real, los píxeles se muestran nítidos (sin difuminar) para leer rótulos.
  const realPct = ajuste ? Math.round(ajuste * z * 100) : null;
  return (
    <div ref={caja} className={`absolute inset-0 overflow-hidden ${z > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
      onPointerDown={(e) => { ini.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
      onPointerMove={(e) => { if (ini.current && z > 1) setPos({ x: ini.current.px + e.clientX - ini.current.x, y: ini.current.py + e.clientY - ini.current.y }); }}
      onPointerUp={() => { ini.current = null; }}
      onDoubleClick={() => { setZ(1); setPos({ x: 0, y: 0 }); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} draggable={false} decoding="async"
        onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
        className="absolute left-1/2 top-1/2 max-w-none select-none"
        style={{
          width: ancho, height: alto, visibility: ancho ? "visible" : "hidden",
          transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))`,
          imageRendering: realPct !== null && realPct > 150 ? "pixelated" : "auto",
        }} />
      <div className="absolute bottom-3 right-3 flex gap-1 items-center" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" className={boton} aria-label="Alejar" onClick={() => zoomEn(1 / 1.4)}>−</button>
        <span className="text-xs bg-white/90 border border-line rounded px-1.5 py-1 min-w-[3.2rem] text-center" title={realPct !== null ? `${realPct} % de la resolución real` : undefined}>{Math.round(z * 100)} %</span>
        <button type="button" className={boton} aria-label="Acercar" onClick={() => zoomEn(1.4)}>+</button>
        <button type="button" className={`${boton} w-auto px-2 text-xs`} onClick={() => { setZ(1); setPos({ x: 0, y: 0 }); }}>Encajar</button>
        {nat && <button type="button" className={`${boton} w-auto px-2 text-xs`} onClick={() => { if (ajuste) { setZ(Math.max(1, 1 / ajuste)); setPos({ x: 0, y: 0 }); } }} title="Ver la imagen a su tamaño real (1 píxel = 1 píxel)">1:1</button>}
      </div>
    </div>
  );
}

/** Ficha del plano: visor (PDF o imagen; del DWG se muestra su miniatura), datos editables y archivos. */
function DetallePlano({ r, archivos, esAdmin, onCerrar, onCambio, onDatos, onBorrado }: {
  r: Registro<Plano>; archivos: ArchivoPlano[]; esAdmin: boolean; onCerrar: () => void; onCambio: () => void;
  onDatos: (d: Plano) => void; onBorrado: () => void;
}) {
  const [v, setV] = useState<Plano>({ ...r.datos, etiquetas: r.datos.etiquetas ?? [] });
  const [etiquetas, setEtiquetas] = useState((r.datos.etiquetas ?? []).join(", "));
  const estado = useAutoGuardar(v, async (x) => {
    await enviar("planos", { tipo: "plano", id: r.id, datos: x });
    onDatos(x);
  }, esAdmin);
  const visibles = archivos.filter((a) => a.clase !== "miniatura");
  const [verId, setVerId] = useState<number | null>(() => (visibles.find((a) => a.clase === "pdf") ?? visibles.find((a) => a.clase === "imagen"))?.id ?? null);
  const viendo = archivos.find((a) => a.id === verId) ?? null;
  const mini = archivos.find((a) => a.clase === "miniatura");
  const [avance, setAvance] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  // Panel de datos a la derecha: se puede ocultar para que el plano use todo el ancho (se recuerda).
  const [panel, setPanel] = useState(() => {
    try {
      return localStorage.getItem("plano-panel") !== "0";
    } catch {
      return true;
    }
  });
  const cambiarPanel = () => {
    setPanel(!panel);
    try {
      localStorage.setItem("plano-panel", panel ? "0" : "1");
    } catch {
      /* sin almacenamiento */
    }
  };
  const marco = useRef<HTMLDivElement>(null);
  const pantallaCompleta = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void marco.current?.requestFullscreen?.().catch(() => {});
  };
  const entrada = useRef<HTMLInputElement>(null);
  const cerrar = useRef(onCerrar);
  useEffect(() => {
    cerrar.current = onCerrar;
  });
  useEffect(() => {
    const t = (e: KeyboardEvent) => e.key === "Escape" && cerrar.current();
    window.addEventListener("keydown", t);
    return () => window.removeEventListener("keydown", t);
  }, []);

  async function agregar(lista: FileList | null) {
    if (!lista?.length) return;
    setMsg("");
    for (const f of Array.from(lista)) {
      if (!claseArchivoPlano(f.name)) {
        setMsg(`«${f.name}»: formato no admitido`);
        continue;
      }
      try {
        setAvance(0);
        const a = await subirArchivoPlano(r.id, f, f.name, setAvance);
        if (a.clase === "pdf" || a.clase === "imagen") setVerId(a.id);
        if (a.clase === "dwg" && !mini) {
          const m = await miniaturaDeDwg(f);
          if (m) await subirArchivoPlano(r.id, m, `${sinExt(f.name)}.png`, () => {}, true).catch(() => null);
        }
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "No se pudo subir");
      }
    }
    setAvance(null);
    if (entrada.current) entrada.current.value = "";
    onCambio();
  }
  async function quitar(id: number) {
    const x = await fetch(`/api/gestion/planos?archivo=${id}`, { method: "DELETE" });
    if (!x.ok) setMsg((await x.json().catch(() => ({})))?.error || "No se pudo borrar");
    if (verId === id) setVerId(null);
    onCambio();
  }
  const campo = (k: keyof Plano, label: string, extra?: ReactNode) => (
    <label className="block text-xs">
      <span className="text-ink-soft">{label}</span>
      {extra ?? <input value={String(v[k] ?? "")} disabled={!esAdmin} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={INPUT} />}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-stretch justify-center p-0" onClick={onCerrar}>
      <div role="dialog" aria-modal="true" aria-label={v.titulo} onClick={(e) => e.stopPropagation()}
        className="bg-white shadow-xl w-full flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-2.5 border-b border-line">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLOR_DISCIPLINA[v.disciplina] }} aria-hidden="true" />
          <p className="font-semibold text-sm truncate">{v.codigo ? `${v.codigo} · ` : ""}{v.titulo}</p>
          <span className="ml-auto flex items-center gap-3 shrink-0">
            <Guardado estado={estado} />
            {viendo && <a href={URL_ARCHIVO(viendo.id)} target="_blank" rel="noopener" className="text-xs font-medium hover:underline">Abrir en otra pestaña</a>}
            {viendo && <button type="button" onClick={pantallaCompleta} className="border border-line-strong rounded-md px-3 py-1 text-xs font-medium hover:bg-concrete-dim">⛶ Pantalla completa</button>}
            <button type="button" onClick={cambiarPanel} aria-pressed={panel} className="border border-line-strong rounded-md px-3 py-1 text-xs font-medium hover:bg-concrete-dim">
              {panel ? "Ocultar datos ›" : "‹ Mostrar datos"}
            </button>
            <button type="button" onClick={onCerrar} className="border border-line-strong rounded-md px-3 py-1 text-xs font-medium hover:bg-concrete-dim">Cerrar</button>
          </span>
        </div>
        <div className={`flex-1 min-h-0 grid ${panel ? "lg:grid-cols-[1fr_20rem]" : "grid-cols-1"}`}>
          <div ref={marco} className="bg-concrete-dim min-h-[60vh] flex items-center justify-center relative overflow-hidden">
            {viendo?.clase === "pdf" ? (
              <iframe key={viendo.id} src={`${URL_ARCHIVO(viendo.id)}#view=FitH&navpanes=0`} title={viendo.nombre} className="absolute inset-0 w-full h-full" allowFullScreen />
            ) : viendo ? (
              <VisorImagen key={viendo.id} src={URL_ARCHIVO(viendo.id)} alt={viendo.nombre} />
            ) : (
              <div className="text-center px-6 py-8 max-w-md">
                {mini && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={URL_ARCHIVO(mini.id)} alt="Vista previa guardada en el DWG" className="mx-auto mb-4 w-full max-w-md bg-white border border-line rounded" />
                )}
                <p className="text-sm font-medium">{archivos.some((a) => a.clase === "dwg") ? "El navegador no puede abrir un DWG" : "Este plano aún no tiene archivos"}</p>
                <p className="text-xs text-ink-soft mt-1">
                  Para verlo completo aquí, sube su versión en PDF (en AutoCAD: Trazar o Publicar → PDF, con el mismo nombre del DWG).
                  {mini ? " Arriba se ve la miniatura que AutoCAD guardó dentro del DWG." : ""}
                </p>
              </div>
            )}
          </div>
          <div className={`border-l border-line overflow-y-auto p-4 space-y-4 ${panel ? "" : "hidden"}`}>
            <section>
              <p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1.5">Archivos</p>
              {visibles.length === 0 ? <p className="text-xs text-ink-soft">Sin archivos.</p> : (
                <ul className="divide-y divide-line border border-line rounded-md text-xs">
                  {visibles.map((a) => (
                    <li key={a.id} className={`px-2.5 py-2 ${verId === a.id ? "bg-page" : ""}`}>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[10px] border border-ink/30 rounded px-1">{a.clase === "imagen" ? "IMG" : a.clase.toUpperCase()}</span>
                        <span className="truncate font-medium" title={a.nombre}>{a.nombre}</span>
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-ink-soft">
                        <span>{pesoTexto(a.tamano)} · {formatoFecha(a.creado_en)}</span>
                        <span className="ml-auto flex gap-2.5">
                          {a.clase !== "dwg" && <button type="button" onClick={() => setVerId(a.id)} className="underline text-ink font-medium">Ver</button>}
                          <a href={URL_ARCHIVO(a.id, true)} className="underline">Descargar</a>
                          {esAdmin && <BotonBorrar texto="Quitar" onBorrar={() => void quitar(a.id)} />}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {esAdmin && (
                <label className={`mt-2 inline-flex ${BOTON} cursor-pointer text-xs ${avance !== null ? "opacity-50 pointer-events-none" : ""}`}>
                  <input ref={entrada} type="file" multiple accept=".dwg,.dxf,.pdf,.png,.jpg,.jpeg,.webp" className="sr-only" onChange={(e) => void agregar(e.target.files)} />
                  {avance !== null ? `Subiendo… ${Math.round(avance * 100)} %` : "+ Agregar DWG, PDF o imagen"}
                </label>
              )}
              {msg && <p className="text-xs text-danger mt-1">{msg}</p>}
            </section>
            <section className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider text-ink-soft">Datos del plano</p>
              {campo("titulo", "Título")}
              <div className="grid grid-cols-2 gap-2">
                {campo("codigo", "Código / lámina")}
                {campo("revision", "Revisión")}
              </div>
              {campo("disciplina", "Disciplina", (
                <select value={v.disciplina} disabled={!esAdmin} onChange={(e) => setV({ ...v, disciplina: e.target.value })} className={INPUT}>
                  {DISCIPLINAS_PLANO.map((d) => <option key={d}>{d}</option>)}
                </select>
              ))}
              {campo("ubicacion", "Sede, pabellón o nivel")}
              <div className="grid grid-cols-2 gap-2">
                {campo("fecha", "Fecha", <input type="date" value={v.fecha ?? ""} disabled={!esAdmin} onChange={(e) => setV({ ...v, fecha: e.target.value || null })} className={INPUT} />)}
                {campo("estado", "Estado", (
                  <select value={v.estado} disabled={!esAdmin} onChange={(e) => setV({ ...v, estado: e.target.value as Plano["estado"] })} className={INPUT}>
                    {ESTADOS_PLANO.map((x) => <option key={x}>{x}</option>)}
                  </select>
                ))}
              </div>
              {campo("autor", "Elaborado por (proyectista o contratista)")}
              {campo("enlace", "Enlace en SharePoint u OneDrive (recomendado)", (
                <span className="flex gap-2">
                  <input type="url" value={v.enlace ?? ""} disabled={!esAdmin} placeholder="https://…sharepoint.com/…" onChange={(e) => setV({ ...v, enlace: e.target.value })} className={INPUT} />
                  {/^https:\/\//.test(v.enlace ?? "") && <a href={v.enlace} target="_blank" rel="noreferrer" className={`${BOTON} shrink-0 self-end`}>Abrir</a>}
                </span>
              ))}
              {campo("etiquetas", "Etiquetas (separadas por coma)", (
                <input value={etiquetas} disabled={!esAdmin} placeholder="ITSE 2026, tablero general, sótano"
                  onChange={(e) => {
                    setEtiquetas(e.target.value);
                    setV({ ...v, etiquetas: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) });
                  }} className={INPUT} />
              ))}
              {campo("notas", "Notas", (
                <textarea rows={4} value={v.notas} disabled={!esAdmin} onChange={(e) => setV({ ...v, notas: e.target.value })} className={INPUT}
                  placeholder="Observaciones, cambios de la revisión, dónde está el original…" />
              ))}
              <p className="text-[11px] text-ink-soft">Actualizado por {r.usuario ?? "—"} el {formatoFecha(r.actualizado_en)}. Los cambios se guardan solos.</p>
            </section>
            {esAdmin && (
              <div className="pt-2 border-t border-line">
                <BotonBorrar texto="Borrar plano y sus archivos" onBorrar={() => void borrar("planos", r.id).then(onBorrado).catch((e) => setMsg(e.message))} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Gestión → Planos: biblioteca de planos del campus. */
export function Planos() {
  return <BibliotecaPlanos />;
}

/**
 * Gestión → Tableros eléctricos: la página de tableros y circuitos (public/tableros-circuitos.html), dentro de
 * la app y detrás del inicio de sesión. Ocupa el alto de la ventana; los PDF se descargan directo.
 */
export function TablerosElectricos() {
  // Un enlace como /gestion/tableros#t=TA-A-1&k=C-2 (desde la ficha de un ambiente) abre ese tablero y circuito.
  const [hash, setHash] = useState("");
  useEffect(() => {
    setHash(window.location.hash); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  // Con la vista «plano técnico» del visor, toda la página (menú, pestañas, consulta) toma su mismo color.
  // El visor guarda la vista en localStorage («tab-vista»); al cambiarla dentro del iframe llega el evento storage.
  useEffect(() => {
    const raiz = document.documentElement;
    const aplicar = () => {
      let v: string | null = null;
      try {
        v = localStorage.getItem("tab-vista");
      } catch {
        /* sin almacenamiento */
      }
      raiz.classList.toggle("tema-plano", v !== "clasica");
    };
    aplicar();
    const alCambiar = (e: StorageEvent) => {
      if (e.key === "tab-vista") aplicar();
    };
    window.addEventListener("storage", alCambiar);
    return () => {
      window.removeEventListener("storage", alCambiar);
      raiz.classList.remove("tema-plano");
    };
  }, []);
  return (
    <div className="space-y-4">
    <iframe
      key={hash}
      src={`${URL_VISOR_TABLEROS}${hash}`}
      title="Tableros eléctricos y circuitos de la sede"
      allow="fullscreen"
      allowFullScreen
      className={`${TARJETA} w-full block`}
      style={{ height: "calc(100dvh - 8.5rem)", minHeight: "32rem" }}
    />
    </div>
  );
}

// ───────── datos compartidos: tableros (planos) e inventario ─────────

type Circuito = [string, string, string, string, string]; // [id, ITM, diferencial, descripción, cable]
type DatosTableros = { C: Record<string, { g?: string; a?: string; f?: Circuito[] }>; ubic: Record<string, string> };
let tablerosCache: Promise<DatosTableros> | null = null;
/** Circuitos de cada tablero y su ubicación (de los unifilares IE-0116, en public/tableros-circuitos.html). */
function cargarTableros(): Promise<DatosTableros> {
  tablerosCache ??= fetch(URL_VISOR_TABLEROS)
    .then((r) => {
      if (!r.ok) throw new Error("No se pudo leer el plano de tableros");
      return r.text();
    })
    .then((html) => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      return {
        C: JSON.parse(doc.getElementById("datos-circuitos")?.textContent ?? "{}"),
        ubic: JSON.parse(doc.getElementById("datos-tableros-ubicacion")?.textContent ?? "{}"),
      } as DatosTableros;
    })
    .catch((e) => {
      tablerosCache = null;
      throw e;
    });
  return tablerosCache;
}

type EquipoInv = { codigo: string; sistema: string; tipo?: string; subtipo?: string; nombre: string; pabellon?: string; piso?: string; ubicacion?: string; estado?: string };
let inventarioCache: Promise<EquipoInv[]> | null = null;
/** Inventario vigente (el guardado en la app o, si nunca se guardó, el archivo base). */
function cargarInventario(): Promise<EquipoInv[]> {
  inventarioCache ??= fetch("/api/inventario")
    .then((r) => (r.status === 404 ? fetch("/inventario-equipos.json") : r))
    .then(async (r) => {
      if (!r.ok) throw new Error("No se pudo leer el inventario");
      const d = await r.json();
      return ((d?.equipos ?? d?.data?.equipos ?? []) as EquipoInv[]);
    })
    .catch((e) => {
      inventarioCache = null;
      throw e;
    });
  return inventarioCache;
}
/** «Pab. A · Piso 3» desde el pabellón y piso del inventario. */
const nivelInventario = (e: Pick<EquipoInv, "pabellon" | "piso">) => {
  const p = /([A-C])\s*$/.exec((e.pabellon ?? "").trim())?.[1];
  const piso = (e.piso ?? "").trim();
  return piso ? (p ? `Pab. ${p} · ${piso}` : piso) : "";
};

// ───────── lector de planos DXF (en el navegador) ─────────

type InsertDxf = { b: string; c: string; x: number; y: number; sx: number; sy: number; r: number };
type TextoDxf = { t: string; x: number; y: number; h: number };
type BloqueDxf = { inserts: InsertDxf[]; textos: TextoDxf[] };

/**
 * Lee un DXF por partes (sin cargarlo entero): bloques, inserciones del espacio modelo y textos. Devuelve también
 * el nombre «real» de los bloques dinámicos (*U123 → «S-Salida»).
 */
async function leerDxf(f: File, avance: (pct: number) => void): Promise<{ modelo: BloqueDxf; bloques: Map<string, BloqueDxf>; real: Map<string, string> }> {
  const bloques = new Map<string, BloqueDxf>();
  const modelo: BloqueDxf = { inserts: [], textos: [] };
  const real = new Map<string, string>();
  const nombrePorHandle = new Map<string, string>();
  const repTag = new Map<string, string>(); // nombre de bloque anónimo → handle del bloque dinámico original
  let seccion = "";
  let esperaSeccion = false;
  let destino: BloqueDxf | null = null; // dónde van las entidades (bloque o modelo)
  let bloqueNuevo: { nombre: string } | null = null;
  // Entidad en curso
  let ent = "";
  let campos: Record<string, string> = {};
  let partes: string[] = [];
  let papel = false;
  let xd = "";
  // Registro de tabla en curso (BLOCK_RECORD)
  let regNombre = "";
  let regHandle = "";
  let regRep = "";
  const cerrarRegistro = () => {
    if (regNombre && regHandle) nombrePorHandle.set(regHandle, regNombre);
    if (regNombre && regRep) repTag.set(regNombre, regRep);
    regNombre = regHandle = regRep = "";
  };
  const num = (k: string, d = 0) => {
    const n = Number(campos[k]);
    return Number.isFinite(n) ? n : d;
  };
  const cerrarEntidad = () => {
    if (!ent) return;
    const d = destino;
    if (d && !papel) {
      if (ent === "INSERT" && campos["2"]) {
        d.inserts.push({ b: campos["2"], c: campos["8"] ?? "", x: num("10"), y: num("20"), sx: num("41", 1), sy: num("42", 1), r: num("50") });
      } else if ((ent === "TEXT" || ent === "MTEXT") && (campos["1"] || partes.length)) {
        const t = (partes.join("") + (campos["1"] ?? ""))
          .replace(/\\[Pp]/g, " ").replace(/\\[A-Za-z][^;\\{}]*;/g, "").replace(/[{}]/g, "")
          .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
          .replace(/%%[cdpCDP]/g, "").replace(/\s+/g, " ").trim();
        if (t) d.textos.push({ t, x: num("10"), y: num("20"), h: num("40", 1) });
      }
    }
    ent = "";
    campos = {};
    partes = [];
    papel = false;
  };
  const par = (codigo: number, valor: string) => {
    if (codigo === 0) {
      cerrarEntidad();
      if (seccion === "TABLES") cerrarRegistro();
      if (valor === "SECTION") esperaSeccion = true;
      else if (valor === "ENDSEC") {
        seccion = "";
        destino = null;
      } else if (seccion === "BLOCKS" && valor === "BLOCK") {
        bloqueNuevo = { nombre: "" };
        destino = null;
      } else if (seccion === "BLOCKS" && valor === "ENDBLK") {
        destino = null;
      } else if (seccion === "ENTITIES") {
        destino = modelo;
        ent = valor;
      } else if (seccion === "BLOCKS" && destino) ent = valor;
      return;
    }
    if (esperaSeccion && codigo === 2) {
      seccion = valor;
      esperaSeccion = false;
      return;
    }
    if (seccion === "TABLES") {
      if (codigo === 2 && !regNombre) regNombre = valor;
      else if (codigo === 5 && !regHandle) regHandle = valor;
      else if (codigo === 1001) xd = valor;
      else if (codigo === 1005 && xd === "AcDbBlockRepBTag") regRep = valor;
      return;
    }
    if (bloqueNuevo) {
      if (codigo === 2 && !bloqueNuevo.nombre) {
        bloqueNuevo.nombre = valor;
        // Las hojas de presentación (papel) no se cuentan: repiten lo del modelo.
        if (!/^\*Paper_Space/i.test(valor)) {
          const b: BloqueDxf = { inserts: [], textos: [] };
          bloques.set(valor, b);
          destino = b;
        }
        bloqueNuevo = null;
      }
      return;
    }
    if (!ent) return;
    if (codigo === 67 && valor.trim() === "1") papel = true;
    else if (codigo === 3 && ent === "MTEXT") partes.push(valor);
    else if (!(String(codigo) in campos)) campos[String(codigo)] = valor;
  };
  // Lectura por partes: líneas de a pares (código, valor).
  const lector = f.stream().getReader();
  const dec = new TextDecoder("utf-8");
  let resto = "";
  let codigo: number | null = null;
  let leidos = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (value) leidos += value.length;
    resto += done ? dec.decode() : dec.decode(value, { stream: true });
    const lineas = resto.split(/\r?\n/);
    resto = done ? "" : (lineas.pop() ?? "");
    for (const l of lineas) {
      if (codigo === null) {
        const n = parseInt(l, 10);
        codigo = Number.isNaN(n) ? null : n;
      } else {
        par(codigo, l.trim());
        codigo = null;
      }
    }
    avance(Math.min(99, Math.round((leidos / Math.max(1, f.size)) * 100)));
    if (done) break;
    await new Promise((ok) => setTimeout(ok, 0));
  }
  par(0, "EOF");
  for (const [anon, h] of repTag) {
    const n = nombrePorHandle.get(h);
    if (n) real.set(anon, n);
  }
  return { modelo, bloques, real };
}

/** Cuenta los bloques del plano (entrando en bloques anidados) y asigna cada uno al nivel más cercano. */
function contarPlano(d: { modelo: BloqueDxf; bloques: Map<string, BloqueDxf>; real: Map<string, string> }) {
  type Pt = { x: number; y: number };
  const simbolos: { b: string; c: string; p: Pt }[] = [];
  const titulos: { n: string; p: Pt; h: number }[] = [];
  const LIMITE = 400_000;
  const recorrer = (b: BloqueDxf, tr: (p: Pt) => Pt, escala: number, prof: number, capaPadre: string) => {
    for (const t of b.textos) {
      const n = nivelDeTitulo(t.t);
      if (n) titulos.push({ n, p: tr(t), h: t.h * escala });
    }
    for (const ins of b.inserts) {
      if (simbolos.length > LIMITE) return;
      const nombre = d.real.get(ins.b) ?? ins.b;
      const capa = ins.c === "0" ? capaPadre : ins.c;
      const p = tr(ins);
      if (!nombre.startsWith("*")) simbolos.push({ b: nombre, c: capa, p });
      const def = d.bloques.get(ins.b);
      if (def && prof < 6 && (def.inserts.length || def.textos.length)) {
        const cos = Math.cos((ins.r * Math.PI) / 180);
        const sin = Math.sin((ins.r * Math.PI) / 180);
        recorrer(def, (q) => tr({ x: ins.x + (q.x * ins.sx * cos - q.y * ins.sy * sin), y: ins.y + (q.x * ins.sx * sin + q.y * ins.sy * cos) }), escala * Math.abs(ins.sx || 1), prof + 1, capa);
      }
    }
  };
  recorrer(d.modelo, (p) => ({ x: p.x, y: p.y }), 1, 0, "0");
  // Títulos de nivel: los textos más grandes que nombran un piso («PLANTA SEGUNDO PISO»).
  const alturas = titulos.map((t) => t.h).sort((a, b) => a - b);
  const corte = alturas.length ? alturas[Math.floor(alturas.length * 0.5)] : 0;
  const grandes = titulos.filter((t) => t.h >= corte);
  const nivelDe = (p: Pt) => {
    let mejor = "Sin nivel";
    let dmin = Infinity;
    for (const t of grandes) {
      const dd = (t.p.x - p.x) ** 2 + (t.p.y - p.y) ** 2;
      if (dd < dmin) [dmin, mejor] = [dd, t.n];
    }
    return mejor;
  };
  const porBloque = new Map<string, { capas: Map<string, number>; porNivel: Record<string, number> }>();
  for (const s of simbolos) {
    const k = porBloque.get(s.b) ?? { capas: new Map<string, number>(), porNivel: {} };
    k.capas.set(s.c, (k.capas.get(s.c) ?? 0) + 1);
    const n = nivelDe(s.p);
    k.porNivel[n] = (k.porNivel[n] ?? 0) + 1;
    porBloque.set(s.b, k);
  }
  const bloques = [...porBloque].map(([bloque, k]) => {
    const capa = [...k.capas].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    return { bloque, capa, tipo: tipoSeguridad(bloque, capa), porNivel: k.porNivel };
  });
  const total = (b: { porNivel: Record<string, number> }) => Object.values(b.porNivel).reduce((s, n) => s + n, 0);
  // Se guardan los bloques de seguridad y los 200 más repetidos del resto (para poder clasificarlos a mano).
  const conTipo = bloques.filter((b) => b.tipo);
  const resto = bloques.filter((b) => !b.tipo).sort((a, b) => total(b) - total(a)).slice(0, 200);
  const niveles = [...new Set([...conTipo, ...resto].flatMap((b) => Object.keys(b.porNivel)))].sort((a, b) => ordenNivel(a).localeCompare(ordenNivel(b)));
  return { bloques: [...conTipo, ...resto], niveles, simbolos: simbolos.length, titulos: grandes.length };
}

// ───────── Seguridad e ITSE ─────────

const OBS_VACIA: ObservacionItse = { titulo: "", detalle: "", ubicacion: "", origen: "", prioridad: "Media", estado: "Abierta", responsable: "", limite: null, evidencia: "", norma: "" };
const COLOR_OBS: Record<string, string> = { Abierta: "bg-danger-soft text-danger", "En proceso": "bg-aviso-soft text-aviso", Levantada: "bg-teal-soft text-teal" };

type DatosSeguridad = {
  hoy: string; observaciones: Registro<ObservacionItse>[]; plano: Registro<PlanoSeguridad> | null; itse: Registro<Preventivo>[];
  cert?: Registro<CertificadoItse> | null; certArchivos?: ArchivoPlano[]; acceso?: Registro<ChecklistAcceso> | null;
};

/**
 * Certificado ITSE vigente: número, fechas (expedición, desde cuándo renovar, caducidad) con su semáforo, aforo
 * aprobado, áreas, resolución, licencia y los PDF (certificado, resolución, declaraciones juradas).
 */
function CertificadoItseVista({ r, archivos, hoy, esAdmin, onCambio }: {
  r: Registro<CertificadoItse>; archivos: ArchivoPlano[]; hoy: string; esAdmin: boolean; onCambio: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState<CertificadoItse>(r.datos);
  const [msg, setMsg] = useState("");
  const [avance, setAvance] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  useEffect(() => setV(r.datos), [r.datos]); // eslint-disable-line react-hooks/set-state-in-effect
  const c = r.datos;
  const diasRen = c.renovacion ? diasEntre(hoy, c.renovacion) : null;
  const diasCad = c.caducidad ? diasEntre(hoy, c.caducidad) : null;
  const estado: { t: string; cls: string } =
    diasCad !== null && diasCad < 0 ? { t: `Vencido hace ${-diasCad} días`, cls: "bg-danger text-white" }
    : diasRen !== null && diasRen <= 0 ? { t: `Renovar ya: vence en ${diasCad} días`, cls: "bg-danger text-white" }
    : diasRen !== null && diasRen <= AVISO_RENOVACION_ITSE_DIAS ? { t: `Renovación en ${diasRen} días`, cls: "bg-aviso text-white" }
    : { t: "Vigente", cls: "bg-teal text-white" };
  const n = (x: number | null, d = 0) => (x === null ? "—" : x.toLocaleString("es-PE", { minimumFractionDigits: d, maximumFractionDigits: d }));
  async function guardar() {
    setMsg("");
    try {
      await enviar("seguridad", { tipo: "cert_itse", id: r.id, datos: v });
      setEditando(false);
      onCambio();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar");
    }
  }
  async function subir(fs: FileList | null) {
    if (!fs?.length) return;
    setMsg("");
    for (const f of Array.from(fs)) {
      if (!claseArchivoPlano(f.name)) { setMsg(`«${f.name}»: sube PDF o imágenes`); continue; }
      if (f.size > MAX_PLANO) { setMsg(`«${f.name}» pesa más de ${MAX_PLANO / 1024 / 1024} MB`); continue; }
      try {
        await subirArchivoPlano(r.id, f, f.name, (p) => setAvance(`${f.name} · ${Math.round(p * 100)} %`));
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "No se pudo subir el archivo");
      }
    }
    setAvance(null);
    if (entrada.current) entrada.current.value = "";
    onCambio();
  }
  async function quitar(id: number) {
    const x = await fetch(`/api/gestion/planos?archivo=${id}`, { method: "DELETE" });
    if (!x.ok) setMsg((await x.json().catch(() => ({})))?.error || "No se pudo quitar");
    onCambio();
  }
  const dato = (t: string, val: ReactNode) => (
    <div><dt className="text-[11px] uppercase tracking-wider text-ink-soft">{t}</dt><dd className="font-medium">{val || "—"}</dd></div>
  );
  const campo = (k: keyof CertificadoItse, t: string, tipo: "text" | "date" | "number" = "text") => (
    <label className="block text-xs"><span className="text-ink-soft">{t}</span>
      <input type={tipo} className={INPUT} value={v[k] === null || v[k] === undefined ? "" : String(v[k])}
        onChange={(e) => setV({ ...v, [k]: tipo === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : tipo === "date" ? (e.target.value || null) : e.target.value })} />
    </label>
  );
  return (
    <Seccion
      titulo={<>Certificado ITSE N° {c.numero}</>}
      extra={
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${estado.cls}`}>{estado.t}</span>
          {esAdmin && <button type="button" className={BOTON} onClick={() => { setV(c); setEditando(!editando); }}>{editando ? "Cancelar" : "Editar"}</button>}
        </div>
      }
    >
      {editando ? (
        <div className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {campo("numero", "N° de certificado")}{campo("nivel", "Nivel de riesgo")}{campo("resolucion", "Resolución")}{campo("expediente", "Expediente")}
          {campo("expedicion", "Expedición", "date")}{campo("renovacion", "Solicitar renovación desde", "date")}{campo("caducidad", "Caducidad", "date")}{campo("diligencia", "Diligencia ITSE", "date")}
          {campo("aforo", "Aforo (personas)", "number")}{campo("area_ocupada", "Área ocupada m²", "number")}{campo("area_techada", "Área techada m²", "number")}{campo("giro", "Giro")}
          {campo("direccion", "Dirección")}{campo("licencia", "Licencia de funcionamiento")}{campo("licencia_fecha", "Fecha de la licencia", "date")}
          <label className="block text-xs sm:col-span-2 lg:col-span-4"><span className="text-ink-soft">Notas</span>
            <textarea className={INPUT} rows={3} value={v.notas} onChange={(e) => setV({ ...v, notas: e.target.value })} />
          </label>
          <div className="sm:col-span-2 lg:col-span-4"><button type="button" className={BOTON_P} onClick={() => void guardar()}>Guardar</button></div>
        </div>
      ) : (
        <div className="p-4 space-y-4 text-sm">
          <dl className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            {dato("Expedición", formatoFecha(c.expedicion))}
            {dato("Solicitar renovación desde", <>{formatoFecha(c.renovacion)}{diasRen !== null && diasRen > 0 && <span className="text-ink-soft font-normal"> · en {diasRen} días</span>}</>)}
            {dato("Caducidad", <>{formatoFecha(c.caducidad)}{diasCad !== null && diasCad >= 0 && <span className="text-ink-soft font-normal"> · en {diasCad} días</span>}</>)}
            {dato("Aforo aprobado", c.aforo !== null ? `${n(c.aforo)} personas` : "")}
            {dato("Nivel de riesgo", c.nivel)}
            {dato("Área ocupada / techada", `${n(c.area_ocupada, 2)} m² / ${n(c.area_techada, 2)} m²`)}
            {dato("Resolución", c.resolucion)}
            {dato("Expediente", c.expediente)}
            {dato("Diligencia ITSE", formatoFecha(c.diligencia))}
            {dato("Licencia de funcionamiento", c.licencia ? `${c.licencia}${c.licencia_fecha ? ` (${formatoFecha(c.licencia_fecha)})` : ""}` : "")}
            {dato("Giro", c.giro)}
            {dato("Dirección", c.direccion)}
          </dl>
          {c.notas && <p className="text-xs text-ink-soft">{c.notas}</p>}
          <div>
            <p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Documentos ({archivos.length})</p>
            {archivos.length === 0 && <p className="text-xs text-ink-soft">Aún no hay PDF: sube el certificado, la resolución y las declaraciones juradas.</p>}
            <ul className="divide-y divide-line">
              {archivos.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-1.5">
                  <a href={URL_ARCHIVO_CERT(a.id)} target="_blank" rel="noreferrer" className="truncate underline underline-offset-2">{a.nombre}</a>
                  <span className="flex gap-3 shrink-0 text-xs">
                    <a href={URL_ARCHIVO_CERT(a.id, true)} className="text-ink-soft hover:text-ink">Descargar</a>
                    {esAdmin && <button type="button" className="text-danger" onClick={() => void quitar(a.id)}>Quitar</button>}
                  </span>
                </li>
              ))}
            </ul>
            {esAdmin && (
              <label className={`${BOTON} inline-flex items-center gap-2 cursor-pointer mt-2`}>
                {avance ?? "Subir PDF (certificado, resolución, DJ)…"}
                <input ref={entrada} type="file" multiple accept=".pdf,image/*" className="sr-only" disabled={!!avance} onChange={(e) => void subir(e.target.files)} />
              </label>
            )}
          </div>
        </div>
      )}
      {msg && <p className="px-4 pb-3 text-sm text-danger">{msg}</p>}
    </Seccion>
  );
}

// ───────── Control de acceso ─────────

const CHIP_ESTADO_ACCESO: Record<string, string> = {
  OPERATIVO: "bg-teal-soft text-teal", OBSERVADO: "bg-aviso text-white", INTERMITENTE: "bg-aviso/30 text-ink",
  "EN MANTENIMIENTO": "bg-concrete-dim text-ink", "FUERA DE SERVICIO": "bg-danger text-white", RESERVA: "bg-page border border-line text-ink-soft",
};
const MARCA_CHEQUEO: Record<ResultadoChequeo, { t: string; cls: string }> = {
  "SÍ": { t: "✓", cls: "bg-teal-soft text-teal" }, NO: { t: "✗", cls: "bg-danger text-white" }, "N/A": { t: "–", cls: "bg-page text-ink-soft" }, "": { t: "?", cls: "bg-concrete-dim text-ink-soft" },
};

/** Checklist de control de acceso del campus: dispositivos por tablero, chequeos, fallas e inconsistencias. */
function ControlAcceso({ r, hoy, esAdmin, onCambio }: { r: Registro<ChecklistAcceso> | null; hoy: string; esAdmin: boolean; onCambio: () => void }) {
  const [ver, setVer] = useState<"todos" | "falla" | "alarma" | "reserva">("todos");
  const [tablero, setTablero] = useState("");
  const [q, setQ] = useState("");
  const [editando, setEditando] = useState<number | null>(null);
  const [borrador, setBorrador] = useState<DispositivoAcceso | null>(null);
  const [verInc, setVerInc] = useState(false);
  const [nuevo, setNuevo] = useState<{ archivo: string; local: string; dispositivos: DispositivoAcceso[] } | null>(null);
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const confirmar = useConfirmarEnLinea();
  const ck = r?.datos ?? null;
  const ds = ck?.dispositivos ?? [];
  const guardar = async (dispositivos: DispositivoAcceso[], extra: Partial<ChecklistAcceso> = {}) => {
    setMsg("");
    setGuardando(true);
    try {
      await enviar("seguridad", { tipo: "acceso", id: r?.id ?? null, datos: { local: ck?.local ?? "", archivo: ck?.archivo ?? "", cargado: ck?.cargado ?? hoy, ...extra, dispositivos } });
      onCambio();
      return true;
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar");
      return false;
    } finally {
      setGuardando(false);
    }
  };
  async function leer(f: File | undefined) {
    if (!f) return;
    setMsg("");
    try {
      const res = leerChecklistAcceso(await leerArchivoExcel(f));
      if ("error" in res) setMsg(res.error);
      else setNuevo({ archivo: f.name, local: res.local, dispositivos: res.dispositivos });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo leer el Excel");
    }
    if (entrada.current) entrada.current.value = "";
  }

  const conFalla = ds.filter(accesoConFalla);
  const alarmas = ds.filter((d) => esControlador(d) && d.chequeos[7] === "NO");
  const reserva = ds.filter((d) => d.estado === "RESERVA");
  const total = ds.reduce((s, d) => s + (d.cant || 1), 0);
  const operativos = ds.filter((d) => d.estado === "OPERATIVO").reduce((s, d) => s + (d.cant || 1), 0);
  const ultima = ds.map((d) => d.fecha).filter(Boolean).sort().pop() ?? null;
  const diasRev = ultima ? diasEntre(ultima, hoy) : null;
  const inc = inconsistenciasAcceso(ds);
  const tableros = [...new Set(ds.map((d) => d.tablero).filter(Boolean))].sort();
  const qn = claveTexto(q);
  const lista = ds
    .filter((d) => ver === "todos" || (ver === "falla" ? accesoConFalla(d) : ver === "alarma" ? alarmas.includes(d) : d.estado === "RESERVA"))
    .filter((d) => !tablero || d.tablero === tablero)
    .filter((d) => !qn || claveTexto(`${d.nombre} ${d.codigo} ${d.ubicacion} ${d.piso} ${d.modelo} ${d.observaciones}`).includes(qn));
  const alternar = (v: typeof ver) => setVer(ver === v ? "todos" : v);

  return (
    <Seccion
      titulo={`Control de acceso${ck?.local ? ` · ${ck.local}` : ""} (${total} equipos)`}
      extra={
        <div className="flex flex-wrap gap-2">
          {ds.length > 0 && (
            <button type="button" className={BOTON} onClick={() => descargarExcelInventario(
              [{ titulo: "Ítem", ancho: 6 }, { titulo: "Equipo", ancho: 22 }, { titulo: "Código", ancho: 12 }, { titulo: "Marca", ancho: 8 }, { titulo: "Modelo", ancho: 18 },
                { titulo: "Tablero", ancho: 12 }, { titulo: "Dir.", ancho: 5 }, { titulo: "Ubicación", ancho: 30 }, { titulo: "Piso", ancho: 10 }, { titulo: "Pab.", ancho: 6 },
                { titulo: "Estado", ancho: 14 }, { titulo: "Fecha", ancho: 11 }, ...CHEQUEOS_ACCESO.map((t) => ({ titulo: `${t} OK`, ancho: 9 })), { titulo: "Observaciones", ancho: 50 }],
              ds.map((d) => [d.item, d.nombre, d.codigo, d.marca, d.modelo, d.tablero, d.direccion, d.ubicacion, d.piso, d.pabellon, d.estado, formatoFecha(d.fecha), ...d.chequeos, d.observaciones]),
              { titulo: `Checklist de control de acceso${ck?.local ? ` · ${ck.local}` : ""}`, detalle: `${total} equipos · revisión del ${formatoFecha(ultima)}` }, "control-de-acceso", "Checklist")}>
              Descargar Excel
            </button>
          )}
          {esAdmin && (
            <label className={`${BOTON} cursor-pointer`}>
              Cargar Excel de la revisión
              <input ref={entrada} type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => void leer(e.target.files?.[0])} />
            </label>
          )}
        </div>
      }
    >
      <div className="p-4 space-y-4 text-sm">
        {msg && <p className="text-danger">{msg}</p>}
        {nuevo && (
          <div className="rounded-md border border-amber bg-amber/10 p-3 text-sm flex flex-wrap items-center gap-3">
            <span>
              «{nuevo.archivo}»: {nuevo.dispositivos.length} filas, {nuevo.dispositivos.filter(accesoConFalla).length} con falla.
              {ds.length ? " Reemplaza el checklist actual (el de la revisión anterior se descarga antes si lo quieres guardar)." : ""}
            </span>
            <button type="button" disabled={guardando}
              className={confirmar.armado === "ck" || !ds.length ? BOTON_P : BOTON}
              onClick={() => (ds.length ? confirmar.pedir("ck", () => void guardar(nuevo.dispositivos, { archivo: nuevo.archivo, local: nuevo.local || ck?.local || "", cargado: hoy }).then((ok) => ok && setNuevo(null)))
                : void guardar(nuevo.dispositivos, { archivo: nuevo.archivo, local: nuevo.local, cargado: hoy }).then((ok) => ok && setNuevo(null)))}>
              {confirmar.armado === "ck" ? "¿Seguro? Clic otra vez para reemplazar" : ds.length ? "Reemplazar checklist" : "Guardar checklist"}
            </button>
            <button type="button" className={BOTON} onClick={() => setNuevo(null)}>Cancelar</button>
          </div>
        )}
        {!ds.length ? (
          <p className="text-ink-soft">Aún no hay checklist de control de acceso. {esAdmin ? "Carga el Excel de la última revisión." : ""}</p>
        ) : (
          <>
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
              <Kpi titulo="Operativos" valor={`${operativos}/${total}`} tono={operativos === total - reserva.length ? "text-teal" : ""} activo={ver === "todos"} onClick={() => setVer("todos")} />
              <Kpi titulo="Con falla u observados" valor={conFalla.length} tono={conFalla.length ? "text-danger" : "text-teal"} activo={ver === "falla"} onClick={() => alternar("falla")} />
              <Kpi titulo="Controladores con alarmas" valor={`${alarmas.length}/${ds.filter(esControlador).length}`} tono={alarmas.length ? "text-aviso" : "text-teal"} activo={ver === "alarma"} onClick={() => alternar("alarma")} detalle="«Sin alarmas: NO»" />
              <Kpi titulo="En reserva" valor={reserva.length} activo={ver === "reserva"} onClick={() => alternar("reserva")} />
              <Kpi titulo="Última revisión" valor={formatoFecha(ultima)} tono={diasRev !== null && diasRev > AVISO_REVISION_ACCESO_DIAS ? "text-danger" : ""}
                detalle={diasRev === null ? undefined : `hace ${diasRev} días${diasRev > AVISO_REVISION_ACCESO_DIAS ? ": toca revisar" : ""}`} />
            </div>

            {inc.length > 0 && (
              <div className="rounded-md border border-line bg-page p-3">
                <button type="button" className="font-semibold text-left w-full" onClick={() => setVerInc(!verInc)}>
                  {verInc ? "▾" : "▸"} {inc.length} dato(s) del checklist que no cuadran (corregir con el proveedor en la próxima revisión)
                </button>
                {verInc && <ul className="mt-2 list-disc pl-5 space-y-0.5 text-xs">{inc.map((x, i) => <li key={i}>Ítem {x.item}: {x.texto}</li>)}</ul>}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar dispositivo, código, ubicación u observación…" className={`${INPUT_B} flex-1 min-w-[14rem]`} />
              <select value={tablero} onChange={(e) => setTablero(e.target.value)} className={`${INPUT_B} w-44`} aria-label="Tablero">
                <option value="">Todos los tableros</option>{tableros.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-line">
                  <th className={TH}>Dispositivo</th><th className={TH}>Ubicación</th><th className={TH}>Tablero</th>
                  <th className={TH} title={CHEQUEOS_ACCESO.join(" · ")}>Chequeos</th><th className={TH}>Estado</th>
                </tr></thead>
                <tbody>
                  {lista.map((d) => {
                    const abierto = editando === d.item && borrador;
                    return (
                      <Fragment key={d.item}>
                        <tr className={`border-b border-line align-top ${esAdmin ? "cursor-pointer hover:bg-page" : ""}`}
                          onClick={() => { if (!esAdmin) return; if (editando === d.item) { setEditando(null); setBorrador(null); } else { setEditando(d.item); setBorrador({ ...d, chequeos: [...d.chequeos] }); } }}>
                          <td className={TD}>
                            <span className="font-medium">{d.nombre}{d.cant > 1 ? ` (×${d.cant})` : ""}</span>
                            <span className="block text-xs text-ink-soft">{[d.codigo, d.marca, d.modelo].filter(Boolean).join(" · ")}</span>
                            {d.observaciones && <span className="block text-xs mt-0.5">{d.observaciones}</span>}
                          </td>
                          <td className={`${TD} text-xs`}>{d.ubicacion}<span className="block text-ink-soft">{[d.piso, d.pabellon ? `Pab. ${d.pabellon}` : ""].filter(Boolean).join(" · ")}</span></td>
                          <td className={`${TD} text-xs whitespace-nowrap`}>{d.tablero || "—"}{d.direccion ? <span className="block text-ink-soft">dir. {d.direccion}</span> : null}{d.ip ? <span className="block text-ink-soft">{d.ip}</span> : null}</td>
                          <td className={TD}>
                            <span className="inline-flex gap-0.5">
                              {CHEQUEOS_ACCESO.map((t, k) => {
                                const m = MARCA_CHEQUEO[(d.chequeos[k] ?? "") as ResultadoChequeo];
                                return <span key={t} title={`${t}: ${d.chequeos[k] || "sin dato"}`} className={`w-5 h-5 inline-flex items-center justify-center rounded text-[11px] font-bold ${m.cls}`}>{m.t}</span>;
                              })}
                            </span>
                          </td>
                          <td className={TD}>
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${CHIP_ESTADO_ACCESO[d.estado] ?? "bg-concrete-dim"}`}>{d.estado || "—"}</span>
                            <span className="block text-xs text-ink-soft mt-0.5">{formatoFecha(d.fecha)}</span>
                          </td>
                        </tr>
                        {abierto && borrador && (
                          <tr className="border-b border-line bg-page">
                            <td colSpan={5} className="p-3">
                              <div className="grid gap-2 sm:grid-cols-4 text-xs">
                                <label><span className="text-ink-soft">Estado</span>
                                  <select className={INPUT} value={borrador.estado} onChange={(e) => setBorrador({ ...borrador, estado: e.target.value })}>
                                    {[...new Set([...ESTADOS_ACCESO, borrador.estado])].filter(Boolean).map((x) => <option key={x}>{x}</option>)}
                                  </select></label>
                                <label><span className="text-ink-soft">Fecha de revisión</span>
                                  <input type="date" className={INPUT} value={borrador.fecha ?? ""} onChange={(e) => setBorrador({ ...borrador, fecha: e.target.value || null })} /></label>
                                <label className="sm:col-span-2"><span className="text-ink-soft">Observaciones</span>
                                  <input className={INPUT} value={borrador.observaciones} onChange={(e) => setBorrador({ ...borrador, observaciones: e.target.value })} /></label>
                                <div className="sm:col-span-4 flex flex-wrap gap-2">
                                  {CHEQUEOS_ACCESO.map((t, k) => (
                                    <label key={t} className="flex items-center gap-1"><span className="text-ink-soft">{t}</span>
                                      <select className={`${INPUT_B} w-auto py-1`} value={borrador.chequeos[k] ?? ""}
                                        onChange={(e) => { const c = [...borrador.chequeos]; c[k] = e.target.value as ResultadoChequeo; setBorrador({ ...borrador, chequeos: c }); }}>
                                        <option value="SÍ">SÍ</option><option value="NO">NO</option><option value="N/A">N/A</option><option value="">—</option>
                                      </select></label>
                                  ))}
                                </div>
                                <div className="sm:col-span-4 flex gap-2">
                                  <button type="button" className={BOTON_P} disabled={guardando}
                                    onClick={() => void guardar(ds.map((x) => (x.item === d.item ? borrador : x))).then((ok) => { if (ok) { setEditando(null); setBorrador(null); } })}>
                                    {guardando ? "Guardando…" : "Guardar"}
                                  </button>
                                  <button type="button" className={BOTON} onClick={() => { setEditando(null); setBorrador(null); }}>Cancelar</button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {lista.length === 0 && <tr><td colSpan={5} className={`${TD} text-ink-soft`}>Ningún dispositivo con estos filtros.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-ink-soft">
              Chequeos (✓ sí · ✗ no · – no aplica): {CHEQUEOS_ACCESO.join(", ")}. Fuente: {ck?.archivo || "checklist"}, cargado el {formatoFecha(ck?.cargado ?? null)}.
              {esAdmin ? " Clic en un dispositivo para actualizar su estado, chequeos u observaciones." : ""} Las fallas y las alarmas también se ven en Panel → Observaciones.
            </p>
          </>
        )}
      </div>
    </Seccion>
  );
}

export function Seguridad() {
  const me = useMe();
  const esAdmin = me?.rol === "admin";
  const { data, error, recargar } = useApi<DatosSeguridad>("/api/gestion/seguridad");
  const [filtro, setFiltro] = useState<"pendientes" | "vencidas" | "todas">("pendientes");
  const [abierta, setAbierta] = useState<number | null>(null);
  const [nueva, setNueva] = useState(false);
  const hoy = data?.hoy ?? hoyLima();
  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;
  const obs = data.observaciones;
  const pendiente = (o: ObservacionItse) => o.estado !== "Levantada";
  const vencida = (o: ObservacionItse) => pendiente(o) && !!o.limite && o.limite < hoy;
  const itsePend = data.itse.filter((r) => (r.datos.ultimo ? semaforo(proximoPreventivo(r.datos), hoy) : "sin_dato") !== "al_dia");
  const lista = obs
    .filter((r) => (filtro === "todas" ? true : filtro === "vencidas" ? vencida(r.datos) : pendiente(r.datos)))
    .sort((a, b) =>
      Number(pendiente(b.datos)) - Number(pendiente(a.datos)) ||
      PRIORIDADES_OBS.indexOf(a.datos.prioridad) - PRIORIDADES_OBS.indexOf(b.datos.prioridad) ||
      (a.datos.limite ?? "9999").localeCompare(b.datos.limite ?? "9999"));
  const totalPlano = (data.plano?.datos.bloques ?? []).reduce(
    (s, b) => s + ((data.plano!.datos.mapa?.[b.bloque] ?? b.tipo) && data.plano!.datos.mapa?.[b.bloque] !== "No es de seguridad" ? Object.values(b.porNivel).reduce((x, n) => x + n, 0) : 0), 0);
  return (
    <div className="space-y-4">
      {data.cert && <CertificadoItseVista r={data.cert} archivos={data.certArchivos ?? []} hoy={hoy} esAdmin={esAdmin} onCambio={recargar} />}
      {(data.acceso || esAdmin) && <ControlAcceso r={data.acceso ?? null} hoy={hoy} esAdmin={esAdmin} onCambio={recargar} />}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Observaciones pendientes" valor={obs.filter((r) => pendiente(r.datos)).length} activo={filtro === "pendientes"} onClick={() => setFiltro("pendientes")}
          detalle={`${obs.filter((r) => r.datos.estado === "Levantada").length} levantadas`} />
        <Kpi titulo="Con plazo vencido" valor={obs.filter((r) => vencida(r.datos)).length} tono={obs.some((r) => vencida(r.datos)) ? "text-danger" : ""}
          activo={filtro === "vencidas"} onClick={() => setFiltro("vencidas")} />
        <Kpi titulo="Servicios ITSE vencidos o por vencer" valor={itsePend.length} tono={itsePend.length ? "text-aviso" : "text-teal"} detalle={`de ${data.itse.length} que revisa la ITSE`} />
        <Kpi titulo="Elementos de seguridad en el plano" valor={totalPlano} detalle={data.plano ? `plano del ${formatoFecha(data.plano.datos.cargado ?? null)}` : "aún sin plano"} />
      </div>

      <Seccion
        titulo={`Observaciones ITSE (${lista.length})`}
        extra={
          <div className="flex flex-wrap gap-2">
            <select value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)} className={`${INPUT_B} w-40`}>
              <option value="pendientes">Pendientes</option><option value="vencidas">Plazo vencido</option><option value="todas">Todas</option>
            </select>
            <button type="button" className={BOTON} disabled={!obs.length} onClick={() => descargarExcelInventario(
              [{ titulo: "Observación", ancho: 50 }, { titulo: "Ubicación", ancho: 26 }, { titulo: "Origen", ancho: 22 }, { titulo: "Prioridad", ancho: 9 },
                { titulo: "Estado", ancho: 11 }, { titulo: "Responsable", ancho: 20 }, { titulo: "Plazo", ancho: 11 }, { titulo: "Levantada", ancho: 11 }, { titulo: "Evidencia", ancho: 36 }, { titulo: "Base normativa", ancho: 40 }, { titulo: "Detalle", ancho: 50 }],
              lista.map(({ datos: o }) => [o.titulo, o.ubicacion ?? "", o.origen ?? "", o.prioridad, o.estado, o.responsable ?? "", o.limite, o.levantada ?? null, o.evidencia ?? "", o.norma ?? "", o.detalle ?? ""]),
              { titulo: `Observaciones ITSE · ${nombreCampus(me?.campus)}`, detalle: `Al ${formatoFecha(hoy)} · ${lista.length} observación(es)` }, "observaciones-itse", "Observaciones")}>
              Descargar Excel
            </button>
            {esAdmin && <button type="button" className={BOTON} onClick={() => setNueva(!nueva)}>+ Observación</button>}
          </div>
        }
      >
        {esAdmin && <DetectarObservaciones ya={new Set(obs.map((r) => r.datos.clave ?? "").filter(Boolean))} onListo={recargar} />}
        {nueva && <NuevaObservacion onListo={() => { setNueva(false); recargar(); }} />}
        {lista.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">
            {obs.length ? "No hay observaciones con este filtro." : "Aún no hay observaciones. Agrégalas desde el acta de la ITSE o usa «Detectar en los planos»."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-page border-b border-line">
                <tr><th className={TH}>Observación</th><th className={TH}>Prioridad</th><th className={TH}>Estado</th><th className={TH}>Responsable</th><th className={TH}>Plazo</th><th className={TH}></th></tr>
              </thead>
              <tbody>
                {lista.map((r) => {
                  const o = r.datos;
                  const s = pendiente(o) && o.limite ? semaforo(o.limite, hoy, 7) : null;
                  return (
                    <FilaObservacion key={r.id} r={r} esAdmin={esAdmin} abierta={abierta === r.id} onAbrir={() => setAbierta(abierta === r.id ? null : r.id)} onCambio={recargar}
                      plazo={o.limite ? <>{formatoFecha(o.limite)} {s && s !== "al_dia" && <Chip s={s} texto={s === "vencido" ? `Vencida ${-diasEntre(hoy, o.limite)} d` : `En ${diasEntre(hoy, o.limite)} d`} />}</> : "—"} />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>

      <Seccion titulo={`Servicios que revisa la ITSE (${data.itse.length})`} extra={<Link href="/gestion/preventivos" prefetch={false} className={BOTON}>Ir a Preventivos</Link>}>
        {data.itse.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">En Preventivos, marca «Lo revisa la ITSE» en los servicios (extintores, luces de emergencia, pozos a tierra…) y aparecerán aquí con su vencimiento.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {[...data.itse].sort((a, b) => (proximoPreventivo(a.datos) ?? "0").localeCompare(proximoPreventivo(b.datos) ?? "0")).map((r) => {
              const prox = proximoPreventivo(r.datos);
              const s: Semaforo = r.datos.ultimo ? semaforo(prox, hoy) : "sin_dato";
              return (
                <li key={r.id} className="px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium flex-1 min-w-[14rem]">{r.datos.servicio}</span>
                  <span className="text-xs text-ink-soft">último {formatoFecha(r.datos.ultimo)} · próximo {prox ? formatoFecha(prox) : "—"}</span>
                  <Chip s={s} texto={s === "sin_dato" ? "Sin registro" : s === "vencido" ? `Vencido ${-diasEntre(hoy, prox!)} d` : s === "por_vencer" ? `En ${diasEntre(hoy, prox!)} d` : "Al día"} />
                </li>
              );
            })}
          </ul>
        )}
      </Seccion>

      <PlanoSeguridadVista plano={data.plano} esAdmin={esAdmin} onCambio={recargar} />
      <NormasReferencia />
    </div>
  );
}

/** Normas técnicas en las que se basan las observaciones, con su vigencia (revisada a la fecha indicada). */
function NormasReferencia() {
  return (
    <Seccion titulo={`Normas técnicas de referencia · tableros eléctricos e ITSE (${NORMAS_TECNICAS.length})`} extra={<span className="text-xs text-ink-soft">Vigencia revisada al {formatoFecha(VIGENCIA_NORMAS_REVISADA)}</span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-page border-b border-line"><tr><th className={TH}>Norma</th><th className={TH}>Aprobada por</th><th className={TH}>Se usa para</th><th className={TH}>Estado</th></tr></thead>
          {([["electrico", "Tableros eléctricos"], ["itse", "Inspección ITSE (arquitectura, estructuras, sanitarias, contra incendio y procedimiento)"]] as const).map(([g, titulo]) => (
          <tbody key={g}>
            <tr className="bg-page border-b border-line"><td colSpan={4} className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-ink-soft">{titulo} ({NORMAS_TECNICAS.filter((n) => (n.grupo ?? "electrico") === g).length})</td></tr>
            {NORMAS_TECNICAS.filter((n) => (n.grupo ?? "electrico") === g).map((n) => (
              <tr key={n.clave} className="border-b border-line align-top">
                <td className={TD}><b>{n.clave}</b> · {n.nombre}</td>
                <td className={`${TD} text-ink-soft`}>{n.dispositivo}</td>
                <td className={`${TD} text-xs text-ink-soft`}>{n.aplica ?? "—"}</td>
                <td className={TD}><span className={`text-xs font-medium ${n.estado.startsWith("Vigente") && !n.estado.includes("·") ? "text-teal" : n.estado.startsWith("Referencia") ? "text-ink-soft" : "text-aviso"}`}>{n.estado}</span>{n.nota && <span className="block text-xs text-ink-soft mt-0.5">{n.nota}</span>}</td>
              </tr>
            ))}
          </tbody>
          ))}
        </table>
      </div>
      <p className="px-4 py-3 text-xs text-ink-soft">El reglamento ITSE (D.S. 002-2018-PCM) sigue vigente mientras el Ministerio de Vivienda elabora uno nuevo (R.M. 173-2026-VIVIENDA). Son referencias para sustentar cada observación; el artículo exacto aplicable a cada caso debe confirmarlo el ingeniero electricista o el inspector ITSE.</p>
    </Seccion>
  );
}

function FilaObservacion({ r, esAdmin, abierta, onAbrir, onCambio, plazo }: {
  r: Registro<ObservacionItse>; esAdmin: boolean; abierta: boolean; onAbrir: () => void; onCambio: () => void; plazo: ReactNode;
}) {
  const o = r.datos;
  return (
    <>
      <tr className={`border-b border-line ${o.estado === "Levantada" ? "opacity-60" : ""}`}>
        <td className={TD}>
          <span className="font-medium">{o.titulo}</span>
          <span className="block text-xs text-ink-soft">{[o.ubicacion, o.origen].filter(Boolean).join(" · ")}</span>
          {o.norma && <span className="block text-xs text-slate-ink">Base: {o.norma}</span>}
        </td>
        <td className={TD}><span className={`text-xs font-medium ${o.prioridad === "Alta" ? "text-danger" : o.prioridad === "Media" ? "text-aviso" : "text-ink-soft"}`}>{o.prioridad}</span></td>
        <td className={TD}><span className={`text-[11px] rounded px-1.5 py-0.5 font-medium ${COLOR_OBS[o.estado]}`}>{o.estado}</span></td>
        <td className={TD}>{o.responsable || "—"}</td>
        <td className={`${TD} whitespace-nowrap`}>{plazo}</td>
        <td className={TD}><button type="button" className={BOTON} onClick={onAbrir}>{abierta ? "Cerrar" : esAdmin ? "Gestionar" : "Ver"}</button></td>
      </tr>
      {abierta && (
        <tr className="border-b border-line bg-page/60">
          <td colSpan={6} className="px-3 py-3"><EditorObservacion r={r} esAdmin={esAdmin} onCambio={onCambio} /></td>
        </tr>
      )}
    </>
  );
}

function CamposObservacion({ o, set, esAdmin }: { o: ObservacionItse; set: (o: ObservacionItse) => void; esAdmin: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm">
      <label className="sm:col-span-2 lg:col-span-4">Observación<input className={INPUT} disabled={!esAdmin} maxLength={LIMITES_OBS.titulo} value={o.titulo} onChange={(e) => set({ ...o, titulo: e.target.value })} placeholder="Ej.: Falta señal de salida en pasadizo del piso 3" /></label>
      <label className="lg:col-span-2">Ubicación<input className={INPUT} disabled={!esAdmin} value={o.ubicacion ?? ""} onChange={(e) => set({ ...o, ubicacion: e.target.value })} placeholder="Pab. A · Piso 3 · pasadizo" /></label>
      <label>Origen<input className={INPUT} disabled={!esAdmin} value={o.origen ?? ""} onChange={(e) => set({ ...o, origen: e.target.value })} placeholder="ITSE 2026, inspección interna…" /></label>
      <label>Prioridad
        <select className={INPUT} disabled={!esAdmin} value={o.prioridad} onChange={(e) => set({ ...o, prioridad: e.target.value as ObservacionItse["prioridad"] })}>
          {PRIORIDADES_OBS.map((p) => <option key={p}>{p}</option>)}
        </select>
      </label>
      <label>Estado
        <select className={INPUT} disabled={!esAdmin} value={o.estado} onChange={(e) => set({ ...o, estado: e.target.value as ObservacionItse["estado"], levantada: e.target.value === "Levantada" ? o.levantada ?? hoyLima() : null })}>
          {ESTADOS_OBS_ITSE.map((p) => <option key={p}>{p}</option>)}
        </select>
      </label>
      <label>Responsable<input className={INPUT} disabled={!esAdmin} value={o.responsable ?? ""} onChange={(e) => set({ ...o, responsable: e.target.value })} /></label>
      <label>Plazo para levantarla<input type="date" className={INPUT} disabled={!esAdmin} value={o.limite ?? ""} onChange={(e) => set({ ...o, limite: e.target.value || null })} /></label>
      {o.estado === "Levantada" && <label>Levantada el<input type="date" className={INPUT} disabled={!esAdmin} max={hoyLima()} value={o.levantada ?? ""} onChange={(e) => set({ ...o, levantada: e.target.value || null })} /></label>}
      <label className="sm:col-span-2">Evidencia (enlace a foto, informe o acta)<input className={INPUT} disabled={!esAdmin} value={o.evidencia ?? ""} onChange={(e) => set({ ...o, evidencia: e.target.value })} placeholder="https://…sharepoint.com/…" /></label>
      <label className="sm:col-span-2">Base normativa (norma técnica vigente)
        <input className={INPUT} disabled={!esAdmin} list="bases-normativas" maxLength={300} value={o.norma ?? ""} onChange={(e) => set({ ...o, norma: e.target.value })} placeholder="Ej.: CNE-U Regla 020-132" />
        <datalist id="bases-normativas">{BASES_SUGERIDAS.map((b) => <option key={b} value={b} />)}</datalist>
      </label>
      <label className="sm:col-span-2 lg:col-span-4">Detalle<textarea className={INPUT} rows={2} disabled={!esAdmin} maxLength={LIMITES_OBS.texto} value={o.detalle ?? ""} onChange={(e) => set({ ...o, detalle: e.target.value })} /></label>
    </div>
  );
}

function EditorObservacion({ r, esAdmin, onCambio }: { r: Registro<ObservacionItse>; esAdmin: boolean; onCambio: () => void }) {
  const [o, setO] = useState<ObservacionItse>(r.datos);
  const estado = useAutoGuardar(o, (v) => enviar("seguridad", { tipo: "obs_itse", id: r.id, datos: v }).then(onCambio), esAdmin && o.titulo.trim().length > 0);
  return (
    <div className="space-y-2">
      <CamposObservacion o={o} set={setO} esAdmin={esAdmin} />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-3">
          <Guardado estado={estado} />
          {o.evidencia && <a href={o.evidencia} target="_blank" rel="noreferrer" className="text-xs underline">Abrir evidencia</a>}
        </span>
        {esAdmin && <BotonBorrar texto="Borrar observación" onBorrar={() => borrar("seguridad", r.id).then(onCambio).catch(() => {})} />}
      </div>
    </div>
  );
}

function NuevaObservacion({ onListo }: { onListo: () => void }) {
  const [o, setO] = useState<ObservacionItse>({ ...OBS_VACIA, limite: sumarDias(hoyLima(), 30, false) });
  const [msg, setMsg] = useState("");
  return (
    <div className="p-3 border-b border-line bg-page/60 space-y-2">
      <CamposObservacion o={o} set={setO} esAdmin />
      <div className="flex items-center gap-2">
        <button type="button" className={BOTON_P} disabled={!o.titulo.trim()} onClick={() => enviar("seguridad", { tipo: "obs_itse", datos: o }).then(onListo).catch((e) => setMsg(e.message))}>
          Agregar observación
        </button>
        {msg && <span className="text-xs text-danger">{msg}</span>}
      </div>
    </div>
  );
}

/**
 * Observaciones que se ven en los planos sin ir a campo: circuitos de tomacorrientes sin interruptor diferencial
 * (lo pide el Código Nacional de Electricidad y es observación típica de la ITSE).
 */
function DetectarObservaciones({ ya, onListo }: { ya: Set<string>; onListo: () => void }) {
  const [lista, setLista] = useState<ObservacionItse[] | null>(null);
  const [estado, setEstado] = useState("");
  async function detectar() {
    setEstado("Revisando los cuadros de cargas…");
    try {
      const { C, ubic } = await cargarTableros();
      const out: ObservacionItse[] = [];
      for (const [t, d] of Object.entries(C)) {
        for (const c of d.f ?? []) {
          const desc = String(c[3] ?? "");
          if (!/TOMA/i.test(desc) || /RESERVA/i.test(desc) || String(c[2] ?? "").trim()) continue;
          const clave = `dif:${t}:${c[0]}`;
          if (ya.has(clave)) continue;
          out.push({
            ...OBS_VACIA, clave, prioridad: "Alta", limite: sumarDias(hoyLima(), 30, false),
            titulo: `Circuito ${c[0]} del tablero ${t} (tomacorrientes) sin interruptor diferencial`,
            detalle: `${desc}${c[1] ? ` · interruptor ${c[1]}` : ""}${c[4] ? ` · cable ${c[4]}` : ""}. Instalar diferencial de 30 mA o confirmar en campo que ya existe y actualizar el plano.`,
            ubicacion: `Tablero ${t}${ubic[t] ? ` · ${ubic[t]}` : ""}`, origen: "Revisión de planos (unifilares IE-0116)",
            norma: /BAÑO|SS\.?\s?HH|SERVICIOS HIGI/i.test(desc) ? "CNE-U Regla 020-132 y Regla 150-700 (13) (tomacorrientes en baños)" : "CNE-U Regla 020-132 (interruptor diferencial de 30 mA)",
          });
        }
      }
      setLista(out);
      setEstado(out.length ? "" : "No hay observaciones nuevas en los planos.");
    } catch (e) {
      setEstado(e instanceof Error ? e.message : "No se pudieron revisar los planos");
    }
  }
  async function agregar() {
    setEstado("Agregando…");
    try {
      for (const o of lista ?? []) await enviar("seguridad", { tipo: "obs_itse", datos: o });
      setLista(null);
      setEstado("");
      onListo();
    } catch (e) {
      setEstado(e instanceof Error ? e.message : "No se pudo agregar");
    }
  }
  return (
    <div className="px-4 py-2 border-b border-line text-sm flex flex-wrap items-center gap-2">
      <button type="button" className={BOTON} onClick={() => void detectar()}>Detectar en los planos</button>
      <span className="text-xs text-ink-soft">Tomacorrientes sin interruptor diferencial en los cuadros de cargas.</span>
      {estado && <span className="text-xs text-ink-soft">{estado}</span>}
      {lista && lista.length > 0 && (
        <div className="w-full mt-1 border border-line rounded-md bg-page/60 p-2 space-y-1">
          <ul className="list-disc pl-5 text-xs">{lista.map((o) => <li key={o.clave}>{o.titulo} <span className="text-ink-soft">· {o.ubicacion}</span></li>)}</ul>
          <button type="button" className={BOTON_P} onClick={() => void agregar()}>Agregar {lista.length} observación(es)</button>
        </div>
      )}
    </div>
  );
}

/** Inventario de señalización y equipos de seguridad del plano (DXF), por nivel, frente al inventario de equipos. */
function PlanoSeguridadVista({ plano, esAdmin, onCambio }: { plano: Registro<PlanoSeguridad> | null; esAdmin: boolean; onCambio: () => void }) {
  const [previa, setPrevia] = useState<(PlanoSeguridad & { simbolos: number; titulos: number }) | null>(null);
  const [mapa, setMapa] = useState<Record<string, string>>(plano?.datos.mapa ?? {});
  const [estado, setEstado] = useState("");
  const [inv, setInv] = useState<EquipoInv[] | null>(null);
  const [verResto, setVerResto] = useState(false);
  const p = previa ?? plano?.datos ?? null;
  useEffect(() => {
    setMapa(plano?.datos.mapa ?? {}); // eslint-disable-line react-hooks/set-state-in-effect
  }, [plano]);
  useEffect(() => {
    if (!p) return;
    let vivo = true;
    cargarInventario().then((e) => vivo && setInv(e)).catch(() => {});
    return () => {
      vivo = false;
    };
  }, [p]);
  const guardarMapa = useAutoGuardar(mapa, (m) => (plano && !previa ? enviar("seguridad", { tipo: "plano_seguridad", id: plano.id, datos: { ...plano.datos, mapa: m } }) : Promise.resolve()), esAdmin && !!plano && !previa);

  async function leer(f: File) {
    if (!/\.dxf$/i.test(f.name)) {
      setEstado("El archivo debe ser DXF (en AutoCAD: Guardar como › DXF). Un DWG se puede convertir en el navegador con el convertidor de LibreDWG.");
      return;
    }
    try {
      setEstado("Leyendo el plano… 0 %");
      const d = await leerDxf(f, (pct) => setEstado(`Leyendo el plano… ${pct} %`));
      setEstado("Contando los elementos…");
      await new Promise((ok) => setTimeout(ok, 0));
      const c = contarPlano(d);
      if (!c.bloques.length) {
        setEstado("El plano no tiene bloques que contar (¿se exportó con los bloques descompuestos?).");
        return;
      }
      setPrevia({ archivo: f.name, bloques: c.bloques, niveles: c.niveles, mapa, simbolos: c.simbolos, titulos: c.titulos });
      setEstado("");
    } catch (e) {
      setEstado(e instanceof Error ? `No se pudo leer el DXF: ${e.message}` : "No se pudo leer el DXF");
    }
  }
  async function guardar() {
    if (!previa) return;
    setEstado("Guardando…");
    try {
      const { simbolos: _s, titulos: _t, ...datos } = previa; // eslint-disable-line @typescript-eslint/no-unused-vars
      await enviar("seguridad", { tipo: "plano_seguridad", ...(plano ? { id: plano.id } : {}), datos: { ...datos, mapa } });
      setPrevia(null);
      setEstado("");
      onCambio();
    } catch (e) {
      setEstado(e instanceof Error ? e.message : "No se pudo guardar");
    }
  }

  const tipoDe = (b: PlanoSeguridad["bloques"][number]) => {
    const m = mapa[b.bloque];
    return m === "No es de seguridad" ? null : m || b.tipo;
  };
  const filas = useMemo(() => {
    if (!p) return [];
    const porTipo = new Map<string, { porNivel: Record<string, number>; bloques: string[] }>();
    for (const b of p.bloques) {
      const t = tipoDe(b);
      if (!t) continue;
      const f = porTipo.get(t) ?? { porNivel: {}, bloques: [] };
      for (const [n, k] of Object.entries(b.porNivel)) f.porNivel[n] = (f.porNivel[n] ?? 0) + k;
      f.bloques.push(b.bloque);
      porTipo.set(t, f);
    }
    return TIPOS_SEGURIDAD.filter((t) => porTipo.has(t.tipo)).map((t) => ({ ...t, ...porTipo.get(t.tipo)! }));
  }, [p, mapa]); // eslint-disable-line react-hooks/exhaustive-deps
  const niveles = p ? p.niveles.filter((n) => filas.some((f) => f.porNivel[n])) : [];
  const sinTipo = p ? p.bloques.filter((b) => !tipoDe(b) && mapa[b.bloque] !== "No es de seguridad").sort((a, b) => Object.values(b.porNivel).reduce((s, n) => s + n, 0) - Object.values(a.porNivel).reduce((s, n) => s + n, 0)) : [];
  // Inventario: extintores y luces de emergencia por nivel, para comparar con el plano.
  const invPorNivel = (re: RegExp) => {
    const m: Record<string, number> = {};
    for (const e of inv ?? []) if (re.test(`${e.sistema} ${e.tipo ?? ""} ${e.nombre}`.toUpperCase())) {
      const n = nivelInventario(e) || "Sin nivel";
      m[n] = (m[n] ?? 0) + 1;
    }
    return m;
  };
  const comparar = [
    { tipo: "Extintor (señal o equipo)", inv: invPorNivel(/EXTINT/) },
    { tipo: "Luz de emergencia", inv: invPorNivel(/LUZ.{0,4}EMERG|LUCES DE EMERG/) },
  ];
  function exportar() {
    if (!p) return;
    descargarExcelInventario(
      [{ titulo: "Grupo", ancho: 22 }, { titulo: "Elemento", ancho: 36 }, ...niveles.map((n) => ({ titulo: n, ancho: 10 })), { titulo: "Total", ancho: 9 }, { titulo: "Bloques del plano", ancho: 40 }],
      filas.map((f) => [f.grupo, f.tipo, ...niveles.map((n) => f.porNivel[n] ?? null), Object.values(f.porNivel).reduce((s, n) => s + n, 0), f.bloques.join(", ")]),
      { titulo: "Inventario de señalización y equipos de seguridad (plano ITSE)", detalle: `${p.archivo} · ${filas.reduce((s, f) => s + Object.values(f.porNivel).reduce((x, n) => x + n, 0), 0)} elementos` },
      "seguridad-plano", "Plano de seguridad"
    );
  }
  return (
    <Seccion
      titulo="Señalización y equipos del plano de seguridad"
      extra={
        <div className="flex flex-wrap gap-2 items-center">
          {p && <button type="button" className={BOTON} onClick={exportar} disabled={!filas.length}>Descargar Excel</button>}
          {esAdmin && (
            <label className={`${BOTON} cursor-pointer`}>
              {plano ? "Cargar otro DXF…" : "Cargar plano DXF…"}
              <input type="file" accept=".dxf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f); e.target.value = ""; }} />
            </label>
          )}
          {!previa && plano && esAdmin && <Guardado estado={guardarMapa} />}
        </div>
      }
    >
      {estado && <p className="px-4 py-2 text-sm text-ink-soft border-b border-line">{estado}</p>}
      {previa && (
        <div className="px-4 py-3 border-b border-line bg-teal-soft text-sm flex flex-wrap items-center gap-3">
          <span>
            <b>{previa.archivo}</b>: {previa.simbolos.toLocaleString("es-PE")} bloques revisados, {previa.titulos} títulos de nivel encontrados,{" "}
            {filas.reduce((s, f) => s + Object.values(f.porNivel).reduce((x, n) => x + n, 0), 0)} elementos de seguridad. Revisa la tabla y guarda.
          </span>
          <button type="button" className={BOTON_P} onClick={() => void guardar()}>Guardar</button>
          <button type="button" className={BOTON} onClick={() => setPrevia(null)}>Cancelar</button>
        </div>
      )}
      {!p ? (
        <div className="p-4 text-sm text-ink-soft space-y-1">
          <p>Carga el plano de arquitectura de seguridad (ITSE) en formato <b>DXF</b>: la app cuenta las señales, extintores, luces de emergencia, detectores y gabinetes por nivel.</p>
          <p>El plano se lee en tu navegador: no se sube el dibujo, solo se guardan los conteos.</p>
        </div>
      ) : (
        <>
          {filas.length === 0 ? (
            <p className="p-4 text-sm text-ink-soft">No se reconoció ningún elemento de seguridad por el nombre de sus bloques. Clasifícalos abajo.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-page border-b border-line">
                  <tr>
                    <th className={TH}>Elemento</th>
                    {niveles.map((n) => <th key={n} className={`${TH} text-right`}>{n}</th>)}
                    <th className={`${TH} text-right`}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f, i) => (
                    <tr key={f.tipo} className={`border-b border-line ${i > 0 && filas[i - 1].grupo !== f.grupo ? "border-t-2 border-t-line-strong" : ""}`}>
                      <td className="px-3 py-1.5"><span className="font-medium">{f.tipo}</span><span className="block text-[10px] text-ink-soft">{f.grupo} · {f.bloques.slice(0, 3).join(", ")}{f.bloques.length > 3 ? "…" : ""}</span></td>
                      {niveles.map((n) => <td key={n} className="px-3 py-1.5 text-right tabular-nums">{f.porNivel[n] ?? ""}</td>)}
                      <td className="px-3 py-1.5 text-right tabular-nums font-semibold">{Object.values(f.porNivel).reduce((s, n) => s + n, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {inv && filas.length > 0 && (
            <div className="px-4 py-3 border-t border-line text-xs space-y-1">
              <p className="font-medium text-sm">Plano frente al inventario de equipos</p>
              {comparar.map((c) => {
                const f = filas.find((x) => x.tipo === c.tipo);
                const tp = f ? Object.values(f.porNivel).reduce((s, n) => s + n, 0) : 0;
                const ti = Object.values(c.inv).reduce((s, n) => s + n, 0);
                const dif = niveles.filter((n) => (f?.porNivel[n] ?? 0) !== (c.inv[n] ?? 0) && (f?.porNivel[n] || c.inv[n]));
                return (
                  <p key={c.tipo}>
                    <b>{c.tipo}:</b> {tp} en el plano · {ti} en el inventario
                    {dif.length > 0 && <span className="text-aviso"> · no coinciden en {dif.slice(0, 6).map((n) => `${n} (${f?.porNivel[n] ?? 0}/${c.inv[n] ?? 0})`).join(", ")}{dif.length > 6 ? "…" : ""}</span>}
                  </p>
                );
              })}
              <p className="text-ink-soft">El plano cuenta señales y equipos dibujados; el inventario, los equipos registrados. Una diferencia es algo para verificar en campo.</p>
            </div>
          )}
          {sinTipo.length > 0 && (
            <div className="px-4 py-3 border-t border-line text-sm">
              <button type="button" className="text-xs underline text-ink-soft" onClick={() => setVerResto(!verResto)}>
                {verResto ? "Ocultar" : "Ver"} {sinTipo.length} bloque(s) sin clasificar (elige su tipo si es de seguridad)
              </button>
              {verResto && (
                <ul className="mt-2 grid gap-1 sm:grid-cols-2 text-xs">
                  {sinTipo.slice(0, 120).map((b) => (
                    <li key={b.bloque} className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 truncate" title={`Capa: ${b.capa}`}>{b.bloque} <span className="text-ink-soft">×{Object.values(b.porNivel).reduce((s, n) => s + n, 0)}</span></span>
                      <select className={`${INPUT_B} w-44`} disabled={!esAdmin} value={mapa[b.bloque] ?? ""} onChange={(e) => setMapa({ ...mapa, [b.bloque]: e.target.value })}>
                        <option value="">— sin clasificar —</option>
                        <option>No es de seguridad</option>
                        {TIPOS_SEGURIDAD.map((t) => <option key={t.tipo}>{t.tipo}</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="px-4 py-2 text-[11px] text-ink-soft border-t border-line">
            Fuente: {p.archivo}{p.cargado ? ` · cargado el ${formatoFecha(p.cargado)}` : ""}. Cada elemento se asigna al título de nivel más cercano en el plano («PLANTA SEGUNDO PISO»…).
          </p>
        </>
      )}
    </Seccion>
  );
}

// ───────── Preventivos: cumplimiento y orden de trabajo ─────────

/** Cumplimiento de las visitas por proveedor: a tiempo (hasta 15 días después de lo que tocaba) y atraso promedio. */
function CumplimientoProveedores({ activos }: { activos: Registro<Preventivo>[] }) {
  const filas = useMemo(() => {
    const m = new Map<string, { servicios: number; visitas: number; aTiempo: number; atraso: number; atrasadas: number }>();
    for (const { datos: p } of activos) {
      const k = p.proveedor?.trim() || "Sin proveedor";
      const c = cumplimientoPreventivo(p);
      const f = m.get(k) ?? { servicios: 0, visitas: 0, aTiempo: 0, atraso: 0, atrasadas: 0 };
      f.servicios++;
      f.visitas += c.visitas;
      f.aTiempo += c.aTiempo;
      if (c.atrasoProm !== null) {
        f.atraso += c.atrasoProm * (c.visitas - c.aTiempo);
        f.atrasadas += c.visitas - c.aTiempo;
      }
      m.set(k, f);
    }
    return [...m].map(([proveedor, f]) => ({ proveedor, ...f, pct: f.visitas ? f.aTiempo / f.visitas : null })).sort((a, b) => (a.pct ?? 2) - (b.pct ?? 2));
  }, [activos]);
  return (
    <Seccion titulo="Cumplimiento por proveedor">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-page border-b border-line">
            <tr><th className={TH}>Proveedor</th><th className={TH}>Servicios</th><th className={TH}>Visitas evaluadas</th><th className={TH}>A tiempo</th><th className={TH}>Atraso promedio</th></tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.proveedor} className="border-b border-line">
                <td className={TD}>{f.proveedor}</td>
                <td className={TD}>{f.servicios}</td>
                <td className={TD}>{f.visitas || "—"}</td>
                <td className={TD}>
                  {f.pct === null ? <span className="text-ink-soft">sin historial</span> : (
                    <span className={`font-medium ${f.pct >= 0.9 ? "text-teal" : f.pct >= 0.7 ? "text-aviso" : "text-danger"}`}>{Math.round(f.pct * 100)} %</span>
                  )}
                </td>
                <td className={TD}>{f.atrasadas ? `${Math.round(f.atraso / f.atrasadas)} días` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2 text-xs text-ink-soft">Una visita está «a tiempo» si se hizo hasta 15 días después de la fecha que tocaba según la visita anterior. Se calcula con el historial de «Registrar servicio realizado».</p>
    </Seccion>
  );
}

/** Orden de trabajo preventiva en una ventana para imprimir o guardar en PDF. */
function imprimirOrdenPreventiva(p: Preventivo) {
  const w = window.open("", "_blank");
  if (!w) return;
  const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const prox = proximoPreventivo(p);
  const ultimas = [...p.historial].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 3);
  const fila = (k: string, v: unknown) => `<tr><th>${k}</th><td>${esc(v) || "—"}</td></tr>`;
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Orden de trabajo preventiva · ${esc(p.servicio)}</title>
<style>body{font:12px Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 2px}h2{font-size:13px;margin:18px 0 6px;border-bottom:2px solid #c8102e}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;vertical-align:top}th{width:28%;background:#f3f3f3}
.f{height:60px}.firmas{display:flex;gap:24px;margin-top:40px}.firmas div{flex:1;border-top:1px solid #333;text-align:center;padding-top:4px}
button{margin-bottom:12px;padding:6px 12px}@media print{button{display:none}}</style></head><body>
<button onclick="print()">Imprimir / Guardar PDF</button>
<h1>Orden de trabajo — mantenimiento preventivo</h1><p>Emitida el ${esc(formatoFecha(hoyLima()))}</p>
<h2>Servicio</h2><table>${fila("Servicio", p.servicio)}${fila("Categoría", p.categoria)}${fila("Proveedor", p.proveedor)}${fila("N° de contrato / OC", p.contrato)}
${fila("Ubicación", p.ubicacion)}${fila("Frecuencia", `cada ${p.frecuencia_meses} mes(es)`)}${fila("Último servicio", formatoFecha(p.ultimo))}
${fila("Tocaba el", prox ? formatoFecha(prox) : "")}${fila("Fecha programada", p.programado ? formatoFecha(p.programado) : "")}${fila("Lo revisa la ITSE", p.itse ? "Sí: entregar certificado o informe" : "No")}
${p.notas ? fila("Notas", p.notas) : ""}</table>
${ultimas.length ? `<h2>Últimas visitas</h2><table>${ultimas.map((h) => fila(formatoFecha(h.fecha), h.nota ?? "")).join("")}</table>` : ""}
<h2>Ejecución (lo completa el proveedor)</h2><table>${fila("Fecha y hora de inicio", "")}${fila("Fecha y hora de término", "")}
<tr><th>Trabajos realizados</th><td class="f"></td></tr><tr><th>Observaciones y recomendaciones</th><td class="f"></td></tr><tr><th>Materiales o repuestos</th><td class="f"></td></tr></table>
<div class="firmas"><div>Técnico del proveedor</div><div>Supervisor UPC</div></div></body></html>`);
  w.document.close();
}


/** Indicadores del informe: tiempo de atención, costo por sistema y por pabellón, y equipos con más correctivos. */
function IndicadoresInforme({ ind }: { ind: NonNullable<InformeMes["indicadores"]> }) {
  const a = ind.atencion;
  const maxS = Math.max(1, ...ind.porSistema.map((x) => x.anio));
  return (
    <>
      <Seccion titulo="Tiempo de atención y costo por sistema">
        <div className="p-3 text-sm space-y-3">
          <p>
            Tiempo promedio de atención (registro → fin) de lo finalizado en el mes:{" "}
            <b className="tabular-nums">{a.promedio === null ? "—" : `${a.promedio} días`}</b>
            {a.mediana !== null && <span className="text-ink-soft"> · mediana {Math.round(a.mediana)} d · {a.n} ticket(s)</span>}
            {a.promedio !== null && a.anterior !== null && (
              <span className={a.promedio > a.anterior ? "text-danger" : "text-teal"}> · {a.promedio > a.anterior ? "▲" : "▼"} vs {a.anterior} d el mes anterior</span>
            )}
          </p>
          <div>
            <p className="text-xs font-medium text-ink-soft uppercase tracking-wider mb-1">Costo por sistema en el año (mes)</p>
            <ul className="space-y-1">
              {ind.porSistema.map((x) => (
                <li key={x.sistema} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2">
                  <span className="truncate" title={x.sistema}>{x.sistema}</span>
                  <span className="h-2 rounded bg-concrete-dim"><span className="block h-2 rounded bg-slate-ink" style={{ width: `${(x.anio / maxS) * 100}%` }} /></span>
                  <span className="tabular-nums text-xs">{soles(x.anio)}{x.mes ? ` (${soles(x.mes)})` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
          {ind.porPabellon.length > 0 && (
            <p className="text-xs">Por pabellón en el año: {ind.porPabellon.map((p) => `${p.pabellon} ${soles(p.anio)} (${p.n})`).join(" · ")}</p>
          )}
        </div>
      </Seccion>
      <Seccion titulo="Equipos con más correctivos (12 meses)">
        {ind.equipos.length === 0 ? (
          <p className="p-3 text-sm text-ink-soft">Ningún ticket está enlazado a equipos del inventario.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {ind.equipos.map((e) => (
              <li key={e.codigo} className="px-3 py-2">
                <div className="flex justify-between gap-2">
                  <a href={`/inventario?equipo=${encodeURIComponent(e.codigo)}`} className="font-medium hover:underline truncate">{e.nombre || e.codigo} <span className="font-mono-tag text-xs text-ink-soft">{e.codigo}</span></a>
                  <span className="tabular-nums shrink-0">{e.n} · {soles(e.monto)}</span>
                </div>
                <p className="text-xs text-ink-soft">{e.ubicacion}{e.vidaSuperada ? " · vida útil superada" : ""}</p>
                <p className={`text-xs font-medium ${/reemplazo/i.test(e.recomendacion) ? "text-danger" : /Revisar/.test(e.recomendacion) ? "text-aviso" : "text-ink-soft"}`}>{e.recomendacion}</p>
              </li>
            ))}
          </ul>
        )}
      </Seccion>
    </>
  );
}

// ───────── Preventivos por equipo (plan de mantenimiento) ─────────

type DatosPlan = { hoy: string; planes: Registro<PlanPreventivo>[]; ejecuciones: Registro<EjecucionPreventivo>[] };
type VistaPlan = "mes" | "calendario" | "planes" | "sinplan" | "historial" | "documentos";
// El lector de OC, cotizaciones e informes es el mismo de la lista de Correctivos (se descarga solo al usarlo).
const CargaOCPreventivo = dynamic(() => import("@/components/lista/CargaOC"), { ssr: false, loading: () => <span className="text-sm text-ink-soft">Cargando…</span> });
const PLAN_VACIO: PlanPreventivo = {
  nombre: "", sistema: "", tipos: [], codigos: [], excluidos: [], frecuencia_meses: 3, mes_inicio: 1, tareas: [], responsable: "", activo: true, notas: "",
};
const COLOR_VISITA: Record<EstadoVisita, string> = {
  hecha: "bg-teal-soft text-teal",
  pendiente: "bg-aviso-soft text-aviso",
  atrasada: "bg-danger-soft text-danger",
  no_realizada: "bg-danger text-white",
  futura: "bg-concrete-dim text-ink-soft",
};
const TEXTO_VISITA: Record<EstadoVisita, string> = {
  hecha: "Hecha", pendiente: "Toca este mes", atrasada: "Atrasada", no_realizada: "No realizada", futura: "Programada",
};
const lugarEquipo = (e: EquipoInv) => [e.pabellon, e.piso, e.ubicacion].filter(Boolean).join(" · ");

/**
 * Plan de mantenimiento preventivo por equipo del inventario: planes por sistema y tipo con su frecuencia y
 * checklist, lo que toca este mes (para registrar la visita o imprimir la orden), el calendario del año con el
 * cumplimiento, los equipos que aún no tienen plan y el historial de visitas.
 */
export function PlanPreventivoEquipos() {
  const me = useMe();
  const esAdmin = me?.rol === "admin";
  const { data, error, recargar } = useApi<DatosPlan>("/api/gestion/plan");
  const [inv, setInv] = useState<EquipoInv[] | null>(null);
  const [errInv, setErrInv] = useState("");
  const [vista, setVista] = useState<VistaPlan>("mes");
  const [anio, setAnio] = useState(() => Number(hoyLima().slice(0, 4)));
  const [editando, setEditando] = useState<{ id: number | null; p: PlanPreventivo } | null>(null);
  useEffect(() => {
    cargarInventario().then(setInv).catch((e) => setErrInv(e instanceof Error ? e.message : "No se pudo leer el inventario"));
  }, []);

  const hoy = data?.hoy ?? hoyLima();
  const planes = useMemo(() => (data?.planes ?? []).filter((r) => r.datos.activo !== false), [data]);
  // Equipos de cada plan y fechas de visita de cada equipo en cada plan.
  const equiposDe = useMemo(() => {
    const m = new Map<number, EquipoInv[]>();
    for (const r of data?.planes ?? []) m.set(r.id, (inv ?? []).filter((e) => equipoEnPlan(r.datos, e)));
    return m;
  }, [data, inv]);
  const fechas = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const x of data?.ejecuciones ?? []) for (const c of x.datos.codigos) {
      const k = `${x.datos.plan_id}|${c}`;
      m.set(k, [...(m.get(k) ?? []), x.datos.fecha]);
    }
    return m;
  }, [data]);
  const visitas = useCallback(
    (planId: number, p: PlanPreventivo, codigo: string, a: number) => visitasDelAnio(p, fechas.get(`${planId}|${codigo}`) ?? [], a, hoy),
    [fechas, hoy]
  );

  // Resumen del año elegido.
  const resumen = useMemo(() => {
    const anioHoy = Number(hoy.slice(0, 4));
    let programadas = 0, hechas = 0, pendientes = 0, atrasadas = 0;
    const conPlan = new Set<string>();
    for (const r of planes) {
      for (const e of equiposDe.get(r.id) ?? []) {
        conPlan.add(e.codigo);
        for (const v of visitas(r.id, r.datos, e.codigo, anio)) {
          if (v.estado === "futura") continue;
          programadas++;
          if (v.estado === "hecha") hechas++;
          else if (v.estado === "pendiente") pendientes++;
          else atrasadas++;
        }
      }
    }
    return { programadas, hechas, pendientes, atrasadas, conPlan: conPlan.size, pct: programadas ? Math.round((hechas / programadas) * 100) : null, esActual: anio === anioHoy };
  }, [planes, equiposDe, visitas, anio, hoy]);

  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <p className="text-sm text-ink-soft">Cargando el plan…</p>;

  const pestañas: [VistaPlan, string][] = [["mes", "Este mes"], ["calendario", "Calendario del año"], ["planes", `Planes (${planes.length})`], ["sinplan", "Equipos sin plan"], ["historial", "Visitas registradas"], ["documentos", "OC y documentos"]];
  return (
    <div className="space-y-5">
      {errInv && <Aviso tono="error">{errInv}</Aviso>}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Planes activos" valor={planes.length} detalle={`${resumen.conPlan} equipos con plan`} />
        <Kpi titulo={`Cumplimiento ${anio}`} valor={resumen.pct === null ? "—" : `${resumen.pct} %`}
          tono={resumen.pct === null ? "" : resumen.pct >= 90 ? "text-teal" : resumen.pct >= 70 ? "text-aviso" : "text-danger"}
          detalle={`${resumen.hechas} de ${resumen.programadas} visitas a la fecha`} />
        <Kpi titulo="Tocan este mes" valor={resumen.esActual ? resumen.pendientes : "—"} tono="text-aviso" onClick={() => setVista("mes")} activo={vista === "mes"} />
        <Kpi titulo="Atrasadas o no hechas" valor={resumen.atrasadas} tono={resumen.atrasadas ? "text-danger" : ""} onClick={() => setVista("mes")} />
        <Kpi titulo="Equipos del inventario" valor={inv ? inv.length : "…"} detalle={inv ? `${Math.max(0, inv.length - resumen.conPlan)} sin plan` : ""} onClick={() => setVista("sinplan")} activo={vista === "sinplan"} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex flex-wrap gap-1" aria-label="Vistas del plan">
          {pestañas.map(([k, t]) => (
            <button key={k} type="button" onClick={() => setVista(k)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium border ${vista === k ? "bg-ink text-white border-ink" : "bg-white border-line-strong hover:bg-concrete-dim"}`}>
              {t}
            </button>
          ))}
        </nav>
        {(vista === "calendario" || vista === "historial") && (
          <label className="ml-auto text-sm flex items-center gap-2">Año
            <select className={INPUT_B} value={anio} onChange={(e) => setAnio(Number(e.target.value))}>
              {[0, 1, 2].map((i) => Number(hoy.slice(0, 4)) - i).map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
        )}
        {esAdmin && vista === "planes" && !editando && (
          <button type="button" className={`${BOTON_P} ml-auto`} onClick={() => setEditando({ id: null, p: { ...PLAN_VACIO, mes_inicio: Number(hoy.slice(5, 7)) } })}>+ Nuevo plan</button>
        )}
      </div>

      {planes.length === 0 && vista !== "planes" && vista !== "sinplan" && (
        <Aviso>Todavía no hay planes. Ve a <b>Equipos sin plan</b> para crearlos desde el inventario con un clic (frecuencia y checklist sugeridos), o a <b>Planes</b> para armarlos a mano.</Aviso>
      )}

      {vista === "mes" && planes.length > 0 && (
        <PlanEsteMes planes={planes} equiposDe={equiposDe} visitas={visitas} hoy={hoy} esAdmin={esAdmin} onCambio={recargar} />
      )}
      {vista === "calendario" && planes.length > 0 && (
        <PlanCalendario planes={planes} equiposDe={equiposDe} visitas={visitas} anio={anio} />
      )}
      {vista === "planes" && (
        <PlanLista todos={data.planes} equiposDe={equiposDe} inv={inv ?? []} esAdmin={esAdmin} editando={editando} setEditando={setEditando} onCambio={recargar} />
      )}
      {vista === "sinplan" && (
        <PlanSinPlan inv={inv} planes={data.planes} hoy={hoy} esAdmin={esAdmin} onCambio={recargar}
          onArmar={(p) => { setEditando({ id: null, p }); setVista("planes"); }} />
      )}
      {vista === "documentos" && <PlanDocumentos esAdmin={esAdmin} />}
      {vista === "historial" && (
        <PlanHistorial ejecuciones={(data.ejecuciones ?? []).filter((x) => x.datos.fecha.startsWith(String(anio)))} planes={data.planes} esAdmin={esAdmin} onCambio={recargar} />
      )}
    </div>
  );
}

type FnVisitas = (planId: number, p: PlanPreventivo, codigo: string, a: number) => { mes: number; estado: EstadoVisita; fecha?: string }[];

/** Lo que toca este mes (y lo atrasado): por plan, con selección de equipos para registrar la visita o imprimir. */
function PlanEsteMes({ planes, equiposDe, visitas, hoy, esAdmin, onCambio }: {
  planes: Registro<PlanPreventivo>[]; equiposDe: Map<number, EquipoInv[]>; visitas: FnVisitas; hoy: string; esAdmin: boolean; onCambio: () => void;
}) {
  const anio = Number(hoy.slice(0, 4));
  const grupos = planes
    .map((r) => {
      const items = (equiposDe.get(r.id) ?? [])
        .map((e) => ({ e, v: visitas(r.id, r.datos, e.codigo, anio).filter((x) => x.estado === "pendiente" || x.estado === "atrasada" || x.estado === "no_realizada") }))
        .filter((x) => x.v.length > 0)
        .map((x) => ({ e: x.e, estado: x.v.some((y) => y.estado === "no_realizada") ? ("no_realizada" as const) : x.v.some((y) => y.estado === "atrasada") ? ("atrasada" as const) : ("pendiente" as const), meses: x.v.map((y) => MESES_CORTOS[y.mes - 1]) }));
      return { r, items };
    })
    .filter((g) => g.items.length > 0);
  if (grupos.length === 0) return <Aviso>Todo al día: este mes no hay visitas pendientes ni atrasadas.</Aviso>;
  return (
    <div className="space-y-4">
      {grupos.map((g) => <PlanGrupoMes key={g.r.id} r={g.r} items={g.items} hoy={hoy} esAdmin={esAdmin} onCambio={onCambio} />)}
    </div>
  );
}

function PlanGrupoMes({ r, items, hoy, esAdmin, onCambio }: {
  r: Registro<PlanPreventivo>; items: { e: EquipoInv; estado: EstadoVisita; meses: string[] }[]; hoy: string; esAdmin: boolean; onCambio: () => void;
}) {
  const p = r.datos;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [abierto, setAbierto] = useState(false);
  const [f, setF] = useState({ fecha: hoy, hechas: p.tareas.map((_, i) => i), resultado: "Conforme" as EjecucionPreventivo["resultado"], tecnico: p.responsable, nota: "", enlace: "" });
  const [msg, setMsg] = useState("");
  const [ver, setVer] = useState(20);
  const todos = sel.size === items.length;
  const elegidos = items.filter((x) => sel.has(x.e.codigo)).map((x) => x.e);
  async function registrar() {
    setMsg("Guardando…");
    try {
      await enviar("plan", { tipo: "plan_ejec", datos: { plan_id: r.id, codigos: elegidos.map((e) => e.codigo), fecha: f.fecha, hechas: f.hechas, total: p.tareas.length, resultado: f.resultado, tecnico: f.tecnico, nota: f.nota, enlace: f.enlace } });
      setMsg(""); setSel(new Set()); setAbierto(false); onCambio();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar");
    }
  }
  return (
    <Seccion
      titulo={<>{p.nombre} <span className="text-sm font-sans font-normal text-ink-soft">· {textoFrecuencia(p.frecuencia_meses)}{p.responsable ? ` · ${p.responsable}` : ""}</span></>}
      extra={
        <span className="flex flex-wrap gap-2">
          <button type="button" className={BOTON} onClick={() => imprimirOrdenPlan(p, elegidos.length ? elegidos : items.map((x) => x.e), hoy)}>
            Orden de trabajo{elegidos.length ? ` (${elegidos.length})` : ""}
          </button>
          {esAdmin && <button type="button" className={BOTON_P} disabled={!elegidos.length} onClick={() => setAbierto((x) => !x)}>Registrar visita{elegidos.length ? ` (${elegidos.length})` : ""}</button>}
        </span>
      }>
      {abierto && esAdmin && (
        <div className="border-b border-line bg-page px-4 py-3 text-sm space-y-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <label>Fecha<input type="date" className={INPUT} max={hoyLima()} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
            <label>Resultado
              <select className={INPUT} value={f.resultado} onChange={(e) => setF({ ...f, resultado: e.target.value as EjecucionPreventivo["resultado"] })}>
                {RESULTADOS_PREVENTIVO.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
            <label>Técnico o empresa<input className={INPUT} value={f.tecnico} onChange={(e) => setF({ ...f, tecnico: e.target.value })} /></label>
            <label>Enlace al informe<input className={INPUT} value={f.enlace} placeholder="https://…" onChange={(e) => setF({ ...f, enlace: e.target.value })} /></label>
            <label className="sm:col-span-4">Observaciones<input className={INPUT} value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Hallazgos, repuestos cambiados, recomendaciones…" /></label>
          </div>
          {p.tareas.length > 0 && (
            <fieldset>
              <legend className="font-medium mb-1">Checklist ({f.hechas.length} de {p.tareas.length})</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {p.tareas.map((t, i) => (
                  <label key={i} className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={f.hechas.includes(i)}
                      onChange={(e) => setF({ ...f, hechas: e.target.checked ? [...f.hechas, i].sort((a, b) => a - b) : f.hechas.filter((x) => x !== i) })} />
                    {t}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {f.resultado === "Requiere correctivo" && <p className="text-danger">Recuerda crear el ticket correctivo en <Link href="/correctivos" className="underline">Correctivos</Link> para el equipo con falla.</p>}
          <div className="flex items-center gap-2">
            <button type="button" className={BOTON_P} disabled={!f.fecha || !elegidos.length} onClick={registrar}>Guardar visita de {elegidos.length} equipo{elegidos.length === 1 ? "" : "s"}</button>
            <button type="button" className={BOTON} onClick={() => setAbierto(false)}>Cancelar</button>
            {msg && <span className="text-xs text-ink-soft">{msg}</span>}
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr>
            <th className={TH}><input type="checkbox" aria-label="Elegir todos" checked={todos} onChange={() => setSel(todos ? new Set() : new Set(items.map((x) => x.e.codigo)))} /></th>
            <th className={TH}>Código</th><th className={TH}>Equipo</th><th className={TH}>Ubicación</th><th className={TH}>Estado</th><th className={TH}>Mes</th>
          </tr></thead>
          <tbody>
            {items.slice(0, ver).map(({ e, estado, meses }) => (
              <tr key={e.codigo} className="border-t border-line">
                <td className={TD}><input type="checkbox" aria-label={`Elegir ${e.codigo}`} checked={sel.has(e.codigo)} onChange={() => { const s = new Set(sel); if (s.has(e.codigo)) s.delete(e.codigo); else s.add(e.codigo); setSel(s); }} /></td>
                <td className={`${TD} font-mono text-xs`}><Link href={`/inventario?equipo=${encodeURIComponent(e.codigo)}`} className="underline decoration-line-strong">{e.codigo}</Link></td>
                <td className={TD}>{e.nombre || e.tipo}</td>
                <td className={`${TD} text-ink-soft`}>{lugarEquipo(e)}</td>
                <td className={TD}><span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${COLOR_VISITA[estado]}`}>{TEXTO_VISITA[estado]}</span></td>
                <td className={`${TD} text-ink-soft`}>{meses.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length > ver && <button type="button" className={`${BOTON} m-3`} onClick={() => setVer((x) => x + 50)}>Ver más ({items.length - ver})</button>}
      </div>
    </Seccion>
  );
}

/** Calendario del año: por plan y mes, visitas hechas / programadas, con color de cumplimiento. */
function PlanCalendario({ planes, equiposDe, visitas, anio }: { planes: Registro<PlanPreventivo>[]; equiposDe: Map<number, EquipoInv[]>; visitas: FnVisitas; anio: number }) {
  const filas = planes.map((r) => {
    const porMes = Array.from({ length: 12 }, () => ({ prog: 0, hechas: 0, malas: 0, futuras: 0 }));
    for (const e of equiposDe.get(r.id) ?? []) {
      for (const v of visitas(r.id, r.datos, e.codigo, anio)) {
        const c = porMes[v.mes - 1];
        c.prog++;
        if (v.estado === "hecha") c.hechas++;
        else if (v.estado === "futura") c.futuras++;
        else if (v.estado === "atrasada" || v.estado === "no_realizada") c.malas++;
      }
    }
    return { r, porMes, n: (equiposDe.get(r.id) ?? []).length };
  });
  const tono = (c: { prog: number; hechas: number; malas: number; futuras: number }) =>
    !c.prog ? "" : c.futuras === c.prog ? "bg-concrete-dim text-ink-soft" : c.hechas === c.prog ? "bg-teal-soft text-teal" : c.malas ? "bg-danger-soft text-danger" : "bg-aviso-soft text-aviso";
  return (
    <Seccion titulo={`Calendario ${anio}`} extra={<span className="text-xs text-ink-soft">Visitas hechas / programadas en cada mes</span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className={TH}>Plan</th><th className={TH}>Equipos</th>{MESES_CORTOS.map((m) => <th key={m} className={`${TH} text-center`}>{m}</th>)}</tr></thead>
          <tbody>
            {filas.map(({ r, porMes, n }) => (
              <tr key={r.id} className="border-t border-line">
                <td className={TD}><b>{r.datos.nombre}</b><span className="block text-xs text-ink-soft">{textoFrecuencia(r.datos.frecuencia_meses)}</span></td>
                <td className={`${TD} tabular-nums`}>{n}</td>
                {porMes.map((c, i) => (
                  <td key={i} className="px-1 py-1 text-center">
                    {c.prog > 0 && <span className={`block rounded px-1 py-1 text-[11px] font-medium tabular-nums ${tono(c)}`} title={`${c.hechas} hechas de ${c.prog}`}>{c.hechas}/{c.prog}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-3 text-xs text-ink-soft flex flex-wrap gap-3">
        <span><span className="inline-block w-3 h-3 rounded bg-teal-soft align-middle" /> completo</span>
        <span><span className="inline-block w-3 h-3 rounded bg-aviso-soft align-middle" /> en curso</span>
        <span><span className="inline-block w-3 h-3 rounded bg-danger-soft align-middle" /> con atrasos</span>
        <span><span className="inline-block w-3 h-3 rounded bg-concrete-dim align-middle" /> por venir</span>
      </p>
    </Seccion>
  );
}

/** Lista de planes con su formulario (crear, editar, pausar, borrar). */
function PlanLista({ todos, equiposDe, inv, esAdmin, editando, setEditando, onCambio }: {
  todos: Registro<PlanPreventivo>[]; equiposDe: Map<number, EquipoInv[]>; inv: EquipoInv[]; esAdmin: boolean;
  editando: { id: number | null; p: PlanPreventivo } | null; setEditando: (x: { id: number | null; p: PlanPreventivo } | null) => void; onCambio: () => void;
}) {
  return (
    <div className="space-y-3">
      {editando && <PlanFormulario inicial={editando.p} id={editando.id} inv={inv} onListo={() => { setEditando(null); onCambio(); }} onCancelar={() => setEditando(null)} />}
      {todos.length === 0 && !editando && <Aviso>No hay planes todavía.</Aviso>}
      {todos.map((r) => {
        const p = r.datos;
        const n = (equiposDe.get(r.id) ?? []).length;
        return (
          <div key={r.id} className={`${TARJETA} px-4 py-3 text-sm ${p.activo === false ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p><b className="text-base">{p.nombre}</b> {p.activo === false && <span className="text-xs text-ink-soft">(pausado)</span>}</p>
              {esAdmin && (
                <span className="flex gap-2">
                  <button type="button" className={BOTON} onClick={() => setEditando({ id: r.id, p: { ...PLAN_VACIO, ...p } })}>Editar</button>
                  <BotonBorrar texto="Borrar plan" onBorrar={() => borrar("plan", r.id).then(onCambio).catch(() => {})} />
                </span>
              )}
            </div>
            <p className="text-ink-soft mt-1">
              {textoFrecuencia(p.frecuencia_meses)} desde {MESES_CORTOS[p.mes_inicio - 1]} ({mesesProgramados(p).map((m) => MESES_CORTOS[m - 1]).join(", ")})
              {" · "}{n} equipo{n === 1 ? "" : "s"}{p.sistema ? ` · ${p.sistema}${p.tipos.length ? `: ${p.tipos.join(", ")}` : ""}` : ""}
              {p.responsable ? ` · ${p.responsable}` : ""}
            </p>
            {p.tareas.length > 0 && <p className="text-xs text-ink-soft mt-1">Checklist: {p.tareas.join(" · ")}</p>}
          </div>
        );
      })}
    </div>
  );
}

function PlanFormulario({ inicial, id, inv, onListo, onCancelar }: { inicial: PlanPreventivo; id: number | null; inv: EquipoInv[]; onListo: () => void; onCancelar: () => void }) {
  const [p, setP] = useState(inicial);
  const [tareas, setTareas] = useState(inicial.tareas.join("\n"));
  const [codigos, setCodigos] = useState(inicial.codigos.join(", "));
  const [excluidos, setExcluidos] = useState(inicial.excluidos.join(", "));
  const [msg, setMsg] = useState("");
  const sistemas = useMemo(() => [...new Set(inv.map((e) => e.sistema).filter(Boolean))].sort(), [inv]);
  const tiposDelSistema = useMemo(() => [...new Set(inv.filter((e) => e.sistema === p.sistema).map((e) => e.tipo ?? "").filter(Boolean))].sort(), [inv, p.sistema]);
  const lista = (t: string) => t.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean);
  const vista = { ...p, codigos: lista(codigos), excluidos: lista(excluidos) };
  const n = inv.filter((e) => equipoEnPlan(vista, e)).length;
  async function guardar() {
    setMsg("Guardando…");
    try {
      await enviar("plan", { tipo: "plan_prev", id: id ?? undefined, datos: { ...vista, tareas: tareas.split("\n").map((x) => x.trim()).filter(Boolean) } });
      onListo();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar");
    }
  }
  function aplicarPlantilla() {
    const t = plantillaPlan(p.sistema, p.tipos.join(" "));
    if (!t) { setMsg("No hay una plantilla para ese sistema: escribe las tareas a mano."); return; }
    setP({ ...p, frecuencia_meses: t.frecuencia_meses });
    setTareas(t.tareas.join("\n"));
    setMsg("");
  }
  return (
    <div className={`${TARJETA} p-4 text-sm space-y-3 ring-1 ring-ink`}>
      <p className="font-display font-bold text-lg">{id ? "Editar plan" : "Nuevo plan"}</p>
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="sm:col-span-2">Nombre<input className={INPUT} value={p.nombre} onChange={(e) => setP({ ...p, nombre: e.target.value })} placeholder="Ej. Preventivo de splits" /></label>
        <label>Frecuencia
          <select className={INPUT} value={p.frecuencia_meses} onChange={(e) => setP({ ...p, frecuencia_meses: Number(e.target.value) })}>
            {FRECUENCIAS_PLAN.map((f) => <option key={f.meses} value={f.meses}>{f.texto}</option>)}
          </select>
        </label>
        <label>Primera visita del año
          <select className={INPUT} value={p.mes_inicio} onChange={(e) => setP({ ...p, mes_inicio: Number(e.target.value) })}>
            {MESES_CORTOS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </label>
        <label className="sm:col-span-2">Sistema del inventario
          <select className={INPUT} value={p.sistema} onChange={(e) => setP({ ...p, sistema: e.target.value, tipos: [] })}>
            <option value="">— Solo los equipos agregados a mano —</option>
            {sistemas.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="sm:col-span-2">Responsable<input className={INPUT} value={p.responsable} onChange={(e) => setP({ ...p, responsable: e.target.value })} placeholder="Proveedor o personal propio" /></label>
      </div>
      {p.sistema && tiposDelSistema.length > 0 && (
        <fieldset>
          <legend className="mb-1">Tipos incluidos <span className="text-ink-soft">(ninguno marcado = todos los del sistema)</span></legend>
          <div className="flex flex-wrap gap-1">
            {tiposDelSistema.map((t) => {
              const on = p.tipos.includes(t);
              return (
                <button key={t} type="button" onClick={() => setP({ ...p, tipos: on ? p.tipos.filter((x) => x !== t) : [...p.tipos, t] })}
                  className={`rounded-full px-2.5 py-1 text-xs border ${on ? "bg-ink text-white border-ink" : "bg-white border-line-strong"}`}>{t}</button>
              );
            })}
          </div>
        </fieldset>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label>Agregar equipos por código<input className={INPUT} value={codigos} onChange={(e) => setCodigos(e.target.value)} placeholder="00008868, TE-126…" /></label>
        <label>Quitar equipos por código<input className={INPUT} value={excluidos} onChange={(e) => setExcluidos(e.target.value)} placeholder="Equipos que no entran" /></label>
      </div>
      <label className="block">Checklist (una tarea por línea)
        <textarea className={`${INPUT} min-h-28`} value={tareas} onChange={(e) => setTareas(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BOTON_P} onClick={guardar} disabled={!p.nombre.trim()}>Guardar plan</button>
        <button type="button" className={BOTON} onClick={aplicarPlantilla}>Usar checklist sugerido</button>
        <label className="flex items-center gap-1"><input type="checkbox" checked={p.activo} onChange={(e) => setP({ ...p, activo: e.target.checked })} /> Activo</label>
        <button type="button" className={BOTON} onClick={onCancelar}>Cancelar</button>
        <span className="text-xs text-ink-soft">{n} equipo{n === 1 ? "" : "s"} del inventario entran en este plan.</span>
        {msg && <span className="text-xs text-danger">{msg}</span>}
      </div>
    </div>
  );
}

/** Equipos del inventario que no están en ningún plan activo, por sistema y tipo, con creación en un clic. */
function PlanSinPlan({ inv, planes, hoy, esAdmin, onCambio, onArmar }: {
  inv: EquipoInv[] | null; planes: Registro<PlanPreventivo>[]; hoy: string; esAdmin: boolean; onCambio: () => void; onArmar: (p: PlanPreventivo) => void;
}) {
  const [msg, setMsg] = useState("");
  const grupos = useMemo(() => {
    const activos = planes.filter((r) => r.datos.activo !== false);
    const m = new Map<string, { sistema: string; tipo: string; equipos: EquipoInv[] }>();
    for (const e of inv ?? []) {
      if (activos.some((r) => equipoEnPlan(r.datos, e))) continue;
      const k = `${e.sistema}|${e.tipo ?? ""}`;
      if (!m.has(k)) m.set(k, { sistema: e.sistema, tipo: e.tipo ?? "", equipos: [] });
      m.get(k)!.equipos.push(e);
    }
    return [...m.values()].sort((a, b) => b.equipos.length - a.equipos.length);
  }, [inv, planes]);
  if (!inv) return <p className="text-sm text-ink-soft">Leyendo el inventario…</p>;
  const sugerible = grupos.filter((g) => g.sistema && plantillaPlan(g.sistema, g.tipo));
  const nuevo = (g: { sistema: string; tipo: string }): PlanPreventivo => {
    const t = plantillaPlan(g.sistema, g.tipo);
    return { ...PLAN_VACIO, nombre: `Preventivo ${g.tipo ? g.tipo.toLowerCase() : g.sistema.toLowerCase()}`, sistema: g.sistema, tipos: g.tipo ? [g.tipo] : [], frecuencia_meses: t?.frecuencia_meses ?? 6, mes_inicio: Number(hoy.slice(5, 7)), tareas: t?.tareas ?? [] };
  };
  async function crearTodos() {
    setMsg(`Creando ${sugerible.length} planes…`);
    try {
      for (const g of sugerible) await enviar("plan", { tipo: "plan_prev", datos: nuevo(g) });
      setMsg("");
      onCambio();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo crear");
    }
  }
  if (grupos.length === 0) return <Aviso>Todos los equipos del inventario tienen un plan preventivo activo.</Aviso>;
  return (
    <Seccion titulo={`Equipos sin plan (${grupos.reduce((a, g) => a + g.equipos.length, 0)})`}
      extra={esAdmin && sugerible.length > 0 && (
        <span className="flex items-center gap-2">{msg && <span className="text-xs text-ink-soft">{msg}</span>}
          <button type="button" className={BOTON_P} onClick={crearTodos}>Crear los {sugerible.length} planes sugeridos</button>
        </span>
      )}>
      <p className="px-4 pt-3 text-xs text-ink-soft">Frecuencias y checklists sugeridos son de referencia: ajústalos al manual del fabricante y a tu contrato. Empiezan en el mes actual.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className={TH}>Sistema</th><th className={TH}>Tipo</th><th className={TH}>Equipos</th><th className={TH}>Sugerido</th><th className={TH}></th></tr></thead>
          <tbody>
            {grupos.map((g) => {
              const t = g.sistema ? plantillaPlan(g.sistema, g.tipo) : null;
              return (
                <tr key={`${g.sistema}|${g.tipo}`} className="border-t border-line">
                  <td className={TD}>{g.sistema || <span className="text-ink-soft">Sin sistema</span>}</td>
                  <td className={TD}>{g.tipo || "—"}</td>
                  <td className={`${TD} tabular-nums`}>{g.equipos.length}</td>
                  <td className={`${TD} text-ink-soft`}>{t ? `${textoFrecuencia(t.frecuencia_meses)} · ${t.tareas.length} tareas` : "—"}</td>
                  <td className={`${TD} text-right`}>{esAdmin && g.sistema && <button type="button" className={BOTON} onClick={() => onArmar(nuevo(g))}>Crear plan</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Seccion>
  );
}

function PlanHistorial({ ejecuciones, planes, esAdmin, onCambio }: { ejecuciones: Registro<EjecucionPreventivo>[]; planes: Registro<PlanPreventivo>[]; esAdmin: boolean; onCambio: () => void }) {
  const nombre = new Map(planes.map((r) => [r.id, r.datos.nombre]));
  const lista = [...ejecuciones].sort((a, b) => b.datos.fecha.localeCompare(a.datos.fecha) || b.id - a.id);
  if (lista.length === 0) return <Aviso>No hay visitas registradas en este año.</Aviso>;
  return (
    <Seccion titulo={`Visitas registradas (${lista.length})`}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className={TH}>Fecha</th><th className={TH}>Plan</th><th className={TH}>Equipos</th><th className={TH}>Checklist</th><th className={TH}>Resultado</th><th className={TH}>Técnico · notas</th><th className={TH}></th></tr></thead>
          <tbody>
            {lista.map((x) => {
              const d = x.datos;
              return (
                <tr key={x.id} className="border-t border-line">
                  <td className={`${TD} whitespace-nowrap`}>{formatoFecha(d.fecha)}</td>
                  <td className={TD}>{nombre.get(d.plan_id) ?? "Plan borrado"}</td>
                  <td className={`${TD} font-mono text-xs`} title={d.codigos.join(", ")}>{d.codigos.slice(0, 4).join(", ")}{d.codigos.length > 4 ? ` +${d.codigos.length - 4}` : ""}</td>
                  <td className={`${TD} tabular-nums`}>{d.total ? `${d.hechas.length}/${d.total}` : "—"}</td>
                  <td className={TD}><span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${d.resultado === "Conforme" ? "bg-teal-soft text-teal" : d.resultado === "Con observación" ? "bg-aviso-soft text-aviso" : "bg-danger-soft text-danger"}`}>{d.resultado}</span></td>
                  <td className={`${TD} text-ink-soft`}>{[d.tecnico, d.nota].filter(Boolean).join(" · ")} {d.enlace && <a href={d.enlace} target="_blank" rel="noreferrer" className="underline">informe</a>}</td>
                  <td className={`${TD} text-right`}>{esAdmin && <BotonBorrar onBorrar={() => borrar("plan", x.id).then(onCambio).catch(() => {})} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Seccion>
  );
}

/** Orden de trabajo preventiva para imprimir: un checklist por equipo, con firmas. */
function imprimirOrdenPlan(p: PlanPreventivo, equipos: EquipoInv[], hoy: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const tareas = p.tareas.length ? p.tareas : ["Inspección general", "Limpieza", "Prueba de funcionamiento"];
  const bloques = equipos.map((e) => `<section><h3>${esc(e.codigo)} · ${esc(e.nombre || e.tipo)}</h3><p class="u">${esc(lugarEquipo(e))}</p>
<table><thead><tr><th>Tarea</th><th class="c">Hecho</th><th class="c">N/A</th><th>Observación</th></tr></thead><tbody>
${tareas.map((t) => `<tr><td>${esc(t)}</td><td class="c">☐</td><td class="c">☐</td><td></td></tr>`).join("")}
<tr><td><b>Resultado</b></td><td colspan="3">☐ Conforme &nbsp; ☐ Con observación &nbsp; ☐ Requiere correctivo</td></tr></tbody></table></section>`).join("");
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Orden preventiva · ${esc(p.nombre)}</title>
<style>body{font:12px Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0}h3{font-size:13px;margin:16px 0 2px}.u{margin:0 0 4px;color:#555}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:5px 7px;text-align:left}th{background:#f3f3f3}.c{text-align:center;width:50px}
section{break-inside:avoid}.cab{border-bottom:3px solid #c8102e;padding-bottom:6px;margin-bottom:8px}.firmas{display:flex;gap:24px;margin-top:40px}.firmas div{flex:1;border-top:1px solid #333;text-align:center;padding-top:4px}
button{margin-bottom:12px;padding:6px 12px}@media print{button{display:none}}</style></head><body>
<button onclick="print()">Imprimir / Guardar PDF</button>
<div class="cab"><h1>Orden de trabajo preventiva · ${esc(p.nombre)}</h1>
<p>${esc(textoFrecuencia(p.frecuencia_meses))} · ${equipos.length} equipo(s) · Responsable: ${esc(p.responsable) || "—"} · Emitida: ${esc(formatoFecha(hoy))} · Fecha de ejecución: ____/____/______</p></div>
${bloques}
<div class="firmas"><div>Técnico / empresa</div><div>Supervisor de mantenimiento</div></div></body></html>`);
  w.document.close();
}


type TicketPreventivo = {
  id: number; refer: number | null; descripcion: string | null; proveedor: string | null; monto: number | null; estado: string | null;
  n_oc: string | null; lugar: string | null; documentos?: Record<string, { numero?: string; estado?: string; url?: string }> | null;
};
/**
 * OC, cotizaciones e informes de los servicios preventivos: se leen igual que en la lista de Correctivos
 * (crean o actualizan tickets, vinculan la OC a su cotización, guardan el informe), con tipo «Preventivo».
 */
function PlanDocumentos({ esAdmin }: { esAdmin: boolean }) {
  const [filas, setFilas] = useState<TicketPreventivo[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true;
    fetch("/api/correctivos?tipo_trab=Preventivo&pageSize=100&facetas=0")
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!vivo) return;
        if (!r.ok) throw new Error(d?.error || "No se pudieron leer los tickets");
        setFilas(d.data ?? []);
        setTotal(d.pagination?.total ?? (d.data ?? []).length);
      })
      .catch((e) => vivo && setError(e instanceof Error ? e.message : "No se pudieron leer los tickets"));
    return () => {
      vivo = false;
    };
  }, [n]);
  const doc = (t: TicketPreventivo, k: string) => {
    const d = t.documentos?.[k];
    if (!d) return <span className="text-ink-soft">—</span>;
    if (d.url) return <span className="text-teal" title={d.numero || ""}>✓</span>;
    return <span className="text-ink-soft text-xs">{d.estado || "—"}</span>;
  };
  return (
    <Seccion
      titulo={`OC y documentos de preventivos${filas ? ` (${total})` : ""}`}
      extra={
        <span className="flex flex-wrap items-center gap-2">
          <Link href="/correctivos?ambito=pre" className={BOTON}>Ver lista de preventivos</Link>
          {esAdmin && <CargaOCPreventivo tipoTrab="Preventivo" titulo="+ Leer OC / Cotización / Informe" onTerminado={() => setN((x) => x + 1)} />}
        </span>
      }>
      <p className="px-4 pt-3 text-xs text-ink-soft">
        Elige uno o varios PDF. Las OC y cotizaciones nuevas crean un ticket con tipo de trabajo «Preventivo»; si la OC ya tiene su
        cotización o su ticket, se vincula; los informes técnicos se guardan en el ticket de su OC. Los preventivos van aparte de los correctivos.
      </p>
      {error ? <div className="p-4"><Aviso tono="error">{error}</Aviso></div> : !filas ? <p className="p-4 text-sm text-ink-soft">Cargando…</p> : filas.length === 0 ? (
        <p className="p-4 text-sm text-ink-soft">Aún no hay tickets de tipo «Preventivo». Carga la OC o la cotización del servicio con el botón de arriba.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>
              <th className={TH}>N° Ref.</th><th className={TH}>Descripción</th><th className={TH}>Proveedor</th><th className={TH}>OC</th>
              <th className={TH}>Monto</th><th className={TH}>Estado</th><th className={`${TH} text-center`}>Cotiz.</th><th className={`${TH} text-center`}>OC</th><th className={`${TH} text-center`}>Informe</th>
            </tr></thead>
            <tbody>
              {filas.map((t) => (
                <tr key={t.id} className="border-t border-line">
                  <td className={`${TD} font-mono text-xs`}><Link prefetch={false} href={`/correctivos/${t.id}`} className="underline">#{t.refer ?? t.id}</Link></td>
                  <td className={TD}>{(t.descripcion ?? "").slice(0, 120)}{t.lugar ? <span className="block text-xs text-ink-soft">{t.lugar}</span> : null}</td>
                  <td className={TD}>{t.proveedor || "—"}</td>
                  <td className={`${TD} font-mono text-xs whitespace-nowrap`}>{t.n_oc || "—"}</td>
                  <td className={`${TD} tabular-nums whitespace-nowrap`}>{t.monto != null ? formatoSoles(Number(t.monto)) : "—"}</td>
                  <td className={`${TD} whitespace-nowrap`}>{t.estado || "—"}</td>
                  <td className={`${TD} text-center`}>{doc(t, "cotizacion")}</td>
                  <td className={`${TD} text-center`}>{doc(t, "oc")}</td>
                  <td className={`${TD} text-center`}>{doc(t, "informe")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {total > filas.length && <p className="px-4 py-3 text-xs text-ink-soft">Se muestran los {filas.length} más recientes de {total}: el resto en <Link href="/correctivos?tipo_trab=Preventivo" className="underline">Correctivos</Link>.</p>}
        </div>
      )}
    </Seccion>
  );
}

// ───────── Contratos ─────────

type DatosContratos = { hoy: string; contratos: Registro<Contrato>[]; archivos: ArchivoPlano[]; seguimiento?: SeguimientoContratos };
/** Los PDF de los contratos se abren por la página de Contratos (no hace falta acceso a Planos). */
const URL_ARCHIVO_CONTRATO = (id: number, descargar = false) => `/api/gestion/contratos?archivo=${id}${descargar ? "&descargar=1" : ""}`;
const ESTADO_CONTRATO: Record<ReturnType<typeof estadoContrato>["estado"], { t: string; cls: string }> = {
  vigente: { t: "Vigente", cls: "bg-teal text-white" },
  por_vencer: { t: "Por vencer", cls: "bg-aviso text-white" },
  vencido: { t: "Vencido", cls: "bg-danger text-white" },
  por_iniciar: { t: "Por iniciar", cls: "bg-concrete-dim text-ink" },
  sin_fecha: { t: "Sin fecha de fin", cls: "bg-concrete-dim text-ink-soft" },
};
const CONTRATO_VACIO: Contrato = {
  numero: "", proveedor: "", ruc: "", servicio: "", categoria: "Otro", descripcion: "", instituciones: "UPC", firma: null, inicio: null, fin: null,
  plazo_meses: null, monto: null, monto_upc: null, equipos_upc: null, pago: "", sedes: "", garantias: "", condiciones: "", representante: "",
  contacto_proveedor: "", contacto_upc: "", notas: "", penalidades: [], valor_agregado: [], tarifas_preventivo: [], tarifas_correctivo: [],
};
const SEG_VACIO: SeguimientoContratos = { obligaciones: [], incidencias: [], periodos: [], consumos: [] };
const lineas = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);

function textoEstadoContrato(c: Contrato, hoy: string): string {
  const { estado, dias } = estadoContrato(c, hoy);
  if (dias === null) return ESTADO_CONTRATO[estado].t;
  if (estado === "por_iniciar") return `Inicia en ${dias} día${dias === 1 ? "" : "s"}`;
  if (estado === "vencido") return `Vencido hace ${-dias} día${dias === -1 ? "" : "s"}`;
  return estado === "por_vencer" ? `Vence en ${dias} día${dias === 1 ? "" : "s"}` : `Vigente · quedan ${dias} días`;
}

/** Formulario de un contrato (nuevo o edición). Las tablas de tarifas y penalidades se conservan tal como están. */
function FormContrato({ inicial, id, alGuardar, alCancelar }: { inicial: Contrato; id: number | null; alGuardar: () => void; alCancelar: () => void }) {
  const [v, setV] = useState<Contrato>(inicial);
  const [msg, setMsg] = useState("");
  const [guardando, setGuardando] = useState(false);
  const campo = (k: keyof Contrato, t: string, tipo: "text" | "date" | "number" = "text") => (
    <label className="block text-xs"><span className="text-ink-soft">{t}</span>
      <input type={tipo} className={INPUT} value={v[k] === null || v[k] === undefined ? "" : String(v[k])}
        onChange={(e) => setV({ ...v, [k]: tipo === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : tipo === "date" ? (e.target.value || null) : e.target.value })} />
    </label>
  );
  const area = (k: "descripcion" | "sedes" | "garantias" | "condiciones" | "pago" | "notas", t: string, filas = 3) => (
    <label className="block text-xs sm:col-span-2 lg:col-span-4"><span className="text-ink-soft">{t}</span>
      <textarea className={INPUT} rows={filas} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </label>
  );
  async function guardar() {
    setMsg("");
    setGuardando(true);
    try {
      await enviar("contratos", { tipo: "contrato", id, datos: v });
      alGuardar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }
  return (
    <div className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {campo("numero", "N° o ID del contrato")}{campo("proveedor", "Proveedor *")}{campo("ruc", "RUC")}
      <label className="block text-xs"><span className="text-ink-soft">Categoría</span>
        <select className={INPUT} value={v.categoria} onChange={(e) => setV({ ...v, categoria: e.target.value })}>
          {[...new Set([...CATEGORIAS_CONTRATO, v.categoria])].map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <div className="sm:col-span-2">{campo("servicio", "Servicio *")}</div>{campo("instituciones", "Instituciones")}{campo("representante", "Representante del proveedor")}
      {campo("firma", "Fecha de firma", "date")}{campo("inicio", "Inicio", "date")}{campo("fin", "Fin", "date")}{campo("plazo_meses", "Plazo (meses)", "number")}
      {campo("monto", "Monto referencial S/ (con IGV)", "number")}{campo("monto_upc", "Monto UPC S/", "number")}{campo("equipos_upc", "Equipos UPC", "number")}<div />
      <div className="sm:col-span-2">{campo("contacto_proveedor", "Contacto del proveedor")}</div><div className="sm:col-span-2">{campo("contacto_upc", "Contacto de la UPC")}</div>
      {area("descripcion", "Descripción del servicio")}
      {area("pago", "Facturación y pago", 2)}
      {area("sedes", "Sedes (una por línea)", 4)}
      {area("garantias", "Garantías, pólizas y documentos (uno por línea)", 4)}
      {area("condiciones", "Condiciones clave (una por línea)", 5)}
      {area("notas", "Notas", 2)}
      <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-2">
        <button type="button" className={BOTON_P} disabled={guardando} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar"}</button>
        <button type="button" className={BOTON} onClick={alCancelar}>Cancelar</button>
        {msg && <span className="text-sm text-danger">{msg}</span>}
      </div>
    </div>
  );
}

type PestanaContrato = "resumen" | "seguimiento" | "preventivo" | "correctivo" | "penalidades" | "documentos";

function ContratoVista({ r, archivos, seg, hoy, esAdmin, onCambio }: {
  r: Registro<Contrato>; archivos: ArchivoPlano[]; seg: SeguimientoContratos; hoy: string; esAdmin: boolean; onCambio: () => void;
}) {
  const c = r.datos;
  const [editando, setEditando] = useState(false);
  const [pestana, setPestana] = useState<PestanaContrato>("resumen");
  const [q, setQ] = useState("");
  const [sistema, setSistema] = useState("");
  const [msg, setMsg] = useState("");
  const [avance, setAvance] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const confirmar = useConfirmarEnLinea();
  const { estado } = estadoContrato(c, hoy);
  const qn = claveTexto(q);
  const sistemas = [...new Set(c.tarifas_correctivo.map((t) => t.sistema))];
  const prev = c.tarifas_preventivo.filter((t) => !qn || claveTexto(t.equipo).includes(qn));
  const corr = c.tarifas_correctivo.filter((t) => (!sistema || t.sistema === sistema) && (!qn || claveTexto(`${t.actividad} ${t.detalle} ${t.marca} ${t.sistema} ${t.articulo ?? ""}`).includes(qn)));
  const sinIgv = (n: number | null) => (n === null ? null : Math.round((n / (1 + IGV)) * 100) / 100);
  const ps = c.peoplesoft ?? null;
  const totalPrev = (t: TarifaPreventivo) => (t.cantidad ?? 0) * (t.precio ?? 0) * (t.visitas ?? 1);
  const titulo = `${c.numero ? `Contrato ${c.numero} · ` : ""}${c.proveedor}`;

  async function subir(fs: FileList | null) {
    if (!fs?.length) return;
    setMsg("");
    for (const f of Array.from(fs)) {
      if (!claseArchivoPlano(f.name)) { setMsg(`«${f.name}»: sube PDF o imágenes`); continue; }
      if (f.size > MAX_PLANO) { setMsg(`«${f.name}» pesa más de ${MAX_PLANO / 1024 / 1024} MB`); continue; }
      try {
        await subirArchivoPlano(r.id, f, f.name, (p) => setAvance(`${f.name} · ${Math.round(p * 100)} %`));
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "No se pudo subir el archivo");
      }
    }
    setAvance(null);
    if (entrada.current) entrada.current.value = "";
    memoriaApi.delete("/api/gestion/contratos");
    onCambio();
  }
  async function quitar(id: number) {
    const x = await fetch(`/api/gestion/planos?archivo=${id}`, { method: "DELETE" });
    if (!x.ok) setMsg((await x.json().catch(() => ({})))?.error || "No se pudo quitar");
    memoriaApi.delete("/api/gestion/contratos");
    onCambio();
  }
  async function eliminar() {
    try {
      await borrar("contratos", r.id);
      onCambio();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo borrar");
    }
  }
  const dato = (t: string, val: ReactNode, ancho = false) => (
    <div className={ancho ? "col-span-2" : ""}><dt className="text-[11px] uppercase tracking-wider text-ink-soft">{t}</dt><dd className="font-medium whitespace-pre-line">{val || "—"}</dd></div>
  );
  const pestanas = ([
    { id: "resumen", t: "Resumen" },
    { id: "seguimiento", t: "Seguimiento" },
    { id: "preventivo", t: "Tarifas preventivas", n: c.tarifas_preventivo.length },
    { id: "correctivo", t: "Tarifas correctivas", n: c.tarifas_correctivo.length },
    { id: "penalidades", t: "Penalidades y garantías", n: c.penalidades.length },
    { id: "documentos", t: "Documentos", n: archivos.length },
  ] as { id: PestanaContrato; t: string; n?: number }[]).filter((p) => !((p.id === "preventivo" || p.id === "correctivo") && p.n === 0)); // contratos sin tarifario (p. ej. in house)
  return (
    <Seccion
      titulo={titulo}
      extra={
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ESTADO_CONTRATO[estado].cls}`}>{textoEstadoContrato(c, hoy)}</span>
          {esAdmin && <button type="button" className={BOTON} onClick={() => setEditando(!editando)}>{editando ? "Cancelar" : "Editar"}</button>}
          {esAdmin && !editando && (
            <button type="button" onClick={() => confirmar.pedir(`c${r.id}`, () => void eliminar())}
              className={confirmar.armado === `c${r.id}` ? "rounded-md px-3 py-1.5 text-sm font-medium bg-danger text-white" : `${BOTON} text-danger`}>
              {confirmar.armado === `c${r.id}` ? "¿Seguro? Clic otra vez para borrar" : "Borrar"}
            </button>
          )}
        </div>
      }
    >
      {editando ? (
        <FormContrato inicial={c} id={r.id} alGuardar={() => { setEditando(false); onCambio(); }} alCancelar={() => setEditando(false)} />
      ) : (
        <>
          <p className="px-4 pt-3 text-sm text-ink-soft">{c.servicio}{c.categoria ? ` · ${c.categoria}` : ""}</p>
          <nav className="flex gap-1 overflow-x-auto px-4 mt-2 border-b border-line" aria-label="Partes del contrato">
            {pestanas.map((p) => (
              <button key={p.id} type="button" onClick={() => { setPestana(p.id); setQ(""); }}
                className={`whitespace-nowrap px-3 py-2 text-sm border-b-2 -mb-px ${pestana === p.id ? "border-amber font-semibold" : "border-transparent text-ink-soft hover:text-ink"}`}>
                {p.t}{p.n !== undefined && <span className="ml-1 text-xs tabular-nums text-ink-soft">{p.n}</span>}
              </button>
            ))}
          </nav>

          {pestana === "resumen" && (
            <div className="p-4 space-y-4 text-sm">
              <dl className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                {dato("Vigencia", c.inicio || c.fin ? `${formatoFecha(c.inicio)} al ${formatoFecha(c.fin)}${c.plazo_meses ? ` (${c.plazo_meses} meses)` : ""}` : "")}
                {dato("Firma", formatoFecha(c.firma))}
                {dato("Monto referencial (con IGV)", c.monto !== null ? formatoSoles(c.monto, 0) : "")}
                {dato("Parte UPC", c.monto_upc !== null ? `${formatoSoles(c.monto_upc, 0)}${c.equipos_upc ? ` · ${c.equipos_upc.toLocaleString("es-PE")} equipos` : ""}` : "")}
                {dato("Proveedor", `${c.proveedor}${c.ruc ? ` · RUC ${c.ruc}` : ""}`)}
                {dato("Representante", c.representante)}
                {dato("Instituciones", c.instituciones)}
                {dato("Categoría", c.categoria)}
                {dato("Contacto del proveedor", c.contacto_proveedor, true)}
                {dato("Contacto de la UPC", c.contacto_upc, true)}
              </dl>
              {c.descripcion && <p className="text-ink-soft">{c.descripcion}</p>}
              {c.pago && <div><p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Facturación y pago</p><p>{c.pago}</p></div>}
              <div className="grid gap-4 lg:grid-cols-2">
                {c.sedes && (
                  <div><p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Sedes ({lineas(c.sedes).length})</p>
                    <ul className="list-disc pl-5 space-y-0.5">{lineas(c.sedes).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
                )}
                {c.condiciones && (
                  <div><p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Condiciones clave</p>
                    <ul className="list-disc pl-5 space-y-0.5">{lineas(c.condiciones).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
                )}
              </div>
              {(c.personal ?? []).length > 0 && (
                <div><p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Personal destacado</p>
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-ink-soft"><th className="py-1 pr-2 font-medium">Puesto</th><th className="py-1 pr-2 font-medium text-right">Cant.</th><th className="py-1 pr-2 font-medium text-right">Tarifa mensual</th><th className="py-1 pr-2 font-medium text-right">Subtotal mensual</th><th className="py-1 font-medium">Detalle</th></tr></thead>
                    <tbody className="divide-y divide-line">{(c.personal ?? []).map((x, i) => (
                      <tr key={i}><td className="py-1 pr-2">{x.puesto}</td><td className="py-1 pr-2 text-right tabular-nums">{x.cantidad ?? "—"}</td>
                        <td className="py-1 pr-2 text-right tabular-nums">{formatoSoles(x.tarifa, 2)}</td>
                        <td className="py-1 pr-2 text-right tabular-nums">{x.cantidad !== null && x.tarifa !== null ? formatoSoles(x.cantidad * x.tarifa, 2) : "—"}</td>
                        <td className="py-1 text-ink-soft">{x.detalle}</td></tr>
                    ))}</tbody>
                    <tfoot><tr className="font-semibold"><td className="py-1 pr-2">Total mensual</td><td className="py-1 pr-2 text-right tabular-nums">{(c.personal ?? []).reduce((a, x) => a + (x.cantidad ?? 0), 0)}</td><td />
                      <td className="py-1 pr-2 text-right tabular-nums">{formatoSoles((c.personal ?? []).reduce((a, x) => a + (x.cantidad ?? 0) * (x.tarifa ?? 0), 0), 2)}</td><td /></tr></tfoot>
                  </table></div>
              )}
              {c.valor_agregado.length > 0 && (
                <div><p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Valor agregado ofrecido (anual)</p>
                  <ul className="divide-y divide-line">{c.valor_agregado.map((x, i) => (
                    <li key={i} className="flex justify-between gap-3 py-1"><span>{x.concepto}</span><span className="tabular-nums shrink-0">{formatoSoles(x.monto, 0)}</span></li>
                  ))}</ul></div>
              )}
              {ps && (
                <div className="rounded-md border border-line bg-page p-3">
                  <p className="text-[11px] uppercase tracking-wider text-ink-soft mb-2">Registro en PeopleSoft (hoja de ruta de Compras)</p>
                  <dl className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                    {dato("ID del contrato", <span className="font-mono">{ps.contrato.replace(/^0+/, "") || ps.contrato}</span>)}
                    {dato("Unidad de negocio", ps.unidad)}
                    {dato("Vigencia en PeopleSoft", `${formatoFecha(ps.inicio)} al ${formatoFecha(ps.fin)}`)}
                    {dato("Monto registrado", ps.monto !== null ? `${formatoSoles(ps.monto, 0)} ${ps.con_igv === false ? "sin IGV" : ps.con_igv ? "con IGV" : ""}` : "")}
                    {dato("Comprador", ps.comprador)}
                    {dato("Administrador del contrato", ps.administrador)}
                    {dato("Subcategoría", ps.subcategoria, true)}
                    {dato("Artículos", `${c.tarifas_correctivo.filter((t) => t.articulo).length} (correctivos)`)}
                    {dato("Renovación automática", ps.renovacion)}
                  </dl>
                  {ps.monto !== null && c.monto_upc !== null && ps.con_igv === false && Math.abs(ps.monto - c.monto_upc) < 1 && (
                    <p className="mt-2 text-xs text-aviso font-medium">
                      Ojo: la hoja de ruta registra {formatoSoles(ps.monto, 0)} «sin IGV», pero en el contrato ese monto incluye IGV
                      (sin IGV serían {formatoSoles(Math.round(ps.monto / (1 + IGV)), 0)}). Confirmar con Compras cuál es el saldo correcto.
                    </p>
                  )}
                  {ps.hoja_ruta && <p className="mt-1 text-xs text-ink-soft">Fuente: {ps.hoja_ruta}.</p>}
                </div>
              )}
              {c.notas && <p className="text-xs text-ink-soft">{c.notas}</p>}
            </div>
          )}

          {pestana === "seguimiento" && <SeguimientoContrato r={r} seg={seg} hoy={hoy} onCambio={onCambio} />}

          {(pestana === "preventivo" || pestana === "correctivo") && (
            <div className="px-4 pt-3 flex flex-wrap items-center gap-2">
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={pestana === "preventivo" ? "Buscar equipo…" : "Buscar actividad, marca o artículo de PeopleSoft (CNTRT…)…"} className={`${INPUT_B} flex-1 min-w-[12rem]`} />
              {pestana === "correctivo" && (
                <select value={sistema} onChange={(e) => setSistema(e.target.value)} className={`${INPUT_B} w-64`} aria-label="Sistema">
                  <option value="">Todos los sistemas</option>{sistemas.map((s) => <option key={s}>{s}</option>)}
                </select>
              )}
              <button type="button" className={BOTON} onClick={() => pestana === "preventivo"
                ? descargarExcelInventario(
                    [{ titulo: "Equipo", ancho: 40 }, { titulo: "Cantidad", ancho: 10 }, { titulo: "Precio por visita (S/ con IGV)", ancho: 16 }, { titulo: "Visitas al año", ancho: 10 }, { titulo: "Total anual (S/)", ancho: 16 }],
                    prev.map((t) => [t.equipo, t.cantidad, t.precio, t.visitas, totalPrev(t)]),
                    { titulo: `Tarifas preventivas · ${titulo}`, detalle: `${prev.length} tipo(s) de equipo` }, "tarifas-preventivas", "Preventivos")
                : descargarExcelInventario(
                    [{ titulo: "Artículo PeopleSoft", ancho: 20 }, { titulo: "Sistema", ancho: 30 }, { titulo: "Actividad", ancho: 44 }, { titulo: "Detalle", ancho: 50 }, { titulo: "Marca del repuesto", ancho: 24 }, { titulo: "Procedencia", ancho: 14 }, { titulo: "Cantidad", ancho: 9 }, { titulo: "Precio sin IGV (S/)", ancho: 14 }, { titulo: "Precio con IGV (S/)", ancho: 14 }],
                    corr.map((t) => [t.articulo ?? "", t.sistema, t.actividad, t.detalle, t.marca, t.procedencia, t.cantidad, sinIgv(t.precio), t.precio]),
                    { titulo: `Tarifas correctivas · ${titulo}`, detalle: `${corr.length} actividad(es)` }, "tarifas-correctivas", "Correctivos")}>
                Descargar Excel
              </button>
            </div>
          )}

          {pestana === "preventivo" && (
            <div className="overflow-x-auto p-4 pt-2">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-line"><th className={TH}>Equipo</th><th className={`${TH} text-right`}>Cantidad</th><th className={`${TH} text-right`}>Precio por visita</th><th className={`${TH} text-right`}>Visitas al año</th><th className={`${TH} text-right`}>Total anual</th></tr></thead>
                <tbody>
                  {prev.map((t, i) => (
                    <tr key={i} className="border-b border-line last:border-b-0">
                      <td className={TD}>{t.equipo}</td><td className={`${TD} text-right tabular-nums`}>{t.cantidad?.toLocaleString("es-PE") ?? "—"}</td>
                      <td className={`${TD} text-right tabular-nums`}>{formatoSoles(t.precio)}</td><td className={`${TD} text-right tabular-nums`}>{t.visitas ?? "—"}</td>
                      <td className={`${TD} text-right tabular-nums`}>{formatoSoles(totalPrev(t), 0)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t-2 border-line font-semibold">
                  <td className={TD}>Total</td><td className={`${TD} text-right tabular-nums`}>{prev.reduce((s, t) => s + (t.cantidad ?? 0), 0).toLocaleString("es-PE")}</td><td className={TD} /><td className={TD} />
                  <td className={`${TD} text-right tabular-nums`}>{formatoSoles(prev.reduce((s, t) => s + totalPrev(t), 0), 0)}</td>
                </tr></tfoot>
              </table>
              <p className="text-xs text-ink-soft mt-2">Precio por intervención con IGV; el total anual es cantidad × precio × visitas al año. Las cantidades son las del PAM y pueden variar con el inventario real.</p>
            </div>
          )}

          {pestana === "correctivo" && (
            <div className="overflow-x-auto p-4 pt-2">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-line"><th className={TH}>Actividad</th><th className={TH}>Marca del repuesto</th><th className={`${TH} text-right`}>Cant.</th><th className={`${TH} text-right`}>Sin IGV</th><th className={`${TH} text-right`}>Con IGV</th></tr></thead>
                <tbody>
                  {corr.map((t, i) => (
                    <tr key={i} className="border-b border-line last:border-b-0">
                      <td className={TD}>
                        <span className="font-medium">{t.actividad}</span>
                        <span className="block text-xs text-ink-soft">{[!sistema ? t.sistema : "", t.detalle].filter(Boolean).join(" · ")}</span>
                        {t.articulo && (
                          <button type="button" title="Copiar el artículo de PeopleSoft" onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(t.articulo!); }}
                            className="mt-0.5 font-mono text-[11px] text-amber-hover hover:underline">{t.articulo}</button>
                        )}
                      </td>
                      <td className={`${TD} text-xs`}>{t.marca}{t.procedencia ? <span className="block text-ink-soft">{t.procedencia}</span> : null}</td>
                      <td className={`${TD} text-right tabular-nums`}>{t.cantidad ?? "—"}</td>
                      <td className={`${TD} text-right tabular-nums whitespace-nowrap text-ink-soft`}>{formatoSoles(sinIgv(t.precio))}</td>
                      <td className={`${TD} text-right tabular-nums font-semibold whitespace-nowrap`}>{formatoSoles(t.precio)}</td>
                    </tr>
                  ))}
                  {corr.length === 0 && <tr><td colSpan={5} className={`${TD} text-ink-soft`}>Ninguna actividad coincide.</td></tr>}
                </tbody>
              </table>
              <p className="text-xs text-ink-soft mt-2">
                Precios fijos durante la vigencia del contrato. Sirven para revisar las cotizaciones de correctivos de climatización{ps ? "; el artículo de PeopleSoft (clic para copiarlo) es el que va en la solicitud de compra, con el precio sin IGV" : ""}.
              </p>
            </div>
          )}

          {pestana === "penalidades" && (
            <div className="p-4 space-y-4 text-sm">
              {c.penalidades.length > 0 && (
                <div className="overflow-x-auto">
                  <p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Penalidades (sobre el valor total facturado por campus o sede)</p>
                  <table className="w-full text-sm">
                    <tbody>{c.penalidades.map((p, i) => (
                      <tr key={i} className="border-b border-line last:border-b-0"><td className={TD}>{p.concepto}</td><td className={`${TD} text-right font-semibold`}>{p.valor}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {c.garantias && (
                <div><p className="text-[11px] uppercase tracking-wider text-ink-soft mb-1">Garantías, pólizas y documentos que debe entregar el proveedor</p>
                  <ul className="list-disc pl-5 space-y-0.5">{lineas(c.garantias).map((x, i) => <li key={i}>{x}</li>)}</ul></div>
              )}
              {!c.penalidades.length && !c.garantias && <p className="text-ink-soft">Sin penalidades ni garantías registradas.</p>}
            </div>
          )}

          {pestana === "documentos" && (
            <div className="p-4 text-sm">
              {archivos.length === 0 && <p className="text-xs text-ink-soft">Aún no hay documentos: sube el contrato firmado, las adendas, la carta fianza y las pólizas.</p>}
              <ul className="divide-y divide-line">
                {archivos.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-1.5">
                    <a href={URL_ARCHIVO_CONTRATO(a.id)} target="_blank" rel="noreferrer" className="truncate underline underline-offset-2">{a.nombre}</a>
                    <span className="flex gap-3 shrink-0 text-xs">
                      <a href={URL_ARCHIVO_CONTRATO(a.id, true)} className="text-ink-soft hover:text-ink">Descargar</a>
                      {esAdmin && (
                        <button type="button" className="text-danger" onClick={() => confirmar.pedir(`a${a.id}`, () => void quitar(a.id))}>
                          {confirmar.armado === `a${a.id}` ? "¿Quitar? Clic otra vez" : "Quitar"}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {esAdmin && (
                <label className={`${BOTON} inline-flex items-center gap-2 cursor-pointer mt-2`}>
                  {avance ?? "Subir PDF (contrato, adendas, carta fianza, pólizas)…"}
                  <input ref={entrada} type="file" multiple accept=".pdf,image/*" className="sr-only" disabled={!!avance} onChange={(e) => void subir(e.target.files)} />
                </label>
              )}
            </div>
          )}
        </>
      )}
      {msg && <p className="px-4 pb-3 text-sm text-danger">{msg}</p>}
    </Seccion>
  );
}

// ───────── Seguimiento del contrato ─────────

type SeguimientoContratos = {
  obligaciones: Registro<CtObligacion>[]; incidencias: Registro<CtIncidencia>[]; periodos: Registro<CtPeriodo>[]; consumos: Registro<CtConsumo>[];
};
const CHIP_OBLIGACION: Record<EstadoObligacion, { t: string; cls: string }> = {
  vigente: { t: "Vigente", cls: "bg-teal-soft text-teal" },
  cumplida: { t: "Cumplido", cls: "bg-teal-soft text-teal" },
  por_vencer: { t: "Por vencer", cls: "bg-aviso text-white" },
  pendiente: { t: "Pendiente", cls: "bg-concrete-dim text-ink" },
  vencida: { t: "Vencida", cls: "bg-danger text-white" },
  atrasada: { t: "Atrasado", cls: "bg-danger text-white" },
};
const CELDA_PERIODO: Record<EstadoPeriodo, { t: string; cls: string }> = {
  futuro: { t: "·", cls: "bg-page text-ink-soft" },
  en_curso: { t: "En curso", cls: "bg-amber/20 text-ink" },
  atrasado: { t: "Sin registro", cls: "bg-danger text-white" },
  ejecutado: { t: "Ejecutado", cls: "bg-aviso/30 text-ink" },
  informe: { t: "Con informe", cls: "bg-teal-soft text-teal" },
  conforme: { t: "Conforme ✓", cls: "bg-teal text-white" },
};
const CHIP_INCIDENCIA: Record<EstadoIncidencia | "vencida", { t: string; cls: string }> = {
  abierta: { t: "Abierta", cls: "bg-aviso text-white" },
  vencida: { t: "Plazo vencido", cls: "bg-danger text-white" },
  subsanada: { t: "Subsanada", cls: "bg-teal-soft text-teal" },
  penalizada: { t: "Penalizada", cls: "bg-ink text-white" },
  descartada: { t: "Descartada", cls: "bg-concrete-dim text-ink-soft" },
};
const masDias = (f: string, d: number) => { const [y, m, dd] = f.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd + d)).toISOString().slice(0, 10); };
const mesCorto = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString("es-PE", { month: "short", year: "2-digit" }).replace(".", "");

/** Fila editable de una garantía, documento o entregable. */
function FilaObligacion({ r, hoy, alCambio }: { r: Registro<CtObligacion>; hoy: string; alCambio: () => void }) {
  const o = r.datos;
  const [ed, setEd] = useState(false);
  const [v, setV] = useState(o);
  const [msg, setMsg] = useState("");
  const confirmar = useConfirmarEnLinea();
  const { estado, dias } = estadoObligacion(o, hoy);
  const guardar = async (datos: CtObligacion) => {
    try { await enviar("contratos", { tipo: "ct_obligacion", id: r.id, datos }); setEd(false); alCambio(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "No se pudo guardar"); }
  };
  const entrega = o.grupo === "entregable" ? "Cumplido el" : "Entregado el";
  const vence = o.grupo === "entregable" ? "Fecha límite" : "Vence el";
  if (ed) {
    return (
      <li className="py-2 grid gap-2 sm:grid-cols-4 text-xs">
        <label className="sm:col-span-2"><span className="text-ink-soft">Nombre</span><input className={INPUT} value={v.nombre} onChange={(e) => setV({ ...v, nombre: e.target.value })} /></label>
        <label><span className="text-ink-soft">{entrega}</span><input type="date" className={INPUT} value={v.entregado ?? ""} onChange={(e) => setV({ ...v, entregado: e.target.value || null })} /></label>
        <label><span className="text-ink-soft">{vence}</span><input type="date" className={INPUT} value={v.vence ?? ""} onChange={(e) => setV({ ...v, vence: e.target.value || null })} /></label>
        <label className="sm:col-span-2"><span className="text-ink-soft">Detalle</span><input className={INPUT} value={v.detalle} onChange={(e) => setV({ ...v, detalle: e.target.value })} /></label>
        <label className="sm:col-span-2"><span className="text-ink-soft">Notas (n° de carta fianza, póliza, aseguradora…)</span><input className={INPUT} value={v.notas} onChange={(e) => setV({ ...v, notas: e.target.value })} /></label>
        <div className="sm:col-span-4 flex gap-2 items-center">
          <button type="button" className={BOTON_P} onClick={() => void guardar(v)}>Guardar</button>
          <button type="button" className={BOTON} onClick={() => { setV(o); setEd(false); }}>Cancelar</button>
          {msg && <span className="text-danger">{msg}</span>}
        </div>
      </li>
    );
  }
  return (
    <li className="py-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{o.nombre}</p>
        <p className="text-xs text-ink-soft">{[o.detalle, o.notas].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-soft tabular-nums">
          {o.entregado ? `${entrega.toLowerCase()} ${formatoFecha(o.entregado)}` : ""}{o.entregado && o.vence ? " · " : ""}{o.vence ? `${vence.toLowerCase()} ${formatoFecha(o.vence)}` : ""}
        </span>
        <span className={`rounded-full px-2 py-0.5 font-semibold ${CHIP_OBLIGACION[estado].cls}`}>
          {CHIP_OBLIGACION[estado].t}{dias !== null && estado !== "vigente" ? ` · ${dias < 0 ? `hace ${-dias} d` : `${dias} d`}` : ""}
        </span>
        {o.grupo === "entregable" && !o.entregado && (
          <button type="button" className="underline text-teal" onClick={() => void guardar({ ...o, entregado: hoy })}>Marcar cumplido</button>
        )}
        <button type="button" className="underline text-ink-soft" onClick={() => setEd(true)}>Editar</button>
        <button type="button" className="text-danger" onClick={() => confirmar.pedir(`o${r.id}`, () => void borrar("contratos", r.id).then(alCambio))}>
          {confirmar.armado === `o${r.id}` ? "¿Quitar? Clic otra vez" : "Quitar"}
        </button>
      </div>
    </li>
  );
}

function SeguimientoContrato({ r, seg, hoy, onCambio }: { r: Registro<Contrato>; seg: SeguimientoContratos; hoy: string; onCambio: () => void }) {
  const c = r.datos;
  const id = r.id;
  const obl = seg.obligaciones.filter((x) => x.datos.contrato_id === id);
  const inc = seg.incidencias.filter((x) => x.datos.contrato_id === id).sort((a, b) => b.datos.fecha.localeCompare(a.datos.fecha));
  const per = seg.periodos.filter((x) => x.datos.contrato_id === id);
  const con = seg.consumos.filter((x) => x.datos.contrato_id === id).sort((a, b) => b.datos.fecha.localeCompare(a.datos.fecha));
  const sedes = sedesContrato(c);
  const trimestres = periodosContrato(c);
  const confirmar = useConfirmarEnLinea();
  const [msg, setMsg] = useState("");
  const [nuevaObl, setNuevaObl] = useState<CtObligacion | null>(null);
  const [celda, setCelda] = useState<CtPeriodo | null>(null);
  const [verInc, setVerInc] = useState<"abiertas" | "todas">("abiertas");
  const incVacia = (): CtIncidencia => ({
    contrato_id: id, fecha: hoy, sede: sedes[0] ?? "", tipo: TIPO_OBSERVACION, descripcion: "", trabajador: "", equipo: "",
    limite: masDias(hoy, PLAZO_SUBSANAR_HORAS / 24), subsanado: null, estado: "abierta", porcentaje: null, base: null, monto: null, notas: "",
  });
  const [nuevaInc, setNuevaInc] = useState<CtIncidencia | null>(null);
  const [editInc, setEditInc] = useState<number | null>(null);
  const conVacio = (): CtConsumo => ({
    contrato_id: id, fecha: hoy, tipo: "correctivo", sede: sedes[0] ?? "", descripcion: "", articulo: "", oc: "", factura: "", monto: null, conformidad: null, pagado: null, notas: "",
  });
  const [nuevoCon, setNuevoCon] = useState<CtConsumo | null>(null);
  const [editCon, setEditCon] = useState<number | null>(null);

  const guardar = async (tipo: string, datos: object, rid: number | null = null) => {
    setMsg("");
    try { await enviar("contratos", { tipo, id: rid, datos }); onCambio(); return true; }
    catch (e) { setMsg(e instanceof Error ? e.message : "No se pudo guardar"); return false; }
  };
  async function cargarBase() {
    for (const o of obligacionesBase(c)) {
      if (!(await guardar("ct_obligacion", { ...o, contrato_id: id }))) return;
    }
  }

  // Indicadores.
  const est = obl.map((o) => estadoObligacion(o.datos, hoy).estado);
  const garDoc = obl.filter((o) => o.datos.grupo !== "entregable");
  const alDia = garDoc.filter((o) => estadoObligacion(o.datos, hoy).estado === "vigente").length;
  const alertasObl = est.filter((e) => e === "vencida" || e === "por_vencer" || e === "atrasada").length;
  const entregables = obl.filter((o) => o.datos.grupo === "entregable");
  const cumplidos = entregables.filter((o) => o.datos.entregado).length;
  const incAbiertas = inc.filter((i) => i.datos.estado === "abierta");
  const incVencidas = incAbiertas.filter((i) => estadoIncidencia(i.datos, hoy) === "vencida").length;
  const penalidades = inc.filter((i) => i.datos.estado === "penalizada").reduce((s, i) => s + (i.datos.monto ?? 0), 0);
  const consumido = con.reduce((s, x) => s + (x.datos.monto ?? 0), 0);
  const tope = c.peoplesoft?.monto ?? c.monto_upc ?? c.monto;
  const porPagar = con.filter((x) => !x.datos.pagado);
  const pagoVencido = porPagar.filter((x) => { const v = vencePago(x.datos); return v !== null && v < hoy; }).length;
  const sinConformidad = porPagar.filter((x) => !x.datos.conformidad).length;
  const trimActual = trimestres.find((t) => t.desde <= hoy && hoy <= t.hasta);
  const ejecutadasActual = trimActual ? sedes.filter((s) => per.some((p) => p.datos.periodo === trimActual.n && p.datos.sede === s && p.datos.ejecutado)).length : 0;
  const atrasadas = trimestres.flatMap((t) => sedes.map((s) => estadoPeriodo(per.find((p) => p.datos.periodo === t.n && p.datos.sede === s)?.datos ?? null, t, hoy))).filter((e) => e === "atrasado").length;

  const tiposInc = [TIPO_OBSERVACION, ...c.penalidades.map((p) => p.concepto)];
  const valorPenalidad = (tipo: string) => c.penalidades.find((p) => p.concepto === tipo)?.valor ?? "";
  const articulos = c.tarifas_correctivo.filter((t) => t.articulo);

  const formIncidencia = (v: CtIncidencia, setV: (x: CtIncidencia) => void, alGuardar: () => void, alCancelar: () => void) => (
    <div className="grid gap-2 sm:grid-cols-4 text-xs rounded-md border border-line bg-page p-3">
      <label><span className="text-ink-soft">Fecha</span><input type="date" className={INPUT} value={v.fecha}
        onChange={(e) => { const f = e.target.value || hoy; setV({ ...v, fecha: f, limite: v.tipo === TIPO_OBSERVACION ? masDias(f, PLAZO_SUBSANAR_HORAS / 24) : v.limite }); }} /></label>
      <label><span className="text-ink-soft">Sede</span>
        <select className={INPUT} value={v.sede} onChange={(e) => setV({ ...v, sede: e.target.value })}>{[...new Set([...sedes, v.sede])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}</select></label>
      <label className="sm:col-span-2"><span className="text-ink-soft">Tipo</span>
        <select className={INPUT} value={v.tipo} onChange={(e) => { const t = e.target.value; setV({ ...v, tipo: t, porcentaje: t === TIPO_OBSERVACION ? null : porcentajePenalidad(valorPenalidad(t)), limite: t === TIPO_OBSERVACION ? masDias(v.fecha, PLAZO_SUBSANAR_HORAS / 24) : v.limite }); }}>
          {tiposInc.map((t) => <option key={t} value={t}>{t === TIPO_OBSERVACION ? t : `${t} (${valorPenalidad(t)})`}</option>)}
        </select></label>
      <label className="sm:col-span-2"><span className="text-ink-soft">Qué pasó</span><input className={INPUT} value={v.descripcion} onChange={(e) => setV({ ...v, descripcion: e.target.value })} placeholder="Equipo, ambiente y lo observado" /></label>
      <label><span className="text-ink-soft">Trabajador (si aplica)</span><input className={INPUT} value={v.trabajador} onChange={(e) => setV({ ...v, trabajador: e.target.value })} /></label>
      <label><span className="text-ink-soft">Código del equipo (opcional)</span><input className={INPUT} value={v.equipo ?? ""} onChange={(e) => setV({ ...v, equipo: e.target.value.toUpperCase() })} placeholder="Del inventario" /></label>
      <label><span className="text-ink-soft">Plazo para subsanar</span><input type="date" className={INPUT} value={v.limite ?? ""} onChange={(e) => setV({ ...v, limite: e.target.value || null })} /></label>
      <label><span className="text-ink-soft">Subsanado el</span><input type="date" className={INPUT} value={v.subsanado ?? ""} onChange={(e) => setV({ ...v, subsanado: e.target.value || null, estado: e.target.value && v.estado === "abierta" ? "subsanada" : v.estado })} /></label>
      <label><span className="text-ink-soft">Estado</span>
        <select className={INPUT} value={v.estado} onChange={(e) => setV({ ...v, estado: e.target.value as EstadoIncidencia })}>
          <option value="abierta">Abierta</option><option value="subsanada">Subsanada</option><option value="penalizada">Penalizada</option><option value="descartada">Descartada</option>
        </select></label>
      <label><span className="text-ink-soft">Penalidad %</span><input type="number" step="0.5" className={INPUT} value={v.porcentaje ?? ""} onChange={(e) => setV({ ...v, porcentaje: e.target.value === "" ? null : Number(e.target.value) })} /></label>
      <label><span className="text-ink-soft">Base: facturado de la sede S/</span><input type="number" className={INPUT} value={v.base ?? ""} onChange={(e) => setV({ ...v, base: e.target.value === "" ? null : Number(e.target.value) })} /></label>
      <div className="sm:col-span-4 flex flex-wrap items-center gap-2">
        <button type="button" className={BOTON_P} onClick={alGuardar}>Guardar</button>
        <button type="button" className={BOTON} onClick={alCancelar}>Cancelar</button>
        {v.porcentaje !== null && v.base !== null && <span className="text-ink-soft">Penalidad: {formatoSoles((v.base * v.porcentaje) / 100)}</span>}
        <span className="text-ink-soft">La penalidad se calcula sobre el valor facturado del campus o sede.</span>
      </div>
    </div>
  );
  const formConsumo = (v: CtConsumo, setV: (x: CtConsumo) => void, alGuardar: () => void, alCancelar: () => void) => (
    <div className="grid gap-2 sm:grid-cols-4 text-xs rounded-md border border-line bg-page p-3">
      <label><span className="text-ink-soft">Fecha</span><input type="date" className={INPUT} value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value || hoy })} /></label>
      <label><span className="text-ink-soft">Tipo</span>
        <select className={INPUT} value={v.tipo} onChange={(e) => setV({ ...v, tipo: e.target.value as TipoConsumo })}>{Object.entries(TIPOS_CONSUMO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label><span className="text-ink-soft">Sede</span>
        <select className={INPUT} value={v.sede} onChange={(e) => setV({ ...v, sede: e.target.value })}>{[...new Set([...sedes, v.sede])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}</select></label>
      <label><span className="text-ink-soft">Monto con IGV S/</span><input type="number" step="0.01" className={INPUT} value={v.monto ?? ""} onChange={(e) => setV({ ...v, monto: e.target.value === "" ? null : Number(e.target.value) })} /></label>
      <label className="sm:col-span-2"><span className="text-ink-soft">Descripción</span><input className={INPUT} value={v.descripcion} onChange={(e) => setV({ ...v, descripcion: e.target.value })} placeholder="Trabajo, equipo o periodo facturado" /></label>
      <label className="sm:col-span-2"><span className="text-ink-soft">Artículo PeopleSoft</span>
        <select className={INPUT} value={v.articulo} onChange={(e) => {
          const a = articulos.find((t) => t.articulo === e.target.value);
          setV({ ...v, articulo: e.target.value, descripcion: v.descripcion || (a ? a.actividad : ""), tipo: a?.sistema === "Fuera de alcance" ? "fuera_alcance" : a ? "correctivo" : v.tipo });
        }}>
          <option value="">—</option>
          {articulos.map((t) => <option key={t.articulo} value={t.articulo}>{t.articulo} · {t.actividad} ({t.sistema}) · {formatoSoles(t.precio)}</option>)}
        </select></label>
      <label><span className="text-ink-soft">N° de OC</span><input className={INPUT} value={v.oc} onChange={(e) => setV({ ...v, oc: e.target.value })} /></label>
      <label><span className="text-ink-soft">N° de factura</span><input className={INPUT} value={v.factura} onChange={(e) => setV({ ...v, factura: e.target.value })} /></label>
      <label><span className="text-ink-soft">Conformidad (acta) el</span><input type="date" className={INPUT} value={v.conformidad ?? ""} onChange={(e) => setV({ ...v, conformidad: e.target.value || null })} /></label>
      <label><span className="text-ink-soft">Pagado el</span><input type="date" className={INPUT} value={v.pagado ?? ""} onChange={(e) => setV({ ...v, pagado: e.target.value || null })} /></label>
      <div className="sm:col-span-4 flex flex-wrap items-center gap-2">
        <button type="button" className={BOTON_P} onClick={alGuardar}>Guardar</button>
        <button type="button" className={BOTON} onClick={alCancelar}>Cancelar</button>
        {v.articulo && (() => { const a = articulos.find((t) => t.articulo === v.articulo); return a?.precio && v.monto && a.sistema !== "Fuera de alcance" && v.monto > a.precio * 1.001
          ? <span className="text-danger font-medium">Ojo: el monto supera la tarifa del contrato ({formatoSoles(a.precio)} por unidad).</span> : null; })()}
      </div>
    </div>
  );

  return (
    <div className="p-4 space-y-6 text-sm">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
        <Kpi titulo="Garantías y documentos al día" valor={`${alDia}/${garDoc.length}`} tono={alertasObl ? "text-danger" : ""} detalle={alertasObl ? `${alertasObl} vencida(s) o por vencer` : "sin alertas"} />
        <Kpi titulo="Entregables cumplidos" valor={`${cumplidos}/${entregables.length}`} />
        <Kpi titulo={trimActual ? `Preventivo T${trimActual.n} ejecutado` : "Preventivos"} valor={trimActual ? `${ejecutadasActual}/${sedes.length} sedes` : "—"}
          tono={atrasadas ? "text-danger" : ""} detalle={atrasadas ? `${atrasadas} trimestre-sede pasados sin registro` : trimActual ? `hasta ${formatoFecha(trimActual.hasta)}` : undefined} />
        <Kpi titulo="Incidencias abiertas" valor={incAbiertas.length} tono={incVencidas ? "text-danger" : incAbiertas.length ? "text-aviso" : ""}
          detalle={incVencidas ? `${incVencidas} con plazo vencido` : `penalidades: ${formatoSoles(penalidades, 0)}`} />
        <Kpi titulo="Consumido (con IGV)" valor={formatoSoles(consumido, 0)} tono={pagoVencido ? "text-danger" : ""}
          detalle={tope ? `${Math.round((consumido / tope) * 100)} % de ${formatoSoles(tope, 0)}${pagoVencido ? ` · ${pagoVencido} pago(s) vencido(s)` : ""}` : undefined} />
      </div>
      {msg && <p className="text-danger">{msg}</p>}

      {/* 1. Garantías, documentos y entregables */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h3 className="font-semibold">1. Garantías, documentos y entregables</h3>
          <div className="flex gap-2">
            {obl.length === 0 && <button type="button" className={BOTON} onClick={() => void cargarBase()}>Cargar lista base</button>}
            <button type="button" className={BOTON} onClick={() => setNuevaObl(nuevaObl ? null : { contrato_id: id, grupo: "documento", nombre: "", detalle: "", entregado: null, vence: null, notas: "" })}>
              {nuevaObl ? "Cancelar" : "+ Agregar"}
            </button>
          </div>
        </div>
        <p className="text-xs text-ink-soft mb-2">
          Registra cuándo entregó el proveedor cada garantía o documento y cuándo vence: la campana avisa {AVISO_OBLIGACION_DIAS} días antes. Los entregables
          (valor agregado, transferencia, renovación) se marcan como cumplidos.
        </p>
        {nuevaObl && (
          <div className="grid gap-2 sm:grid-cols-4 text-xs rounded-md border border-line bg-page p-3 mb-2">
            <label><span className="text-ink-soft">Grupo</span>
              <select className={INPUT} value={nuevaObl.grupo} onChange={(e) => setNuevaObl({ ...nuevaObl, grupo: e.target.value as GrupoObligacion })}>
                {Object.entries(GRUPOS_OBLIGACION).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label className="sm:col-span-3"><span className="text-ink-soft">Nombre</span><input className={INPUT} value={nuevaObl.nombre} onChange={(e) => setNuevaObl({ ...nuevaObl, nombre: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className="text-ink-soft">Detalle</span><input className={INPUT} value={nuevaObl.detalle} onChange={(e) => setNuevaObl({ ...nuevaObl, detalle: e.target.value })} /></label>
            <label><span className="text-ink-soft">{nuevaObl.grupo === "entregable" ? "Cumplido el" : "Entregado el"}</span><input type="date" className={INPUT} value={nuevaObl.entregado ?? ""} onChange={(e) => setNuevaObl({ ...nuevaObl, entregado: e.target.value || null })} /></label>
            <label><span className="text-ink-soft">{nuevaObl.grupo === "entregable" ? "Fecha límite" : "Vence el"}</span><input type="date" className={INPUT} value={nuevaObl.vence ?? ""} onChange={(e) => setNuevaObl({ ...nuevaObl, vence: e.target.value || null })} /></label>
            <div className="sm:col-span-4"><button type="button" className={BOTON_P} onClick={() => void guardar("ct_obligacion", nuevaObl).then((ok) => ok && setNuevaObl(null))}>Guardar</button></div>
          </div>
        )}
        {(Object.keys(GRUPOS_OBLIGACION) as GrupoObligacion[]).map((g) => {
          const l = obl.filter((o) => o.datos.grupo === g);
          if (!l.length) return null;
          return (
            <div key={g} className="mt-2">
              <p className="text-[11px] uppercase tracking-wider text-ink-soft">{GRUPOS_OBLIGACION[g]} ({l.length})</p>
              <ul className="divide-y divide-line">{l.map((o) => <FilaObligacion key={o.id} r={o} hoy={hoy} alCambio={onCambio} />)}</ul>
            </div>
          );
        })}
        {obl.length === 0 && !nuevaObl && <p className="text-xs text-ink-soft">Aún no hay nada registrado. «Cargar lista base» agrega las garantías, documentos y entregables del contrato.</p>}
      </section>

      {/* 2. Preventivos por sede y trimestre */}
      <section>
        <h3 className="font-semibold mb-1">2. Preventivos (PAM) por sede y trimestre</h3>
        <p className="text-xs text-ink-soft mb-2">
          Cada trimestre del contrato debe tener su visita en cada sede, el informe técnico y la conformidad. Haz clic en una celda para registrar las fechas.
          Un trimestre ya pasado sin fecha de ejecución sale en rojo: regístrala, o si no se hizo, puede corresponder la penalidad por retraso del PAM.
        </p>
        {trimestres.length === 0 || sedes.length === 0 ? (
          <p className="text-xs text-ink-soft">Falta la vigencia o las sedes del contrato (se editan en «Editar»).</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-xs border-separate border-spacing-1">
              <thead><tr><th className="text-left font-semibold px-1">Sede</th>{trimestres.map((t) => (
                <th key={t.n} className="font-semibold px-1 whitespace-nowrap" title={`${formatoFecha(t.desde)} al ${formatoFecha(t.hasta)}`}>T{t.n}<span className="block font-normal text-ink-soft">{mesCorto(t.desde)}</span></th>
              ))}</tr></thead>
              <tbody>{sedes.map((s) => (
                <tr key={s}><td className="pr-2 font-medium whitespace-nowrap">{s}</td>{trimestres.map((t) => {
                  const p = per.find((x) => x.datos.periodo === t.n && x.datos.sede === s)?.datos ?? null;
                  const e = estadoPeriodo(p, t, hoy);
                  const activa = celda?.sede === s && celda.periodo === t.n;
                  return (
                    <td key={t.n}>
                      <button type="button" onClick={() => setCelda(activa ? null : (p ?? { contrato_id: id, sede: s, periodo: t.n, ejecutado: null, informe: null, conformidad: null, notas: "" }))}
                        className={`w-24 rounded px-1.5 py-1 text-center ${CELDA_PERIODO[e].cls} ${activa ? "ring-2 ring-amber" : ""}`} title={p?.notas || undefined}>
                        {CELDA_PERIODO[e].t}
                      </button>
                    </td>
                  );
                })}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {celda && (() => {
          const t = trimestres.find((x) => x.n === celda.periodo);
          return (
            <div className="mt-2 grid gap-2 sm:grid-cols-5 text-xs rounded-md border border-line bg-page p-3">
              <p className="sm:col-span-5 font-semibold">{celda.sede} · T{celda.periodo}{t ? ` (${formatoFecha(t.desde)} al ${formatoFecha(t.hasta)})` : ""}</p>
              <label><span className="text-ink-soft">Ejecutado el</span><input type="date" className={INPUT} value={celda.ejecutado ?? ""} onChange={(e) => setCelda({ ...celda, ejecutado: e.target.value || null })} /></label>
              <label><span className="text-ink-soft">Informe recibido el</span><input type="date" className={INPUT} value={celda.informe ?? ""} onChange={(e) => setCelda({ ...celda, informe: e.target.value || null })} /></label>
              <label><span className="text-ink-soft">Conformidad el</span><input type="date" className={INPUT} value={celda.conformidad ?? ""} onChange={(e) => setCelda({ ...celda, conformidad: e.target.value || null })} /></label>
              <label className="sm:col-span-2"><span className="text-ink-soft">Notas (equipos pendientes, observaciones)</span><input className={INPUT} value={celda.notas} onChange={(e) => setCelda({ ...celda, notas: e.target.value })} /></label>
              <div className="sm:col-span-5 flex gap-2">
                <button type="button" className={BOTON_P} onClick={() => void guardar("ct_periodo", celda).then((ok) => ok && setCelda(null))}>Guardar</button>
                <button type="button" className={BOTON} onClick={() => setCelda(null)}>Cancelar</button>
              </div>
            </div>
          );
        })()}
      </section>

      {/* 3. Incidencias y penalidades */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h3 className="font-semibold">3. Incidencias y penalidades</h3>
          <div className="flex gap-2">
            <select className={`${INPUT_B} w-auto`} value={verInc} onChange={(e) => setVerInc(e.target.value as "abiertas" | "todas")} aria-label="Ver incidencias">
              <option value="abiertas">Abiertas ({incAbiertas.length})</option><option value="todas">Todas ({inc.length})</option>
            </select>
            <button type="button" className={BOTON} onClick={() => setNuevaInc(nuevaInc ? null : incVacia())}>{nuevaInc ? "Cancelar" : "+ Incidencia"}</button>
          </div>
        </div>
        <p className="text-xs text-ink-soft mb-2">
          Registra cada observación o falta con fecha, sede y trabajador: es el sustento para aplicar la penalidad. Las observaciones tienen {PLAZO_SUBSANAR_HORAS} horas para subsanarse.
        </p>
        {nuevaInc && formIncidencia(nuevaInc, setNuevaInc, () => void guardar("ct_incidencia", nuevaInc).then((ok) => ok && setNuevaInc(null)), () => setNuevaInc(null))}
        <ul className="divide-y divide-line">
          {inc.filter((i) => verInc === "todas" || i.datos.estado === "abierta").map((i) => {
            const d = i.datos;
            const e = estadoIncidencia(d, hoy);
            if (editInc === i.id) return <li key={i.id} className="py-2"><EditorEnLinea inicial={d} render={(v, setV) => formIncidencia(v, setV, () => void guardar("ct_incidencia", v, i.id).then((ok) => ok && setEditInc(null)), () => setEditInc(null))} /></li>;
            return (
              <li key={i.id} className="py-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{d.descripcion || d.tipo}</p>
                  <p className="text-xs text-ink-soft">
                    {formatoFecha(d.fecha)} · {d.sede}{d.equipo ? ` · equipo ${d.equipo}` : ""}{d.trabajador ? ` · ${d.trabajador}` : ""} · {d.tipo === TIPO_OBSERVACION ? "Observación" : d.tipo}
                    {d.limite && d.estado === "abierta" ? ` · subsanar hasta el ${formatoFecha(d.limite)}` : ""}{d.subsanado ? ` · subsanado el ${formatoFecha(d.subsanado)}` : ""}
                    {d.monto !== null ? ` · penalidad ${formatoSoles(d.monto)} (${d.porcentaje} %)` : d.porcentaje !== null ? ` · penalidad ${d.porcentaje} %` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${CHIP_INCIDENCIA[e].cls}`}>{CHIP_INCIDENCIA[e].t}</span>
                  {d.estado === "abierta" && <button type="button" className="underline text-teal" onClick={() => void guardar("ct_incidencia", { ...d, subsanado: hoy, estado: "subsanada" }, i.id)}>Subsanada hoy</button>}
                  <button type="button" className="underline text-ink-soft" onClick={() => setEditInc(i.id)}>Editar</button>
                  <button type="button" className="text-danger" onClick={() => confirmar.pedir(`i${i.id}`, () => void borrar("contratos", i.id).then(onCambio))}>
                    {confirmar.armado === `i${i.id}` ? "¿Quitar? Clic otra vez" : "Quitar"}
                  </button>
                </div>
              </li>
            );
          })}
          {inc.filter((i) => verInc === "todas" || i.datos.estado === "abierta").length === 0 && <li className="py-2 text-xs text-ink-soft">{verInc === "abiertas" ? "No hay incidencias abiertas." : "Aún no hay incidencias registradas."}</li>}
        </ul>
      </section>

      {/* 4. Consumo del contrato */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h3 className="font-semibold">4. Consumo: órdenes de compra, facturas y pagos</h3>
          <div className="flex gap-2">
            {con.length > 0 && (
              <button type="button" className={BOTON} onClick={() => descargarExcelInventario(
                [{ titulo: "Fecha", ancho: 11 }, { titulo: "Tipo", ancho: 24 }, { titulo: "Sede", ancho: 16 }, { titulo: "Descripción", ancho: 40 }, { titulo: "Artículo PeopleSoft", ancho: 20 }, { titulo: "OC", ancho: 12 }, { titulo: "Factura", ancho: 14 }, { titulo: "Monto con IGV (S/)", ancho: 14 }, { titulo: "Conformidad", ancho: 12 }, { titulo: "Vence el pago", ancho: 12 }, { titulo: "Pagado", ancho: 12 }],
                con.map(({ datos: x }) => [formatoFecha(x.fecha), TIPOS_CONSUMO[x.tipo], x.sede, x.descripcion, x.articulo, x.oc, x.factura, x.monto, formatoFecha(x.conformidad), formatoFecha(vencePago(x)), formatoFecha(x.pagado)]),
                { titulo: `Consumo · ${c.numero ? `Contrato ${c.numero} · ` : ""}${c.proveedor}`, detalle: `${con.length} registro(s) · ${formatoSoles(consumido)}` }, "consumo-contrato", "Consumo")}>
                Descargar Excel
              </button>
            )}
            <button type="button" className={BOTON} onClick={() => setNuevoCon(nuevoCon ? null : conVacio())}>{nuevoCon ? "Cancelar" : "+ OC o factura"}</button>
          </div>
        </div>
        <p className="text-xs text-ink-soft mb-2">
          Carga cada OC o factura del contrato para controlar el saldo. El pago vence {DIAS_PAGO_CONTRATO} días después de la conformidad
          {sinConformidad ? `; hay ${sinConformidad} sin acta de conformidad (sin ella no corre el plazo de pago)` : ""}.
        </p>
        {tope ? (
          <div className="mb-3">
            <div className="h-2 rounded-full bg-concrete-dim overflow-hidden"><div className={`h-full ${consumido > tope ? "bg-danger" : consumido > tope * 0.8 ? "bg-aviso" : "bg-teal"}`} style={{ width: `${Math.min(100, (consumido / tope) * 100)}%` }} /></div>
            <p className="mt-1 text-xs text-ink-soft">
              {(Object.keys(TIPOS_CONSUMO) as TipoConsumo[]).map((t) => ({ t, m: con.filter((x) => x.datos.tipo === t).reduce((s, x) => s + (x.datos.monto ?? 0), 0) })).filter((x) => x.m).map((x) => `${TIPOS_CONSUMO[x.t]}: ${formatoSoles(x.m, 0)}`).join(" · ") || "Sin consumo registrado"}
              {" · "}saldo {formatoSoles(tope - consumido, 0)} de {formatoSoles(tope, 0)}{c.peoplesoft?.monto ? " (monto registrado en PeopleSoft)" : ""}
            </p>
          </div>
        ) : null}
        {nuevoCon && formConsumo(nuevoCon, setNuevoCon, () => void guardar("ct_consumo", nuevoCon).then((ok) => ok && setNuevoCon(null)), () => setNuevoCon(null))}
        {con.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line"><th className={TH}>Fecha</th><th className={TH}>Detalle</th><th className={TH}>OC / factura</th><th className={`${TH} text-right`}>Monto</th><th className={TH}>Pago</th><th className={TH} /></tr></thead>
              <tbody>{con.map((x) => {
                const d = x.datos;
                if (editCon === x.id) return <tr key={x.id}><td colSpan={6} className="py-2"><EditorEnLinea inicial={d} render={(v, setV) => formConsumo(v, setV, () => void guardar("ct_consumo", v, x.id).then((ok) => ok && setEditCon(null)), () => setEditCon(null))} /></td></tr>;
                const vp = vencePago(d);
                const pago = d.pagado ? { t: `Pagado ${formatoFecha(d.pagado)}`, cls: "text-teal" } : !d.conformidad ? { t: "Falta conformidad", cls: "text-aviso" }
                  : vp && vp < hoy ? { t: `Vencido ${formatoFecha(vp)}`, cls: "text-danger font-semibold" } : { t: `Vence ${formatoFecha(vp)}`, cls: "text-ink-soft" };
                return (
                  <tr key={x.id} className="border-b border-line last:border-b-0">
                    <td className={`${TD} whitespace-nowrap`}>{formatoFecha(d.fecha)}</td>
                    <td className={TD}>{d.descripcion || TIPOS_CONSUMO[d.tipo]}<span className="block text-xs text-ink-soft">{[TIPOS_CONSUMO[d.tipo], d.sede, d.articulo].filter(Boolean).join(" · ")}</span></td>
                    <td className={`${TD} text-xs`}>{d.oc ? `OC ${d.oc}` : "—"}{d.factura ? <span className="block">Fact. {d.factura}</span> : null}</td>
                    <td className={`${TD} text-right tabular-nums whitespace-nowrap`}>{formatoSoles(d.monto)}</td>
                    <td className={`${TD} text-xs whitespace-nowrap ${pago.cls}`}>{pago.t}</td>
                    <td className={`${TD} text-xs whitespace-nowrap text-right`}>
                      <button type="button" className="underline text-ink-soft mr-2" onClick={() => setEditCon(x.id)}>Editar</button>
                      <button type="button" className="text-danger" onClick={() => confirmar.pedir(`k${x.id}`, () => void borrar("contratos", x.id).then(onCambio))}>
                        {confirmar.armado === `k${x.id}` ? "¿Quitar?" : "Quitar"}
                      </button>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Guarda el estado de un formulario de edición en línea (así cada fila editada tiene el suyo). */
function EditorEnLinea<T>({ inicial, render }: { inicial: T; render: (v: T, setV: (x: T) => void) => ReactNode }) {
  const [v, setV] = useState<T>(inicial);
  return <>{render(v, setV)}</>;
}

export function Contratos() {
  const me = useMe();
  const esAdmin = me?.rol === "admin";
  const { data, error, recargar } = useApi<DatosContratos>("/api/gestion/contratos");
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<"" | "vigentes" | "por_vencer" | "vencidos">("");
  const hoy = data?.hoy ?? hoyLima();
  if (error) return <Aviso tono="error">{error}</Aviso>;
  if (!data) return <Cargando />;
  const lista = data.contratos;
  const est = (r: Registro<Contrato>) => estadoContrato(r.datos, hoy).estado;
  const vigentes = lista.filter((r) => est(r) === "vigente" || est(r) === "por_vencer");
  const porVencer = lista.filter((r) => est(r) === "por_vencer");
  const vencidos = lista.filter((r) => est(r) === "vencido");
  const visibles = lista
    .filter((r) => (filtro === "vigentes" ? vigentes.includes(r) : filtro === "por_vencer" ? porVencer.includes(r) : filtro === "vencidos" ? vencidos.includes(r) : true))
    .sort((a, b) => (a.datos.fin ?? "9999").localeCompare(b.datos.fin ?? "9999"));
  // Con un solo contrato se muestra abierto.
  const abiertoId = abierto ?? (visibles.length === 1 ? visibles[0].id : null);
  const montoVigente = vigentes.reduce((s, r) => s + (r.datos.monto_upc ?? r.datos.monto ?? 0), 0);
  const alternar = (f: typeof filtro) => setFiltro(filtro === f ? "" : f);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi titulo="Contratos vigentes" valor={vigentes.length} detalle={`de ${lista.length} registrado(s)`} activo={filtro === "vigentes"} onClick={() => alternar("vigentes")} />
        <Kpi titulo={`Vencen en ${AVISO_CONTRATO_DIAS} días`} valor={porVencer.length} tono={porVencer.length ? "text-aviso" : ""} activo={filtro === "por_vencer"} onClick={() => alternar("por_vencer")} />
        <Kpi titulo="Vencidos" valor={vencidos.length} tono={vencidos.length ? "text-danger" : ""} activo={filtro === "vencidos"} onClick={() => alternar("vencidos")} />
        <Kpi titulo="Monto UPC de los vigentes" valor={formatoSoles(montoVigente, 0)} detalle="referencial, con IGV" />
      </div>

      <Seccion
        titulo={`Contratos (${visibles.length})`}
        extra={
          <div className="flex flex-wrap gap-2">
            {filtro && <button type="button" className={BOTON} onClick={() => setFiltro("")}>Ver todos</button>}
            {esAdmin && <button type="button" className={BOTON} onClick={() => setNuevo(!nuevo)}>{nuevo ? "Cancelar" : "+ Contrato"}</button>}
          </div>
        }
      >
        {nuevo && <FormContrato inicial={CONTRATO_VACIO} id={null} alGuardar={() => { setNuevo(false); recargar(); }} alCancelar={() => setNuevo(false)} />}
        {visibles.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">{lista.length ? "Ningún contrato con ese filtro." : "Aún no hay contratos registrados."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line"><th className={TH}>Contrato</th><th className={TH}>Servicio</th><th className={TH}>Vigencia</th><th className={`${TH} text-right`}>Monto UPC</th><th className={TH}>Estado</th></tr></thead>
              <tbody>
                {visibles.map((r) => {
                  const c = r.datos;
                  const e = estadoContrato(c, hoy).estado;
                  return (
                    <tr key={r.id} onClick={() => setAbierto(abiertoId === r.id ? -1 : r.id)}
                      className={`border-b border-line last:border-b-0 cursor-pointer hover:bg-page ${abiertoId === r.id ? "bg-page" : ""}`}>
                      <td className={TD}><span className="font-medium">{c.proveedor}</span>{c.numero && <span className="block text-xs text-ink-soft">{c.numero}</span>}</td>
                      <td className={TD}>{c.servicio}<span className="block text-xs text-ink-soft">{c.categoria}</span></td>
                      <td className={`${TD} whitespace-nowrap`}>{formatoFecha(c.inicio)} – {formatoFecha(c.fin)}</td>
                      <td className={`${TD} text-right tabular-nums whitespace-nowrap`}>{formatoSoles(c.monto_upc ?? c.monto, 0)}</td>
                      <td className={TD}><span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${ESTADO_CONTRATO[e].cls}`}>{textoEstadoContrato(c, hoy)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Seccion>

      {visibles.filter((r) => r.id === abiertoId).map((r) => (
        <ContratoVista key={r.id} r={r} archivos={data.archivos.filter((a) => a.plano_id === r.id)} seg={data.seguimiento ?? SEG_VACIO} hoy={hoy} esAdmin={esAdmin} onCambio={recargar} />
      ))}
    </div>
  );
}
