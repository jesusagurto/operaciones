"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMe, resetMe, borrarDatosSinConexion, activarCarpetaAlPrimerClic } from "@/lib/client";
import { rutaUltimaLista, ALERTAS, ALERTAS_POR_DEFECTO, type AvisoItem } from "@/components/lista/filtrosLista";
import { ALERTA_PRESUPUESTO, AVISO_CONTRATO_DIAS, AVISO_RENOVACION_ITSE_DIAS, estadoObligacion, estadoIncidencia, type CtObligacion, type CtIncidencia, MODULOS, MODULOS_GESTION, proximoPreventivo, type ObservacionItse, type Preventivo } from "@/lib/gestion";
import { diasEntre, formatoFecha, formatoSoles, nombreCampus } from "@/lib/shared";

const LINKS = [
  { href: "/dashboard", label: "Panel" },
  { href: "/correctivos", label: "Correctivos" },
  { href: "/materiales", label: "Materiales" },
  { href: "/inventario", label: "Inventario" },
];

export default function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  // La carpeta de «Guardar en carpeta» / OneDrive queda activa desde el primer clic de la visita.
  useEffect(() => {
    if (me) activarCarpetaAlPrimerClic();
  }, [me]);
  // La pestaña "Correctivos" vuelve a la lista tal como la dejaste (filtros, búsqueda, orden y página),
  // no a la lista vacía. Se lee al cambiar de página, en el navegador (la guarda la propia lista).
  const [hrefLista, setHrefLista] = useState("/correctivos");
  // ¿La lista abierta es la de preventivos (/correctivos?ambito=pre)? Entonces la pestaña activa es «Preventivos».
  const [ambitoPre, setAmbitoPre] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHrefLista(rutaUltimaLista());
    setAmbitoPre(new URLSearchParams(window.location.search).get("ambito") === "pre");
  }, [pathname]);
  // "Gestión" (garantías, agenda, presupuesto, preventivos, reportes, informe) es una sola pestaña: lleva a la
  // primera de esas páginas a la que el usuario tiene acceso; dentro, cada una tiene su propia pestaña.
  const gestion = MODULOS_GESTION.find((m) => me?.rol === "admin" || !me?.paginas || me.paginas.includes(m.href));
  // «Preventivos» (plan por equipo) tiene su propia pestaña, justo después de Correctivos.
  const plan = MODULOS.find((m) => m.clave === "plan")!;
  const verPlan = me?.rol === "admin" || !me?.paginas || me.paginas.includes(plan.href);
  const conGestion = (l: { href: string; label: string }[]) => {
    const i = l.findIndex((x) => x.label === "Correctivos");
    // Preventivos se ve si puede entrar a la lista de tickets (pestaña Preventivos) o al plan por equipo.
    const verPrev = verPlan || me?.rol === "admin" || !me?.paginas || me.paginas.includes("/correctivos");
    const conPlan = !verPrev ? l : i >= 0 ? [...l.slice(0, i + 1), { href: plan.href, label: "Preventivos" }, ...l.slice(i + 1)] : [...l, { href: plan.href, label: "Preventivos" }];
    return gestion ? [...conPlan, { href: gestion.href, label: "Gestión" }] : conPlan;
  };
  const links =
    me?.rol === "admin"
      ? conGestion([
          ...LINKS,
          // Proveedores es común a todos los campus: solo lo ve quien administra todos.
        ])
      : conGestion(LINKS.filter((l) => !me?.paginas || me.paginas.includes(l.href)));
  // Correctivos y Preventivos usan la misma lista (cada uno con sus tickets): cada pestaña vuelve a su última vista.
  const ultimaEsPre = /[?&]ambito=pre(&|$)/.test(hrefLista);
  const verLista = me?.rol === "admin" || !me?.paginas || me.paginas.includes("/correctivos");
  const destino = (href: string) =>
    href === "/correctivos" ? (ultimaEsPre ? "/correctivos" : hrefLista)
    // Quien no tiene acceso a la lista de tickets va directo al plan por equipo.
    : href === plan.href ? (!verLista ? plan.href : ultimaEsPre ? hrefLista : "/correctivos?ambito=pre")
    : href;
  const activa = (href: string) =>
    href === plan.href ? pathname.startsWith(plan.href) || (pathname === "/correctivos" && ambitoPre) || (pathname.startsWith("/correctivos/") && ultimaEsPre)
    : href === "/correctivos" ? pathname.startsWith("/correctivos") && !(pathname === "/correctivos" && ambitoPre) && !(pathname.startsWith("/correctivos/") && ultimaEsPre) : href.startsWith("/gestion") ? pathname.startsWith("/gestion") && !pathname.startsWith(plan.href) : pathname.startsWith(href);

  // La página de una pestaña se pide en cuanto el dedo toca la pantalla o el mouse se posa encima (antes
  // de soltar): al terminar el toque ya viene en camino y se abre casi al instante. Una vez por pestaña.
  const pedidas = useRef(new Set<string>());
  // Menú lateral: cerrado por defecto; se oculta solo al elegir una sección, al cambiar de página, con Esc
  // o con un clic fuera.
  const [menuAbierto, setMenuAbierto] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMenuAbierto(false);
  }, [pathname]);
  useEffect(() => {
    if (!menuAbierto) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuAbierto(false);
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [menuAbierto]);

  // Al volver a la pestaña tras más de 4 minutos, se «despierta» la base (Neon se apaga a los 5 min sin uso):
  // así el primer clic no espera el arranque. Es una sola consulta mínima, solo si estuvo oculta ese tiempo.
  useEffect(() => {
    let oculta = 0;
    const cambio = () => {
      if (document.visibilityState === "hidden") oculta = Date.now();
      else if (oculta && Date.now() - oculta > 4 * 60_000) void fetch("/api/auth/despertar", { cache: "no-store" }).catch(() => {});
    };
    document.addEventListener("visibilitychange", cambio);
    return () => document.removeEventListener("visibilitychange", cambio);
  }, []);
  const alApuntar = (href: string) => {
    // Solo al tocar o enfocar (no al pasar el mouse): cada precarga genera la página en una función de
    // Vercel y consume la cuota gratuita aunque la persona no llegue a abrirla.
    const precargar = () => {
      if (pedidas.current.has(href) || pathname === href.split("?")[0]) return;
      pedidas.current.add(href);
      router.prefetch(href);
    };
    return { onTouchStart: precargar, onFocus: precargar };
  };
  useEffect(() => {
    pedidas.current.clear(); // al cambiar de página los datos pueden haber cambiado
  }, [pathname]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    resetMe();
    await borrarDatosSinConexion();
    router.push("/login");
    router.refresh();
  }

  const actual = links.find((l) => activa(l.href));

  return (
    <>
    <header className="border-t-[3px] border-t-amber border-b border-line bg-white sm:bg-white/95 sm:backdrop-blur shadow-[0_1px_0_rgba(19,23,34,0.04),0_8px_20px_-14px_rgba(19,23,34,0.25)] sticky top-0 z-20">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 flex items-center justify-between h-14 sm:h-16">
        <div className="flex items-center gap-3 sm:gap-4 h-full min-w-0">
          {/* Menú lateral: se abre con este botón y se oculta solo al elegir una sección. */}
          <button
            type="button"
            onClick={() => setMenuAbierto(true)}
            aria-label="Abrir menú"
            aria-expanded={menuAbierto}
            aria-controls="menu-lateral"
            className="hidden sm:inline-flex items-center justify-center w-10 h-10 -ml-1 rounded-md text-ink hover:bg-concrete-dim"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            {/* En el celular el espacio es para el campus. */}
            <span className={`font-display font-bold text-xl sm:text-2xl tracking-tight leading-none ${me?.campus ? "hidden sm:inline" : ""}`}>
              CORRECTIVOS
            </span>
            {actual && (
              <span className="hidden md:inline text-sm text-ink-soft truncate">
                <span className="mx-1.5 text-line-strong">/</span>
                {actual.label}
              </span>
            )}
            <SelectorCampus />
          </div>
        </div>
        <div className="flex items-center gap-3">
          {me && (me.rol === "admin" || !me.paginas || me.paginas.includes("/correctivos")) && (
            <CampanaAlertas
              presupuesto={me.rol === "admin" || !me.paginas || me.paginas.includes("/gestion/presupuesto")}
              preventivos={me.rol === "admin" || !me.paginas || me.paginas.includes("/gestion/preventivos")}
              seguridad={me.rol === "admin" || !me.paginas || me.paginas.includes("/gestion/seguridad")}
              contratos={me.rol === "admin" || !me.paginas || me.paginas.includes("/gestion/contratos")}
            />
          )}
          <button type="button"
            onClick={logout}
            className="text-xs font-medium text-ink-soft hover:text-ink border border-line-strong rounded-md hover:bg-concrete-dim px-3 py-1.5 transition-colors"
          >
            Salir
          </button>
        </div>
      </div>

      {/* En el celular: barra de pestañas fija abajo, al alcance del pulgar (respeta la zona segura del iPhone). */}
      <nav className="nav-movil sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line flex pb-[env(safe-area-inset-bottom)]">
        {links.map((l) => {
          const active = activa(l.href);
          return (
            <Link
              key={l.href}
              href={destino(l.href)}
              {...alApuntar(destino(l.href))}
              className={`flex-1 min-w-0 flex flex-col items-center justify-center h-14 text-[11px] font-medium border-t-2 -mt-px ${
                active ? "text-amber-hover border-amber" : "text-ink-soft border-transparent"
              }`}
            >
              <span aria-hidden="true" className="mb-0.5"><IconoMenu href={l.href} /></span>
              <span className="truncate max-w-full px-1">{l.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
    {/* El menú va fuera del <header>: su desenfoque de fondo haría que «fixed» se ubique dentro de la barra. */}
      {/* ───── Menú lateral (computador y tablet) ───── */}
      <div
        className={`no-print hidden sm:block fixed inset-0 z-40 bg-ink/40 transition-opacity duration-200 ${
          menuAbierto ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onClick={() => setMenuAbierto(false)}
        aria-hidden="true"
      />
      <aside
        id="menu-lateral"
        aria-label="Menú principal"
        aria-hidden={!menuAbierto}
        inert={!menuAbierto}
        className={`no-print hidden sm:flex fixed inset-y-0 left-0 z-50 w-72 flex-col bg-white text-slate-ink border-r border-line shadow-2xl transition-[transform,visibility] duration-200 ease-out ${
          menuAbierto ? "translate-x-0 visible" : "-translate-x-full invisible"
        }`}
      >
        <div className="flex items-center justify-between h-16 px-5 border-b border-line border-t-[3px] border-t-amber">
          <span className="flex items-center gap-2">
            <span className="font-display font-bold text-lg tracking-tight text-ink">CORRECTIVOS</span>
          </span>
          <button
            type="button"
            onClick={() => setMenuAbierto(false)}
            aria-label="Cerrar menú"
            className="w-8 h-8 rounded-md inline-flex items-center justify-center text-ink-soft hover:text-ink hover:bg-concrete-dim"
          >
            ✕
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {links.map((l) => {
            const active = activa(l.href);
            const href = destino(l.href);
            return (
              <Link
                key={l.href}
                href={href}
                {...alApuntar(href)}
                // Al elegir una sección el menú se oculta solo.
                onClick={() => setMenuAbierto(false)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${
                  active ? "bg-danger-soft text-amber-hover font-semibold shadow-[inset_3px_0_0_var(--amber)]" : "text-slate-ink hover:bg-concrete-dim"
                }`}
              >
                <IconoMenu href={l.href} />
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line px-5 py-4 text-xs space-y-2">
          {me?.campus && <p className="text-ink-soft">{nombreCampus(me.campus)}</p>}
          <button
            type="button"
            onClick={logout}
            className="mt-1 w-full rounded-md border border-line-strong px-3 py-2 text-left text-ink-soft hover:bg-concrete-dim hover:text-ink"
          >
            Salir
          </button>
        </div>
      </aside>

    </>
  );
}

/** Íconos de línea del menú lateral. */
function IconoMenu({ href }: { href: string }) {
  const trazos: Record<string, ReactNode> = {
    "/dashboard": <><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></>,
    "/correctivos": <><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" /></>,
    "/materiales": <><path d="M21 8 12 3 3 8v8l9 5 9-5z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
    "/inventario": <><rect x="3" y="4" width="18" height="6" rx="1" /><rect x="3" y="14" width="18" height="6" rx="1" /><path d="M7 7h.01M7 17h.01" /></>,
    "/gestion/plan": <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /><path d="m9 15 2 2 4-4" /></>,
  };
  const t = trazos[href] ?? <><path d="M4 5h16v14H4z" /><path d="M4 9h16M9 9v10" /></>;
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 opacity-90">
      {t}
    </svg>
  );
}


// ───────── Campus (selector de la barra) ─────────

/**
 * Campus cuyos datos se ven. Quien puede ver varios elige aquí; al cambiar se recarga la página entera
 * (la lista, el panel y las copias sin conexión son del campus anterior). Con uno solo, es un rótulo.
 */
/** En la barra basta el nombre del campus, sin «UPC» («San Isidro»). */
const corto = (id: string) => nombreCampus(id).replace(/^UPC\s+/i, "");

function SelectorCampus() {
  const me = useMe();
  const [cambiando, setCambiando] = useState(false);
  if (!me?.campus) return null;
  const permitidos = me.campusPermitidos ?? [me.campus];
  const clase = "ml-1 w-auto max-w-[9rem] lg:max-w-[11rem] text-xs font-medium rounded-full border border-line-strong bg-white px-2 py-0.5 truncate";
  if (permitidos.length < 2) return <span className={`${clase} text-ink-soft`} title="Campus">{corto(me.campus)}</span>;
  async function cambiar(c: string) {
    setCambiando(true);
    const r = await fetch("/api/auth/campus", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campus: c }),
    }).catch(() => null);
    if (!r?.ok) {
      setCambiando(false);
      return;
    }
    await borrarDatosSinConexion(); // las copias guardadas para usar sin internet eran del otro campus
    window.location.reload();
  }
  return (
    <select
      aria-label="Campus"
      value={me.campus}
      disabled={cambiando}
      onChange={(e) => void cambiar(e.target.value)}
      className={`${clase} text-amber-hover border-amber/50 cursor-pointer disabled:opacity-60`}
    >
      {permitidos.map((c) => <option key={c} value={c}>{corto(c)}</option>)}
    </select>
  );
}

// ───────── Cambiar contraseña (botón de la barra) ─────────

const inputCls =
  "w-full border border-line rounded-md px-3 py-2 bg-white text-sm focus:outline-none focus:border-line-strong focus:ring-4 focus:ring-line/70";
const labelCls = "block text-xs font-medium text-ink-soft mb-1";

/** Botón y ventana para cambiar la propia contraseña (se muestra en la página Panel). */
export function CambiarContrasena() {
  const [abierto, setAbierto] = useState(false);
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const [enviando, setEnviando] = useState(false);

  function cerrar() {
    setAbierto(false);
    setActual("");
    setNueva("");
    setRepetir("");
    setError("");
    setOk(false);
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (nueva !== repetir) {
      setError("La confirmación no coincide con la nueva contraseña");
      return;
    }
    setEnviando(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actual, nueva }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error || "No se pudo cambiar la contraseña");
      } else {
        setOk(true);
        setActual("");
        setNueva("");
        setRepetir("");
      }
    } catch {
      setError("Error de conexión");
    }
    setEnviando(false);
  }

  return (
    <>
      <button type="button"
        onClick={() => setAbierto(true)}
        className="text-xs font-medium text-ink-soft hover:text-ink border border-line-strong rounded-md hover:bg-concrete-dim px-3 py-1.5 transition-colors"
      >
        Cambiar contraseña
      </button>

      {abierto && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center px-4"
          onClick={cerrar}
        >
          <form
            onSubmit={enviar}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-line rounded-lg shadow-xl p-6 w-full max-w-sm space-y-4"
          >
            <h2 className="font-display font-bold text-2xl tracking-tight">Cambiar contraseña</h2>

            {ok ? (
              <>
                <p className="text-sm bg-teal-soft border border-teal/30 px-3 py-2">
                  Contraseña actualizada. Úsala la próxima vez que ingreses.
                </p>
                <button
                  type="button"
                  onClick={cerrar}
                  className="w-full bg-slate-ink text-white rounded-md font-medium text-sm py-2.5 hover:bg-slate-hover transition-colors"
                >
                  Cerrar
                </button>
              </>
            ) : (
              <>
                <div>
                  <label className={labelCls}>Contraseña actual</label>
                  <input aria-label="Contraseña actual"
                    autoFocus
                    required
                    type="password"
                    autoComplete="current-password"
                    className={inputCls}
                    value={actual}
                    onChange={(e) => setActual(e.target.value)}
                  />
                </div>
                <div>
                  <label className={labelCls}>Nueva contraseña (mínimo 8)</label>
                  <input aria-label="Nueva contraseña (mínimo 8)"
                    required
                    type="password"
                    minLength={8}
                    autoComplete="new-password"
                    className={inputCls}
                    value={nueva}
                    onChange={(e) => setNueva(e.target.value)}
                  />
                </div>
                <div>
                  <label className={labelCls}>Repetir nueva contraseña</label>
                  <input aria-label="Repetir nueva contraseña"
                    required
                    type="password"
                    autoComplete="new-password"
                    className={inputCls}
                    value={repetir}
                    onChange={(e) => setRepetir(e.target.value)}
                  />
                </div>

                {error && (
                  <p className="text-sm text-danger bg-[var(--danger-soft)] border border-danger/30 px-3 py-2">
                    {error}
                  </p>
                )}

                <div className="flex gap-3">
                  <button
                    type="submit"
                    disabled={enviando}
                    className="flex-1 bg-slate-ink text-white rounded-md font-medium text-sm py-2.5 hover:bg-slate-hover transition-colors disabled:opacity-50"
                  >
                    {enviando ? "Guardando..." : "Guardar"}
                  </button>
                  <button
                    type="button"
                    onClick={cerrar}
                    className="border border-line-strong rounded-md px-4 text-sm font-medium hover:bg-concrete-dim transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
}

// ───────── Encabezado y ancho común de las páginas ─────────

/** Ancho y márgenes iguales en todas las páginas (en el celular deja sitio a la barra de abajo). */
export const CONTENEDOR = "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8";

/**
 * Encabezado de página, igual en toda la app: sección (con el campus), título, una línea de descripción y,
 * a la derecha, las acciones de la página.
 */
export function EncabezadoPagina({
  titulo,
  descripcion,
  seccion,
  acciones,
  extra,
}: {
  titulo: ReactNode;
  descripcion?: ReactNode;
  /** Texto pequeño sobre el título (por defecto, el campus). */
  seccion?: ReactNode;
  acciones?: ReactNode;
  /** Algo junto al título (p. ej. un contador). */
  extra?: ReactNode;
}) {
  const me = useMe();
  return (
    <header className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-line pb-5">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber mb-1.5">
          {seccion ?? (me?.campus ? nombreCampus(me.campus) : "Operaciones")}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="font-display font-bold text-3xl sm:text-[2.5rem] leading-none tracking-tight">{titulo}</h1>
          {extra && <span className="text-xs text-ink-soft">{extra}</span>}
        </div>
        {descripcion && <p className="mt-2 text-sm text-ink-soft max-w-3xl">{descripcion}</p>}
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </header>
  );
}

/**
 * Campana de la barra superior: todas las alertas de los tickets (montos que no coinciden, entregas vencidas,
 * cotizaciones por vencer, finalizados sin informe…), agrupadas por tipo y con su color. Usa las mismas
 * alertas elegidas en el Panel; «Montos que no coinciden» siempre se muestra. Se revisa al cambiar de página
 * y cada 2 minutos (con la pestaña a la vista); clic en un ticket para abrirlo.
 */
type AvisoPresupuesto = { cuenta: string; asignado: number; gastado: number; pct: number };
/** Aviso de mantenimiento o seguridad: un preventivo vencido o por vencer, o una observación ITSE con el plazo vencido. */
type AvisoGestion = { clave: string; texto: string; detalle: string; rojo: boolean; href: string };

// La barra superior se vuelve a montar en cada página: lo último que cargó la campana se guarda aquí (fuera
// del componente) para no repetir sus 4 consultas en cada cambio de página.
const memoCampana: { t: number; items: AvisoItem[] | null; cuentas: AvisoPresupuesto[]; gestion: AvisoGestion[] } = { t: 0, items: null, cuentas: [], gestion: [] };

function CampanaAlertas({ presupuesto, preventivos, seguridad, contratos }: { presupuesto: boolean; preventivos: boolean; seguridad: boolean; contratos: boolean }) {
  const pathname = usePathname();
  const [items, setItemsE] = useState<AvisoItem[] | null>(memoCampana.items);
  // Cuentas del presupuesto del año al 80 % o más (comprometido + ejecutado frente a lo asignado).
  const [cuentas, setCuentasE] = useState<AvisoPresupuesto[]>(memoCampana.cuentas);
  const [gestion, setGestionE] = useState<AvisoGestion[]>(memoCampana.gestion);
  const setItems = (v: AvisoItem[]) => { memoCampana.items = v; setItemsE(v); };
  const setCuentas = (v: AvisoPresupuesto[]) => { memoCampana.cuentas = v; setCuentasE(v); };
  const setGestion = (v: AvisoGestion[]) => { memoCampana.gestion = v; setGestionE(v); };
  const [abierta, setAbierta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const cargar = useCallback(async () => {
    // Tickets y avisos de gestión a la vez (antes eran 5 consultas una tras otra; ahora 2 en paralelo).
    const anioC = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" }).slice(0, 4);
    const mods = [preventivos && "preventivos", seguridad && "seguridad", contratos && "contratos", presupuesto && "presupuesto"].filter(Boolean);
    const [rAv, rCa] = await Promise.all([
      fetch("/api/correctivos/avisos", { cache: "no-cache" }).catch(() => null),
      mods.length ? fetch(`/api/gestion/campana?m=${mods.join(",")}&anio=${anioC}`, { cache: "no-cache" }).catch(() => null) : Promise.resolve(null),
    ]);
    const C = ((rCa?.ok ? await rCa.json().catch(() => null) : null) as { data?: Record<string, unknown> } | null)?.data ?? {};
    try {
      const r = rAv;
      if (!r?.ok) throw new Error("sin avisos");
      const j = (await r.json().catch(() => null)) as { data?: AvisoItem[] } | null;
      let activas: string[] = ALERTAS_POR_DEFECTO;
      try {
        const g = JSON.parse(localStorage.getItem("lista:avisos") ?? "null");
        if (Array.isArray(g)) activas = g.map(String);
      } catch {
        /* sin almacenamiento: las alertas por defecto */
      }
      setItems((j?.data ?? []).filter((a) => a.clave === "montos_distintos" || activas.includes(a.clave)));
    } catch {
      // sin conexión: se deja lo último que se vio
    }
    // Preventivos vencidos o que vencen en 15 días, y observaciones ITSE con el plazo vencido.
    const avisos: AvisoGestion[] = [];
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" });
    try {
      if (preventivos) {
        const j = ((C.preventivos ?? null) as { data?: { preventivos: { id: number; datos: Preventivo }[] } } | null);
        for (const { id, datos: p } of j?.data?.preventivos ?? []) {
          if (p.activo === false || !p.ultimo) continue; // sin fecha del último servicio: se ve en la página, no aquí
          const prox = proximoPreventivo(p);
          if (!prox) continue;
          const d = diasEntre(hoy, prox);
          if (d > 15) continue;
          avisos.push({
            clave: `p${id}`, texto: p.servicio, rojo: d < 0, href: "/gestion/preventivos",
            detalle: `${d < 0 ? `Vencido hace ${-d} día${d === -1 ? "" : "s"}` : `Vence en ${d} día${d === 1 ? "" : "s"}`} (${formatoFecha(prox)})${p.itse ? " · lo revisa la ITSE" : ""}${p.programado && p.programado >= hoy ? ` · programado ${formatoFecha(p.programado)}` : ""}`,
          });
        }
      }
      if (seguridad) {
        const j = ((C.seguridad ?? null) as {
          data?: { observaciones: { id: number; datos: ObservacionItse }[]; cert?: { numero: string; renovacion: string | null; caducidad: string | null } | null };
        } | null);
        // Certificado ITSE: aviso desde AVISO_RENOVACION_ITSE_DIAS antes de la fecha para pedir la renovación.
        const cert = j?.data?.cert;
        if (cert?.renovacion) {
          const dr = diasEntre(hoy, cert.renovacion);
          const dc = cert.caducidad ? diasEntre(hoy, cert.caducidad) : null;
          if (dr <= AVISO_RENOVACION_ITSE_DIAS) {
            avisos.push({
              clave: "cert-itse", texto: `Certificado ITSE N° ${cert.numero}`, rojo: dr <= 0, href: "/gestion/seguridad",
              detalle: dc !== null && dc < 0 ? `Vencido el ${formatoFecha(cert.caducidad)}`
                : dr <= 0 ? `Pedir la renovación ya · vence el ${formatoFecha(cert.caducidad)}`
                : `Pedir la renovación desde el ${formatoFecha(cert.renovacion)} (en ${dr} días)`,
            });
          }
        }
        for (const { id, datos: o } of j?.data?.observaciones ?? []) {
          if (o.estado === "Levantada" || !o.limite || o.limite >= hoy) continue;
          avisos.push({ clave: `o${id}`, texto: o.titulo, rojo: true, href: "/gestion/seguridad", detalle: `Observación ITSE: plazo vencido el ${formatoFecha(o.limite)}${o.responsable ? ` · ${o.responsable}` : ""}` });
        }
      }
      if (contratos) {
        // Contratos que vencen en AVISO_CONTRATO_DIAS días o ya vencieron (renovar, prorrogar con adenda o licitar).
        const j = ((C.contratos ?? null) as {
          data?: {
            contratos: { id: number; datos: { numero: string; proveedor: string; servicio: string; fin: string | null } }[];
            obligaciones?: { id: number; datos: CtObligacion }[];
            incidencias?: { id: number; datos: CtIncidencia }[];
          };
        } | null);
        const nombreContrato = new Map((j?.data?.contratos ?? []).map((x) => [x.id, x.datos.proveedor]));
        // Garantías y documentos por vencer o vencidos, y entregables atrasados.
        for (const { id, datos: o } of j?.data?.obligaciones ?? []) {
          const { estado, dias } = estadoObligacion(o, hoy);
          if (estado !== "vencida" && estado !== "por_vencer" && estado !== "atrasada") continue;
          if (dias !== null && dias < -180) continue;
          avisos.push({
            clave: `co${id}`, texto: `${o.nombre} · ${nombreContrato.get(o.contrato_id) ?? "contrato"}`, rojo: estado !== "por_vencer", href: "/gestion/contratos",
            detalle: estado === "atrasada" ? `Entregable atrasado: debía cumplirse el ${formatoFecha(o.vence)}`
              : estado === "vencida" ? `Venció el ${formatoFecha(o.vence)}: pedir la renovación al proveedor` : `Vence el ${formatoFecha(o.vence)} (en ${dias} días)`,
          });
        }
        // Incidencias abiertas cuyo plazo para subsanar ya pasó.
        const vencidas = (j?.data?.incidencias ?? []).filter((x) => estadoIncidencia(x.datos, hoy) === "vencida");
        if (vencidas.length) {
          avisos.push({
            clave: "ci", texto: `${vencidas.length} incidencia${vencidas.length === 1 ? "" : "s"} de contrato sin subsanar`, rojo: true, href: "/gestion/contratos",
            detalle: `Pasó el plazo para subsanar: evaluar la penalidad (${vencidas.slice(0, 2).map((x) => x.datos.sede).filter(Boolean).join(", ")})`,
          });
        }
        for (const { id, datos: c } of j?.data?.contratos ?? []) {
          if (!c.fin) continue;
          const d = diasEntre(hoy, c.fin);
          if (d > AVISO_CONTRATO_DIAS || d < -60) continue; // vencido hace más de 2 meses: ya no se avisa
          avisos.push({
            clave: `ct${id}`, texto: `Contrato ${c.numero || ""} · ${c.proveedor}`.replace("  ", " "), rojo: d <= 30, href: "/gestion/contratos",
            detalle: d < 0 ? `Venció el ${formatoFecha(c.fin)}` : `Vence el ${formatoFecha(c.fin)} (en ${d} día${d === 1 ? "" : "s"}) · ${c.servicio}`,
          });
        }
      }
      setGestion(avisos.sort((a, b) => Number(b.rojo) - Number(a.rojo)));
    } catch {
      // sin conexión: se deja lo último que se vio
    }
    if (!presupuesto) return;
    try {
      const j = (C.presupuesto ?? null) as {
        data?: { lineas: { datos: { cuenta: string; monto: number | null } }[]; gasto: { cuenta: string; comprometido: number; ejecutado: number }[] };
      } | null;
      const d = j?.data;
      if (!d) return;
      const clave = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const gastado = new Map<string, number>();
      for (const g of d.gasto) gastado.set(clave(g.cuenta), (gastado.get(clave(g.cuenta)) ?? 0) + g.comprometido + g.ejecutado);
      setCuentas(
        d.lineas
          .filter((l) => (l.datos.monto ?? 0) > 0)
          .map((l) => {
            const g = gastado.get(clave(l.datos.cuenta)) ?? 0;
            return { cuenta: l.datos.cuenta, asignado: l.datos.monto as number, gastado: g, pct: g / (l.datos.monto as number) };
          })
          .filter((c) => c.pct >= ALERTA_PRESUPUESTO)
          .sort((a, b) => b.pct - a.pct)
      );
    } catch {
      // sin presupuesto: la campana sigue con los tickets
    }
  }, [presupuesto, preventivos, seguridad, contratos]);
  // La campana se actualiza al abrir la app, cada 30 minutos con la pestaña visible y al volver a la pestaña
  // tras 30 minutos (así Neon puede apagarse entre consultas: se suspende tras 5 min sin uso) (no en cada cambio de página: cada consulta consume la cuota gratuita de Vercel).
  // Con ETag, si nada cambió el servidor responde «sin cambios» sin volver a enviar los datos.
  const cargarSiToca = useCallback(() => {
    if (document.visibilityState !== "visible" || Date.now() - memoCampana.t < 30 * 60_000) return;
    memoCampana.t = Date.now();
    void cargar();
  }, [cargar]);
  useEffect(() => {
    // Al cambiar de página se usa lo ya cargado (si tiene menos de 30 min); solo la primera vez se consulta.
    if (memoCampana.t && Date.now() - memoCampana.t < 30 * 60_000) return;
    memoCampana.t = Date.now();
    void cargar();
  }, [cargar]);
  useEffect(() => {
    setAbierta(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, [pathname]);
  useEffect(() => {
    const t = setInterval(cargarSiToca, 60_000);
    document.addEventListener("visibilitychange", cargarSiToca);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", cargarSiToca);
    };
  }, [cargarSiToca]);
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierta(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierta(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [abierta]);

  const lista = items ?? [];
  const tickets = new Set(lista.map((a) => a.id)).size + cuentas.length + gestion.length;
  const hayRojo = lista.some((a) => a.tono === "rojo") || cuentas.some((c) => c.pct >= 1) || gestion.some((g) => g.rojo);
  // Grupos en el orden de ALERTAS, con «Montos que no coinciden» primero.
  const orden = [...ALERTAS].sort((a, b) => (a.clave === "montos_distintos" ? -1 : b.clave === "montos_distintos" ? 1 : 0));
  const grupos = orden
    .map((a) => ({ ...a, items: lista.filter((x) => x.clave === a.clave) }))
    .filter((g) => g.items.length > 0);
  const POR_GRUPO = 5;
  const punto = (t: AvisoItem["tono"]) => (t === "rojo" ? "bg-danger" : t === "ambar" ? "bg-aviso" : "bg-line-strong");
  const textoAria = tickets ? `Alertas: ${tickets} ticket${tickets === 1 ? "" : "s"} con alertas` : "Alertas: ninguna";
  return (
    <div ref={caja} className="relative">
      <button
        type="button"
        onClick={() => {
          setAbierta((v) => !v);
          if (!abierta) void cargar();
        }}
        aria-label={textoAria}
        aria-expanded={abierta}
        title={textoAria}
        className={`relative inline-flex items-center justify-center w-9 h-9 rounded-md hover:bg-concrete-dim ${tickets ? (hayRojo ? "text-danger" : "text-aviso") : "text-ink-soft"}`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {tickets > 0 && (
          <span
            className={`absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-bold leading-[18px] text-center ${hayRojo ? "bg-danger" : "bg-aviso"}`}
          >
            {tickets > 99 ? "99+" : tickets}
          </span>
        )}
      </button>
      {abierta && (
        <div className="absolute right-0 mt-2 w-[26rem] max-w-[calc(100vw-1.5rem)] bg-white border border-line rounded-lg shadow-xl z-50 text-left">
          <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Alertas</p>
              <p className="text-xs text-ink-soft">
                {items === null ? "Revisando…" : tickets ? `${tickets} ticket${tickets === 1 ? "" : "s"} necesita${tickets === 1 ? "" : "n"} atención` : "Todo en orden"}
              </p>
            </div>
            <Link href="/dashboard" prefetch={false} onClick={() => setAbierta(false)} className="text-xs font-medium text-teal hover:underline shrink-0">
              Ver en el Panel →
            </Link>
          </div>
          {cuentas.length > 0 && (
            <section className="border-b border-line">
              <h4 className="px-4 pt-2.5 pb-1 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-ink-soft">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className={`w-2 h-2 rounded-full ${cuentas.some((c) => c.pct >= 1) ? "bg-danger" : "bg-aviso"}`} />
                  Presupuesto al {Math.round(ALERTA_PRESUPUESTO * 100)} % o más
                </span>
                <span className="tabular-nums normal-case tracking-normal">{cuentas.length}</span>
              </h4>
              <ul>
                {cuentas.slice(0, 5).map((c) => (
                  <li key={c.cuenta}>
                    <Link href="/gestion/presupuesto" prefetch={false} onClick={() => setAbierta(false)} className="block px-4 py-2 hover:bg-concrete-dim">
                      <p className="text-sm font-medium truncate">{c.cuenta}</p>
                      <div className="mt-1 h-1.5 rounded-full bg-concrete-dim overflow-hidden" aria-hidden="true">
                        <div className={`h-full ${c.pct >= 1 ? "bg-danger" : "bg-aviso"}`} style={{ width: `${Math.min(100, c.pct * 100)}%` }} />
                      </div>
                      <p className={`text-xs mt-0.5 ${c.pct >= 1 ? "text-danger" : "text-aviso"}`}>
                        {Math.round(c.pct * 100)} % usado · {formatoSoles(c.gastado)} de {formatoSoles(c.asignado)}
                        {c.pct >= 1 ? " · excedido" : ""}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {gestion.length > 0 && (
            <section className="border-b border-line">
              <h4 className="px-4 pt-2.5 pb-1 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-ink-soft">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className={`w-2 h-2 rounded-full ${gestion.some((g) => g.rojo) ? "bg-danger" : "bg-aviso"}`} />
                  Mantenimiento y seguridad
                </span>
                <span className="tabular-nums normal-case tracking-normal">{gestion.length}</span>
              </h4>
              <ul>
                {gestion.slice(0, 6).map((g) => (
                  <li key={g.clave}>
                    <Link href={g.href} prefetch={false} onClick={() => setAbierta(false)} className="block px-4 py-2 hover:bg-concrete-dim">
                      <p className="text-sm font-medium truncate">{g.texto}</p>
                      <p className={`text-xs mt-0.5 ${g.rojo ? "text-danger" : "text-aviso"}`}>{g.detalle}</p>
                    </Link>
                  </li>
                ))}
              </ul>
              {gestion.length > 6 && <p className="px-4 pb-2.5 text-xs text-ink-soft">y {gestion.length - 6} más en Preventivos y Seguridad</p>}
            </section>
          )}
          {items !== null && grupos.length === 0 && cuentas.length === 0 && gestion.length === 0 ? (
            <p className="px-4 py-4 text-sm text-ink-soft">No hay alertas pendientes en los tickets.</p>
          ) : (
            <div className="max-h-[65vh] overflow-y-auto">
              {grupos.map((g) => (
                <section key={g.clave} className="border-b border-line last:border-b-0">
                  <h4 className="px-4 pt-2.5 pb-1 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-ink-soft">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className={`w-2 h-2 rounded-full ${punto(g.items[0].tono)}`} />
                      {g.nombre}
                    </span>
                    <span className="tabular-nums normal-case tracking-normal">{g.items.length}</span>
                  </h4>
                  <ul>
                    {g.items.slice(0, POR_GRUPO).map((a) => (
                      <li key={`${g.clave}-${a.id}`}>
                        <Link href={`/correctivos/${a.id}`} prefetch={false} onClick={() => setAbierta(false)} className="block px-4 py-2 hover:bg-concrete-dim">
                          <p className="text-sm font-medium truncate">
                            {a.refer ? `Ref. ${a.refer}` : `Ticket ${a.id}`}
                            {a.n_oc ? ` · OC ${a.n_oc}` : ""}
                            <span className="font-normal text-ink-soft"> · {a.descripcion}</span>
                          </p>
                          <p className={`text-xs mt-0.5 ${a.tono === "rojo" ? "text-danger" : a.tono === "ambar" ? "text-aviso" : "text-ink-soft"}`}>
                            {a.titulo.replace(/^Los montos no coinciden: /, "")}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {g.items.length > POR_GRUPO && (
                    <Link href="/dashboard" prefetch={false} onClick={() => setAbierta(false)} className="block px-4 pb-2.5 text-xs text-teal hover:underline">
                      y {g.items.length - POR_GRUPO} más en el Panel
                    </Link>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Barra fina de progreso arriba al navegar: aparece apenas se hace clic en un enlace de la app y se
 * completa cuando la nueva página ya está en pantalla. Así nunca parece que el clic «no hizo nada».
 */
let cambiosSinRefrescar = false;
export function BarraNavegacion() {
  const pathname = usePathname();
  const router = useRouter();
  // Cualquier escritura (guardar, subir, borrar) marca que las páginas guardadas en memoria pueden estar
  // viejas: al llegar a la siguiente página se muestra al instante y se refresca en segundo plano.
  useEffect(() => {
    const w = window as typeof window & { __fetchMarcado?: boolean };
    if (w.__fetchMarcado) return;
    w.__fetchMarcado = true;
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const metodo = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (metodo !== "GET" && metodo !== "HEAD") {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (/^(\/|https?:\/\/[^/]*\/)api\//.test(url) && !/\/api\/auth\/(login|despertar)/.test(url)) cambiosSinRefrescar = true;
      }
      return original(input, init);
    };
  }, []);
  const [estado, setEstado] = useState<"quieta" | "cargando" | "fin">("quieta");
  const inicio = useRef(0);
  useEffect(() => {
    const clic = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/") || /\.[a-z0-9]{2,5}$/i.test(url.pathname)) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      inicio.current = Date.now();
      setEstado("cargando");
    };
    document.addEventListener("click", clic, true);
    return () => document.removeEventListener("click", clic, true);
  }, []);
  useEffect(() => {
    if (cambiosSinRefrescar) {
      cambiosSinRefrescar = false;
      router.refresh();
    }
    if (!inicio.current) return;
    inicio.current = 0;
    setEstado("fin"); // eslint-disable-line react-hooks/set-state-in-effect
    const t = setTimeout(() => setEstado("quieta"), 350);
    return () => clearTimeout(t);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (estado !== "cargando") return;
    const t = setTimeout(() => setEstado("quieta"), 15_000); // por si la navegación se cancela
    return () => clearTimeout(t);
  }, [estado]);
  if (estado === "quieta") return null;
  return (
    <div aria-hidden="true" className="fixed top-0 inset-x-0 z-[100] h-[3px] pointer-events-none no-print">
      <div
        className="h-full bg-amber shadow-[0_0_8px_rgba(208,17,45,0.6)]"
        style={{
          width: estado === "fin" ? "100%" : "85%",
          opacity: estado === "fin" ? 0 : 1,
          transition: estado === "fin" ? "width 150ms ease-out, opacity 300ms 150ms" : undefined,
          animation: estado === "cargando" ? "barra-nav 8s cubic-bezier(0.1, 0.7, 0.2, 1) forwards" : undefined,
        }}
      />
    </div>
  );
}

/** Pestañas de la sección Preventivos: la lista de tickets (mismo formato que Correctivos) y el plan por equipo. */
export function SubpestanasPreventivos({ actual }: { actual: "tickets" | "plan" }) {
  const me = useMe();
  const puede = (href: string) => me?.rol === "admin" || !me?.paginas || me.paginas.includes(href);
  const pestanas = (
    [
      { clave: "tickets", href: "/correctivos?ambito=pre", label: "Tickets de preventivos", permiso: "/correctivos" },
      { clave: "plan", href: "/gestion/plan", label: "Plan por equipo", permiso: "/gestion/plan" },
    ] as const
  ).filter((t) => t.clave === actual || puede(t.permiso));
  return (
    <nav aria-label="Preventivos" className="flex gap-1 border-b border-line mb-4 -mt-1">
      {pestanas.map((t) => (
        <Link
          key={t.clave}
          href={t.href}
          aria-current={t.clave === actual ? "page" : undefined}
          className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition-colors ${
            t.clave === actual ? "border-amber text-ink" : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
