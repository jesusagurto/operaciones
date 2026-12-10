"use client";

// Pestaña «Aforo» del Inventario: cuadro de aforos, ocupación por horarios y hojas de evacuación. Está aparte de
// la página para que su código se descargue solo cuando se abre esta pestaña (ver «Velocidad» en el README).

import { useEffect, useMemo, useState } from "react";
import { formatoFecha } from "@/lib/shared";
import { useConfirmarEnLinea } from "@/lib/client";
import {
  sinTildes, compacto, aforoDeTablas, actualizarAforoConAmbientes, tablasDeArchivo, claveAmbiente,
  type Equipo, type Aforo, type AmbienteAforo,
  cerraduraDe, codigoAmbienteAforo, CERRADURA_ELECTRONICA, CERRADURA_BL60,
} from "@/components/inventario/CargaExcel";

const BOTON =
  "border border-line-strong rounded-md px-4 py-2 text-sm font-medium bg-white hover:bg-concrete-dim disabled:opacity-50";
const TARJETA = "bg-white border border-line rounded-lg";
const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });

/* ───────── Aforo ───────── */

const fmtN = (n: number | null | undefined, dec = 0) => (n === null || n === undefined ? "—" : n.toLocaleString("es-PE", { maximumFractionDigits: dec }));

/** Cerradura de un ambiente del cuadro de aforos del campus principal. */
const cerraduraAforo = (nombre: string) => { const c = codigoAmbienteAforo(nombre); return cerraduraDe(c ? [c] : []); };

/**
 * Aforo del campus (cuadro de aforos por pabellón y piso): total, por pabellón, por piso y por ambiente. Lo guardado
 * en la app manda; en el campus principal, si aún no se cargó uno, se usa el cuadro de public/inventario-equipos.json.
 * Los administradores cargan uno nuevo desde el Excel del cuadro de aforos.
 */
export function SeccionAforo({ esAdmin, principal, guardado, alGuardar, equipos }: {
  equipos: Equipo[];
  esAdmin: boolean;
  principal: boolean;
  guardado?: Aforo;
  alGuardar: (a: Aforo) => void;
}) {
  const [base, setBase] = useState<Aforo | null | undefined>(undefined);
  const [previa, setPrevia] = useState<Aforo | null>(null);
  const [msg, setMsg] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [pab, setPab] = useState("");
  const [q, setQ] = useState("");
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [tipoSel, setTipoSel] = useState("");
  const confirmar = useConfirmarEnLinea();

  useEffect(() => {
    if (guardado || !principal) return;
    let vivo = true;
    fetch("/inventario-equipos.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { aforo?: Aforo } | null) => vivo && setBase(d?.aforo ?? null))
      .catch(() => vivo && setBase(null));
    return () => {
      vivo = false;
    };
  }, [guardado, principal]);

  const aforo = previa ?? guardado ?? base ?? null;
  const qn = sinTildes(q.trim());
  const pabellones = (aforo?.pabellones ?? []).filter((p) => !pab || p.nombre === pab);
  const maxSub = Math.max(1, ...(aforo?.pabellones ?? []).flatMap((p) => p.niveles.map((n) => n.subtotal ?? 0)));

  async function leer(f: File) {
    setMsg("");
    setLeyendo(true);
    try {
      const tablas = await tablasDeArchivo(f);
      const a = aforoDeTablas(tablas, f.name);
      if (a) setPrevia(a);
      else {
        // Lista de ambientes (Pabellón | Piso | Aula | Tipo de ambiente | Aforo): actualiza el cuadro actual.
        const actual = guardado ?? base ?? null;
        const r = actual ? actualizarAforoConAmbientes(actual, tablas, f.name) : null;
        if (r) {
          setPrevia(r.aforo);
          setMsg(`${r.leidos} ambientes leídos · ${r.cambios.length ? `aforo cambiado en ${r.cambios.join(", ")}` : "sin cambios de aforo"}${r.sinUbicar.length ? ` · no ubicados en el cuadro: ${r.sinUbicar.join(", ")}` : ""}.`);
        } else setMsg(actual
          ? "No se reconoció el archivo: hace falta un cuadro de aforos (columnas «Ambiente» y «aforo», filas «AFORO 1º PISO») o una lista de ambientes (Pabellón, Piso, Aula, Tipo de ambiente, Aforo)."
          : "No se encontró un cuadro de aforos: hace falta una hoja con las columnas «Ambiente» y «aforo», y filas «AFORO 1º PISO».");
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    }
    setLeyendo(false);
  }
  async function guardar() {
    if (!previa) return;
    setGuardando(true);
    const r = await fetch("/api/inventario?accion=config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clave: "aforo", valor: previa }),
    });
    setGuardando(false);
    if (!r.ok) {
      setMsg((await r.json().catch(() => ({}))).error || "No se pudo guardar el cuadro de aforos.");
      return;
    }
    alGuardar({ ...previa, cargado: new Date().toISOString() });
    setPrevia(null);
    setMsg(`✓ Cuadro de aforos guardado: ${fmtN(previa.total)} personas`);
  }
  const alternar = (k: string) => setAbiertos((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  const cargar = esAdmin && (
    <label className={`${BOTON} inline-flex items-center gap-2 cursor-pointer`}>
      {leyendo ? "Leyendo…" : aforo ? "Cargar cuadro o lista de ambientes…" : "Cargar cuadro de aforos (Excel)…"}
      <input
        type="file"
        accept=".xlsx,.xlsm,.xls,.ods,.csv"
        className="sr-only"
        disabled={leyendo}
        onChange={(x) => {
          const fl = x.target.files?.[0];
          if (fl) void leer(fl);
          x.target.value = "";
        }}
      />
    </label>
  );

  // Lista de ambientes del campus: cuántos hay de cada tipo, su aforo y cuántos equipos tiene cada aula.
  const porTipo = (() => {
    const m = new Map<string, { n: number; aforo: number; pab: Map<string, number> }>();
    for (const P of aforo?.pabellones ?? []) for (const N of P.niveles) for (const a of N.ambientes) {
      if (a.de || !a.tipo) continue;
      const x = m.get(a.tipo) ?? { n: 0, aforo: 0, pab: new Map<string, number>() };
      x.n++;
      x.aforo += a.aforo ?? 0;
      x.pab.set(P.nombre, (x.pab.get(P.nombre) ?? 0) + 1);
      m.set(a.tipo, x);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0], "es"));
  })();
  const equiposPorCodigo = new Map<string, number>();
  for (const e of equipos) for (const c of claveAmbiente(e).codigos) equiposPorCodigo.set(c, (equiposPorCodigo.get(c) ?? 0) + 1);
  const coincide = (a: AmbienteAforo) =>
    (!tipoSel || a.tipo === tipoSel) &&
    (!qn || sinTildes(`${a.ambiente} ${a.de ?? ""} ${a.tipo ?? ""} ${a.de || !principal ? "" : cerraduraAforo(a.ambiente).texto}`).includes(qn));
  const filtrando = !!qn || !!tipoSel;

  if (aforo === null && base === undefined && !guardado && principal) {
    return <p className="text-sm text-ink-soft">Cargando el cuadro de aforos…</p>;
  }
  if (!aforo) {
    return (
      <section className={`${TARJETA} px-4 py-6 text-center`}>
        <p className="font-semibold">Aún no hay un cuadro de aforos para este campus</p>
        <p className="text-sm text-ink-soft mt-1">
          {esAdmin ? "Carga el Excel del cuadro de aforos (una hoja por pabellón, con su aforo por piso y por ambiente)." : "Un administrador puede cargarlo desde esta pestaña."}
        </p>
        <div className="mt-3 flex justify-center">{cargar}</div>
        {msg && <p className="text-sm text-danger mt-2">{msg}</p>}
      </section>
    );
  }

  const fecha = aforo.pabellones.map((p) => p.fecha).filter(Boolean).sort().pop();
  const principales = aforo.pabellones.flatMap((p) => p.niveles.flatMap((n) => n.ambientes.filter((a) => !a.de)));
  const cerraduras = {
    electronica: principales.filter((a) => cerraduraAforo(a.ambiente).electronica).length,
    bl60: principales.filter((a) => !cerraduraAforo(a.ambiente).electronica).length,
  };
  return (
    <section className="space-y-4">
      {previa && (
        <div className="rounded-lg border-2 border-teal bg-teal-soft px-4 py-3 text-sm">
          <p className="font-semibold">Vista previa de «{previa.archivo}»</p>
          <p className="text-ink-soft">
            Aforo total {fmtN(previa.total)} personas · {previa.pabellones.map((p) => `${p.nombre}: ${fmtN(p.total)}`).join(" · ")}.
            {(guardado ?? base) && ` Hoy: ${fmtN((guardado ?? base)!.total)} personas.`} Revisa abajo y guarda.
          </p>
          <div className="flex flex-wrap gap-2 mt-2">
            <button
              type="button"
              disabled={guardando}
              onClick={() => (guardado ? confirmar.pedir("aforo", () => void guardar()) : void guardar())}
              className={`rounded-md px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-50 ${confirmar.armado === "aforo" ? "bg-danger" : "bg-teal"}`}
            >
              {guardando ? "Guardando…" : confirmar.armado === "aforo" ? "¿Seguro? Clic otra vez: reemplaza el cuadro actual" : "Guardar cuadro de aforos"}
            </button>
            <button type="button" onClick={() => setPrevia(null)} className="rounded-md border border-line-strong px-3 py-2 text-sm bg-white">
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className={`${TARJETA} px-4 py-3 col-span-2 sm:col-span-1 border-l-4 border-l-amber`}>
          <p className="text-[10px] uppercase tracking-wider text-ink-soft">Aforo total del campus</p>
          <p className="text-3xl font-bold tabular-nums">{fmtN(aforo.total)}</p>
          <p className="text-xs text-ink-soft">personas</p>
        </div>
        {aforo.pabellones.map((p) => (
          <button
            key={p.nombre}
            type="button"
            onClick={() => setPab(pab === p.nombre ? "" : p.nombre)}
            aria-pressed={pab === p.nombre}
            className={`${TARJETA} px-4 py-3 text-left hover:border-line-strong ${pab === p.nombre ? "ring-2 ring-amber" : ""}`}
          >
            <p className="text-[10px] uppercase tracking-wider text-ink-soft">{p.nombre}</p>
            <p className="text-2xl font-bold tabular-nums">{fmtN(p.total)}</p>
            <p className="text-xs text-ink-soft">
              {p.niveles.length} nivel(es) · {p.niveles.reduce((s, n) => s + n.ambientes.length, 0)} ambiente(s)
            </p>
          </button>
        ))}
      </div>

      {principal && (
        <p className="text-sm text-ink-soft">
          <span className="font-semibold text-ink">Cerraduras:</span> {cerraduras.electronica} ambientes con {CERRADURA_ELECTRONICA.toLowerCase()} ·{" "}
          {cerraduras.bl60} con {CERRADURA_BL60.toLowerCase()}.{" "}
          <button type="button" onClick={() => setQ("electronica")} className="underline">Ver los de cerradura electrónica</button>
        </p>
      )}
      {porTipo.length > 0 && (
        <div className={`${TARJETA} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line flex flex-wrap items-baseline gap-x-3">
            <h3 className="font-semibold">Ambientes por tipo</h3>
            <span className="text-sm text-ink-soft">
              {porTipo.reduce((t, [, x]) => t + x.n, 0)} aulas y laboratorios de la lista del campus · aforo {fmtN(porTipo.reduce((t, [, x]) => t + x.aforo, 0))} personas.
              Toca un tipo para ver solo esos ambientes.
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-soft">
                <tr className="border-b border-line">
                  <th className="text-left font-semibold py-1.5 px-4">Tipo de ambiente</th>
                  <th className="text-right font-semibold py-1.5 px-2">Ambientes</th>
                  {aforo!.pabellones.map((p) => <th key={p.nombre} className="text-right font-semibold py-1.5 px-2">{p.nombre}</th>)}
                  <th className="text-right font-semibold py-1.5 px-4">Aforo</th>
                </tr>
              </thead>
              <tbody>
                {porTipo.map(([t, x]) => (
                  <tr key={t} className={`border-b border-line last:border-b-0 cursor-pointer hover:bg-page ${tipoSel === t ? "bg-amber/10 font-semibold" : ""}`}
                    onClick={() => setTipoSel(tipoSel === t ? "" : t)} aria-pressed={tipoSel === t}>
                    <td className="py-1.5 px-4">{t}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums">{x.n}</td>
                    {aforo!.pabellones.map((p) => <td key={p.nombre} className="py-1.5 px-2 text-right tabular-nums">{x.pab.get(p.nombre) ?? "—"}</td>)}
                    <td className="py-1.5 px-4 text-right tabular-nums">{fmtN(x.aforo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className={`${TARJETA} px-4 py-3 flex flex-wrap items-center gap-3`}>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar ambiente o tipo (aula, laboratorio de cómputo, aula híbrida…)"
          className="flex-1 min-w-[14rem] border border-line-strong rounded-md px-3 py-1.5 text-sm"
          aria-label="Buscar ambiente en el cuadro de aforos"
        />
        {tipoSel && (
          <button type="button" onClick={() => setTipoSel("")} className="text-xs bg-ink text-white rounded-full pl-3 pr-2 py-1">
            {tipoSel} <span aria-hidden="true" className="opacity-70">✕</span>
          </button>
        )}
        {pab && (
          <button type="button" onClick={() => setPab("")} className="text-xs bg-ink text-white rounded-full pl-3 pr-2 py-1">
            {pab} <span aria-hidden="true" className="opacity-70">✕</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setAbiertos(abiertos.size ? new Set() : new Set(pabellones.flatMap((p) => p.niveles.map((n) => `${p.nombre}|${n.nombre}`))))}
          className="text-xs underline text-ink-soft"
        >
          {abiertos.size ? "Cerrar todos los pisos" : "Abrir todos los pisos"}
        </button>
        {cargar}
      </div>
      {msg && <p className={`text-sm ${msg.startsWith("✓") ? "text-teal" : "text-danger"}`}>{msg}</p>}

      {pabellones.map((p) => {
        const niveles = p.niveles
          .map((n) => ({ ...n, ambientes: filtrando ? n.ambientes.filter(coincide) : n.ambientes }))
          .filter((n) => !filtrando || n.ambientes.length);
        if (!niveles.length) return null;
        return (
          <div key={p.nombre} className={`${TARJETA} overflow-hidden`}>
            <div className="px-4 py-3 border-b border-line flex flex-wrap items-baseline gap-x-3">
              <h3 className="font-semibold">{p.nombre}</h3>
              <span className="text-sm text-ink-soft">Aforo total {fmtN(p.total)} personas{p.fecha ? ` · cálculo del ${formatoFecha(p.fecha)}` : ""}</span>
            </div>
            <ul>
              {niveles.map((n) => {
                const k = `${p.nombre}|${n.nombre}`;
                const abierto = filtrando || abiertos.has(k);
                const conAst = n.ambientes.filter((a) => a.noSuma).length;
                return (
                  <li key={k} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => alternar(k)} aria-expanded={abierto} className="w-full px-4 py-2 flex items-center gap-3 text-left hover:bg-page">
                      <span className="w-40 shrink-0 text-sm font-medium">{n.nombre}</span>
                      <span className="flex-1 h-2.5 rounded-full bg-concrete-dim overflow-hidden" aria-hidden="true">
                        <span className="block h-full bg-amber/80" style={{ width: `${((n.subtotal ?? 0) / maxSub) * 100}%` }} />
                      </span>
                      <span className="w-24 text-right tabular-nums text-sm font-semibold">{fmtN(n.subtotal)}</span>
                      <span className="w-24 text-right text-xs text-ink-soft hidden sm:inline">{n.ambientes.length} amb.</span>
                      <span aria-hidden="true" className="text-ink-soft text-xs">{abierto ? "▲" : "▼"}</span>
                    </button>
                    {abierto && (
                      <div className="overflow-x-auto px-4 pb-3">
                        <table className="w-full text-xs">
                          <thead className="text-ink-soft">
                            <tr className="border-b border-line">
                              <th className="text-left font-semibold py-1.5 pr-2">Ambiente</th>
                              <th className="text-right font-semibold py-1.5 px-2">Área m²</th>
                              <th className="text-left font-semibold py-1.5 px-2">Índice de ocupación</th>
                              <th className="text-right font-semibold py-1.5 px-2">Por área</th>
                              <th className="text-right font-semibold py-1.5 px-2">Por mobiliario</th>
                              <th className="text-right font-semibold py-1.5 px-2">Aforo</th>
                              {principal && <th className="text-right font-semibold py-1.5 px-2">Equipos</th>}
                              {principal && <th className="text-left font-semibold py-1.5 px-2">Cerradura</th>}
                              <th className="text-left font-semibold py-1.5 pl-2">Norma</th>
                            </tr>
                          </thead>
                          <tbody>
                            {n.ambientes.map((a, i) => (
                              <tr key={i} className={`border-b border-line last:border-b-0 ${a.noSuma ? "text-ink-soft" : ""}`}>
                                <td className={`py-1 pr-2 ${a.de ? "pl-4" : "font-medium"}`}>
                                  {a.de ? `↳ ${a.ambiente}` : a.ambiente}
                                  {a.tipo && <span className="ml-1.5 rounded bg-page border border-line px-1 text-[10px] text-ink-soft">{a.tipo}</span>}
                                  {a.noSuma && (
                                    <span className="ml-1.5 rounded bg-aviso-soft text-aviso px-1 text-[10px] font-semibold" title="Marcado (*): no se suma al aforo total del local">
                                      (*) no suma
                                    </span>
                                  )}
                                </td>
                                <td className="py-1 px-2 text-right tabular-nums">{fmtN(a.area, 2)}</td>
                                <td className="py-1 px-2">{a.indice || "—"}</td>
                                <td className="py-1 px-2 text-right tabular-nums">{fmtN(a.porArea === null ? null : Math.floor(a.porArea))}</td>
                                <td className="py-1 px-2 text-right tabular-nums">{fmtN(a.porMobiliario)}</td>
                                <td className="py-1 px-2 text-right tabular-nums font-semibold text-ink">{fmtN(a.aforo)}</td>
                                {principal && <td className="py-1 px-2 text-right tabular-nums">
                                  {(() => {
                                    const c = a.de ? null : codigoAmbienteAforo(a.ambiente);
                                    if (!c) return <span className="text-ink-soft">—</span>;
                                    const n = equiposPorCodigo.get(c) ?? 0;
                                    return n ? n : <span className="text-ink-soft" title="Sin equipos registrados en el inventario">0</span>;
                                  })()}
                                </td>}
                                {principal && <td className="py-1 px-2 whitespace-nowrap">
                                  {a.de ? <span className="text-ink-soft">—</span> : (() => {
                                    const c = cerraduraAforo(a.ambiente);
                                    return c.electronica
                                      ? <span className="rounded bg-teal-soft text-teal px-1.5 py-0.5 text-[10px] font-semibold">🔒 Electrónica</span>
                                      : <span className="rounded bg-page border border-line px-1.5 py-0.5 text-[10px] text-ink-soft">BL60</span>;
                                  })()}
                                </td>}
                                <td className="py-1 pl-2 text-ink-soft">{a.norma || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {conAst > 0 && <p className="text-[11px] text-ink-soft mt-1">El subtotal del piso es el del cuadro (incluye los ambientes marcados (*)).</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {p.notas.length > 0 && (
              <ul className="px-4 py-2 bg-page text-[11px] text-ink-soft list-disc pl-8">
                {p.notas.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            )}
          </div>
        );
      })}
      <OcupacionHorarios aforo={aforo} />
      <HojasEvacuacion aforo={aforo} equipos={equipos} />
      {filtrando && pabellones.every((p) => !p.niveles.some((n) => n.ambientes.some(coincide))) && (
        <p className="text-sm text-ink-soft">Ningún ambiente del cuadro coincide{q ? ` con «${q}»` : ""}{tipoSel ? ` (tipo ${tipoSel})` : ""}.</p>
      )}
      <p className="text-xs text-ink-soft">
        Fuente: {aforo.archivo}
        {fecha ? ` · cálculo del ${formatoFecha(fecha)}` : ""}
        {aforo.cargado ? ` · cargado en la app el ${formatoFecha(aforo.cargado.slice(0, 10))}` : ""}
        {aforo.actualizado ? ` · aforos y tipos de ambiente actualizados con ${aforo.actualizado.archivo} el ${formatoFecha(aforo.actualizado.fecha)}${aforo.actualizado.cambios.length ? ` (${aforo.actualizado.cambios.join("; ")})` : ""}` : ""}. El total del campus es la suma de los
        totales de cada pabellón del cuadro.
      </p>
    </section>
  );
}

/* ───────── Aforo: ocupación por horario y hojas de evacuación ───────── */

const ORDINALES: Record<string, number> = { PRIMER: 1, PRIMERO: 1, SEGUNDO: 2, TERCER: 3, TERCERO: 3, CUARTO: 4, QUINTO: 5, SEXTO: 6, SEPTIMO: 7, SETIMO: 7, OCTAVO: 8, NOVENO: 9, DECIMO: 10 };
/** «A|3», «B|-1»: clave de pabellón y piso común al cuadro de aforos, el inventario, el plano y los horarios. */
function clavePiso(pab: string, piso: string): string {
  const P = sinTildes(pab).toUpperCase();
  const letra = /(?:PABELLON|PAB\.?)\s*([A-C])\b/.exec(P)?.[1] ?? (/^\s*([A-C])\s*$/.exec(P)?.[1] ?? "");
  const t = sinTildes(piso).toUpperCase();
  const n = Number(/(\d+)/.exec(t)?.[1] ?? NaN);
  let k: number | null = null;
  if (/SEMISOTANO/.test(t)) k = 0;
  else if (/SOTANO/.test(t)) k = -(Number.isNaN(n) ? 1 : n);
  else if (/AZOTEA|TECHO/.test(t)) k = 99;
  else if (!Number.isNaN(n)) k = n;
  else for (const [w, v] of Object.entries(ORDINALES)) if (new RegExp(`\\b${w}\\b`).test(t)) k = v;
  return k === null ? "" : `${letra}|${k}`;
}

type Clase = { ambiente: string; dia: number; ini: number; fin: number; alumnos: number; clave: string };
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
/** Hora como fracción del día: «07:30», 0.3125 (Excel), una fecha o «7:30 a. m.». */
function horaDe(v: unknown): number | null {
  if (v instanceof Date) return v.getUTCHours() + v.getUTCMinutes() / 60;
  if (typeof v === "number" && v >= 0 && v < 1) return v * 24;
  if (typeof v === "number" && v >= 1 && v <= 24) return v;
  const m = /(\d{1,2})[:.h](\d{2})\s*(a\.?\s*m|p\.?\s*m)?/i.exec(String(v ?? ""));
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3] && /p/i.test(m[3]) && h < 12) h += 12;
  return h + Number(m[2]) / 60;
}
/** Lee un Excel de horarios de clase (aula, día, hora de inicio y fin o «07:00 - 08:30», matriculados). */
function clasesDeTablas(tablas: { nombre: string; filas: unknown[][] }[], aforo: Aforo): { clases: Clase[]; leidas: number; omitidas: number } {
  const amb = new Map<string, string>(); // ambiente normalizado → clave de piso
  for (const p of aforo.pabellones) for (const n of p.niveles) for (const a of n.ambientes) amb.set(compacto(a.ambiente), clavePiso(p.nombre, n.nombre));
  const clases: Clase[] = [];
  let leidas = 0;
  let omitidas = 0;
  for (const t of tablas) {
    const iEnc = t.filas.slice(0, 15).findIndex((f) => f.some((c) => /AULA|AMBIENTE|SALON/i.test(sinTildes(String(c ?? "")))));
    if (iEnc < 0) continue;
    const enc = t.filas[iEnc].map((c) => sinTildes(String(c ?? "")).toUpperCase());
    const col = (re: RegExp, no?: RegExp) => enc.findIndex((h) => re.test(h) && !(no && no.test(h)));
    const cAmb = col(/AULA|AMBIENTE|SALON/);
    const cDia = col(/\bDIA\b|^DIA/);
    const cIni = col(/INICIO|DESDE|H\.?\s*INI/);
    const cFin = col(/\bFIN\b|HASTA|H\.?\s*FIN|TERMINO/);
    const cHor = col(/HORARIO|^HORA$/);
    let cAl = col(/MATRIC|INSCRIT|ALUMNOS|ESTUDIANTES/);
    if (cAl < 0) cAl = col(/VACANTE|CAPACIDAD|CUPO/);
    if (cAmb < 0 || cDia < 0 || cAl < 0 || (cHor < 0 && (cIni < 0 || cFin < 0))) continue;
    for (const f of t.filas.slice(iEnc + 1)) {
      const ambiente = String(f[cAmb] ?? "").trim();
      if (!ambiente) continue;
      leidas++;
      const d = sinTildes(String(f[cDia] ?? "")).toUpperCase().slice(0, 2);
      const dia = ["LU", "MA", "MI", "JU", "VI", "SA", "DO"].indexOf(d);
      let ini = cIni >= 0 ? horaDe(f[cIni]) : null;
      let fin = cFin >= 0 ? horaDe(f[cFin]) : null;
      if ((ini === null || fin === null) && cHor >= 0) {
        const [a, b] = String(f[cHor] ?? "").split(/\s*[-–a]\s+|\s*-\s*/);
        ini = horaDe(a);
        fin = horaDe(b);
      }
      const alumnos = Number(String(f[cAl] ?? "").replace(",", "."));
      // Piso: el del cuadro de aforos (mismo nombre) o, si no, el número del aula (A-301 → pabellón A, piso 3).
      const k = compacto(ambiente);
      let clave = amb.get(k) ?? [...amb].find(([n]) => n.length >= 3 && (n.endsWith(k) || k.endsWith(n)))?.[1] ?? "";
      if (!clave) {
        const m = /([A-C])?\W*(\d)(\d{2})\b/.exec(sinTildes(ambiente).toUpperCase());
        if (m) clave = `${m[1] ?? ""}|${m[2]}`;
      }
      if (dia < 0 || ini === null || fin === null || fin <= ini || !(alumnos > 0) || !clave) {
        omitidas++;
        continue;
      }
      clases.push({ ambiente, dia, ini, fin, alumnos, clave });
    }
  }
  return { clases, leidas, omitidas };
}

/** Ocupación estimada por piso y hora (según los horarios de clase) frente al aforo del cuadro. */
function OcupacionHorarios({ aforo }: { aforo: Aforo }) {
  const [res, setRes] = useState<{ archivo: string; clases: Clase[]; leidas: number; omitidas: number } | null>(null);
  const [msg, setMsg] = useState("");
  const [piso, setPiso] = useState("");
  const pisos = useMemo(() => {
    const m = new Map<string, { nombre: string; aforo: number; ambientes: Map<string, number> }>();
    for (const p of aforo.pabellones) for (const n of p.niveles) {
      const k = clavePiso(p.nombre, n.nombre);
      if (!k) continue;
      const x = m.get(k) ?? { nombre: `${p.nombre} · ${n.nombre}`, aforo: 0, ambientes: new Map<string, number>() };
      x.aforo += n.subtotal ?? 0;
      for (const a of n.ambientes) if (a.aforo !== null && !a.de) x.ambientes.set(compacto(a.ambiente), a.aforo);
      m.set(k, x);
    }
    return m;
  }, [aforo]);
  async function leer(f: File) {
    setMsg("Leyendo horarios…");
    try {
      const r = clasesDeTablas(await tablasDeArchivo(f), aforo);
      if (!r.clases.length) {
        setMsg("No se encontraron clases: hacen falta columnas de aula, día, hora (inicio y fin u «07:00 - 08:30») y matriculados.");
        return;
      }
      setRes({ archivo: f.name, ...r });
      setMsg("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo leer el archivo");
    }
  }
  const HORAS = Array.from({ length: 16 }, (_, i) => 7 + i);
  const matriz = useMemo(() => {
    const m = new Map<string, number[][]>(); // piso → [día][hora]
    for (const c of res?.clases ?? []) {
      const x = m.get(c.clave) ?? Array.from({ length: 7 }, () => HORAS.map(() => 0));
      HORAS.forEach((h, i) => {
        if (c.ini < h + 1 && c.fin > h) x[c.dia][i] += c.alumnos;
      });
      m.set(c.clave, x);
    }
    return m;
  }, [res]); // eslint-disable-line react-hooks/exhaustive-deps
  const resumen = [...matriz].map(([k, x]) => {
    let pico = 0;
    let cuando = "";
    x.forEach((fila, d) => fila.forEach((v, i) => {
      if (v > pico) [pico, cuando] = [v, `${DIAS[d]} ${HORAS[i]}:00`];
    }));
    const af = pisos.get(k)?.aforo ?? 0;
    return { k, nombre: pisos.get(k)?.nombre ?? `Pab. ${k.split("|")[0] || "?"} · piso ${k.split("|")[1]}`, aforo: af, pico, cuando };
  }).sort((a, b) => (b.aforo ? b.pico / b.aforo : 0) - (a.aforo ? a.pico / a.aforo : 0));
  // Aulas con más matriculados que su aforo.
  const excedidas = (res?.clases ?? []).flatMap((c) => {
    const m = pisos.get(c.clave)?.ambientes;
    const k = compacto(c.ambiente);
    const a = m?.get(k) ?? (m ? [...m].find(([n]) => n.length >= 3 && (n.endsWith(k) || k.endsWith(n)))?.[1] : undefined);
    return a && c.alumnos > a ? [{ ...c, aforo: a }] : [];
  });
  const sel = matriz.get(piso);
  const afSel = pisos.get(piso)?.aforo ?? 0;
  return (
    <div className={`${TARJETA} p-4 space-y-3`}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">Ocupación por horario de clases</h3>
        <label className={`${BOTON} cursor-pointer`}>
          {res ? "Cargar otro horario…" : "Cargar horarios (Excel)…"}
          <input type="file" accept=".xlsx,.xlsm,.xls,.ods,.csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f); e.target.value = ""; }} />
        </label>
        {msg && <span className="text-sm text-ink-soft">{msg}</span>}
      </div>
      {!res ? (
        <p className="text-sm text-ink-soft">Sube el Excel de horarios (aula, día, hora de inicio y fin, matriculados): se suma cuántas personas hay en cada piso por hora y se compara con el aforo. El archivo se lee en tu navegador y no se guarda.</p>
      ) : (
        <>
          <p className="text-xs text-ink-soft">{res.archivo}: {res.clases.length} clases leídas{res.omitidas ? ` · ${res.omitidas} filas sin día, hora, matriculados o piso reconocible` : ""}. Solo cuenta alumnos en clase (no docentes ni personal).</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-soft border-b border-line"><tr><th className="text-left py-1">Piso</th><th className="text-right">Aforo</th><th className="text-right">Pico</th><th className="text-left pl-3">Cuándo</th><th className="text-right">% del aforo</th><th /></tr></thead>
              <tbody>
                {resumen.map((r) => {
                  const pct = r.aforo ? Math.round((r.pico / r.aforo) * 100) : null;
                  return (
                    <tr key={r.k} className="border-b border-line last:border-b-0">
                      <td className="py-1">{r.nombre}</td>
                      <td className="text-right tabular-nums">{fmtN(r.aforo || null)}</td>
                      <td className="text-right tabular-nums font-semibold">{fmtN(r.pico)}</td>
                      <td className="pl-3 text-xs">{r.cuando}</td>
                      <td className={`text-right tabular-nums font-semibold ${pct === null ? "" : pct > 100 ? "text-danger" : pct >= 85 ? "text-aviso" : "text-teal"}`}>{pct === null ? "—" : `${pct} %`}</td>
                      <td className="text-right"><button type="button" className="text-xs underline" onClick={() => setPiso(piso === r.k ? "" : r.k)}>{piso === r.k ? "Ocultar" : "Por hora"}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {sel && (
            <div className="overflow-x-auto">
              <table className="text-[11px] tabular-nums">
                <thead><tr><th /> {HORAS.map((h) => <th key={h} className="px-1 font-normal text-ink-soft">{h}h</th>)}</tr></thead>
                <tbody>
                  {sel.map((fila, d) => fila.some((v) => v) && (
                    <tr key={d}>
                      <td className="pr-2 font-medium">{DIAS[d]}</td>
                      {fila.map((v, i) => {
                        const r = afSel ? v / afSel : 0;
                        return <td key={i} className={`px-1 text-center ${v === 0 ? "text-ink-soft" : r > 1 ? "bg-danger text-white" : r >= 0.85 ? "bg-aviso-soft" : "bg-teal-soft"}`}>{v || "·"}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {excedidas.length > 0 && (
            <div className="text-sm">
              <p className="font-medium text-danger">{excedidas.length} clase(s) con más matriculados que el aforo del aula</p>
              <ul className="text-xs list-disc pl-5">{excedidas.slice(0, 20).map((c, i) => <li key={i}>{c.ambiente} · {DIAS[c.dia]} {Math.floor(c.ini)}:{String(Math.round((c.ini % 1) * 60)).padStart(2, "0")} · {c.alumnos} matriculados / aforo {c.aforo}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Hoja de evacuación imprimible por piso: aforo, ambientes, extintores y luces del inventario, y lo del plano de seguridad. */
function HojasEvacuacion({ aforo, equipos }: { aforo: Aforo; equipos: Equipo[] }) {
  const niveles = aforo.pabellones.flatMap((p) => p.niveles.map((n) => ({ p, n, k: clavePiso(p.nombre, n.nombre) })));
  const [elegido, setElegido] = useState("");
  async function imprimir(lista: typeof niveles) {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write("<p style='font-family:Arial'>Preparando…</p>");
    // Plano de seguridad (si se cargó y el usuario puede verlo): elementos por nivel.
    let plano: { bloques: { tipo: string | null; bloque: string; porNivel: Record<string, number> }[]; mapa?: Record<string, string> } | null = null;
    try {
      const r = await fetch("/api/gestion/seguridad", { cache: "no-cache" });
      if (r.ok) plano = (await r.json())?.data?.plano?.datos ?? null;
    } catch {
      /* sin plano */
    }
    const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    const hojas = lista.map(({ p, n, k }) => {
      const eqs = equipos.filter((e) => clavePiso(e.pabellon ?? "", e.piso ?? "") === k);
      const cuenta = (re: RegExp) => eqs.filter((e) => re.test(sinTildes(`${e.sistema} ${e.tipo ?? ""} ${e.nombre}`).toUpperCase()));
      const ext = cuenta(/EXTINT/);
      const luces = cuenta(/LUZ.{0,4}EMERG|LUCES DE EMERG/);
      const tipos = new Map<string, number>();
      for (const b of plano?.bloques ?? []) {
        const t = plano?.mapa?.[b.bloque] === "No es de seguridad" ? null : plano?.mapa?.[b.bloque] || b.tipo;
        if (!t) continue;
        for (const [niv, c] of Object.entries(b.porNivel)) {
          const m = /Pab\. ([A-C]) · (.+)$/.exec(niv);
          if ((m ? clavePiso(m[1], m[2]) : clavePiso("", niv)) === k || (m === null && clavePiso("", niv) === `|${k.split("|")[1]}`)) tipos.set(t, (tipos.get(t) ?? 0) + c);
        }
      }
      const amb = n.ambientes.filter((a) => !a.de);
      return `<section><h1>Hoja de evacuación · ${esc(p.nombre)} · ${esc(n.nombre)}</h1>
<div class="k"><div><b>${fmtN(n.subtotal)}</b><span>aforo del piso</span></div><div><b>${ext.length}</b><span>extintores (inventario)</span></div>
<div><b>${luces.length}</b><span>luces de emergencia (inventario)</span></div><div><b>${amb.length}</b><span>ambientes</span></div></div>
${tipos.size ? `<h2>Señalización y equipos del plano de seguridad</h2><table>${[...tipos].map(([t, c]) => `<tr><td>${esc(t)}</td><td class="n">${c}</td></tr>`).join("")}</table>` : ""}
<h2>Ambientes y aforo</h2><table class="c"><tr><th>Ambiente</th><th class="n">Aforo</th><th>Revisado (personas evacuadas)</th></tr>${amb.map((a) => `<tr><td>${esc(a.ambiente)}</td><td class="n">${fmtN(a.aforo)}</td><td></td></tr>`).join("")}</table>
${ext.length ? `<h2>Extintores</h2><p class="s">${ext.map((e) => `${esc(e.codigo)} (${esc(e.ubicacion)})`).join(" · ")}</p>` : ""}
<h2>En caso de emergencia</h2><ol><li>Mantén la calma y suspende la actividad.</li><li>Sigue las flechas de ruta de evacuación hacia la salida más cercana. No uses ascensores.</li>
<li>El brigadista del piso verifica que los ambientes queden vacíos y marca la columna «Revisado».</li><li>Dirígete al punto de reunión y espera indicaciones.</li></ol>
<p class="f">Brigadista del piso: ______________________ · Fecha: ____/____/______ · Generado el ${esc(formatoFecha(hoyISO()))}</p></section>`;
    });
    w.document.open();
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hojas de evacuación</title>
<style>body{font:12px Arial,sans-serif;margin:16px;color:#111}section{page-break-after:always}h1{font-size:17px;border-bottom:3px solid #0a7d3b;padding-bottom:4px}
h2{font-size:13px;margin:14px 0 4px}.k{display:flex;gap:10px}.k div{flex:1;border:1px solid #bbb;padding:6px;text-align:center}.k b{display:block;font-size:20px}.k span{font-size:10px;color:#555}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:3px 6px;text-align:left}.n{text-align:right;width:60px}.c td:last-child{width:40%}.s{font-size:10px}.f{margin-top:18px;font-size:11px}
button{margin-bottom:10px;padding:6px 12px}@media print{button{display:none}}</style></head><body><button onclick="print()">Imprimir / Guardar PDF</button>${hojas.join("")}</body></html>`);
    w.document.close();
  }
  return (
    <div className={`${TARJETA} p-4 flex flex-wrap items-center gap-3`}>
      <h3 className="font-semibold">Hojas de evacuación por piso</h3>
      <select value={elegido} onChange={(e) => setElegido(e.target.value)} className="border border-line-strong rounded-md px-2 py-1.5 text-sm">
        <option value="">Todos los pisos</option>
        {niveles.map((x, i) => <option key={i} value={String(i)}>{x.p.nombre} · {x.n.nombre}</option>)}
      </select>
      <button type="button" className={BOTON} onClick={() => void imprimir(elegido ? [niveles[Number(elegido)]] : niveles)}>Imprimir</button>
      <span className="text-xs text-ink-soft">Aforo del cuadro, extintores y luces de emergencia del inventario, y la señalización del plano de seguridad (si se cargó).</span>
    </div>
  );
}

