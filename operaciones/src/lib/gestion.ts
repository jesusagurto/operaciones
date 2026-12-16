// Páginas de Gestión (Garantías, Agenda y contratistas, Presupuesto, Preventivos contratados, Reportes por QR
// e Informe mensual): tipos y cálculos que comparten el servidor (/api/gestion/[modulo]) y el navegador.
import { diasEntre, sumarMeses, toDateOnly } from "@/lib/shared";

/** Módulos de Gestión, en el orden del menú. Las rutas también figuran en PAGINAS (lib/shared.ts). */
export const MODULOS = [
  { clave: "garantias", href: "/gestion/garantias", label: "Garantías", icono: "🛡" },
  { clave: "agenda", href: "/gestion/agenda", label: "Agenda y contratistas", icono: "📅" },
  { clave: "presupuesto", href: "/gestion/presupuesto", label: "Presupuesto", icono: "💰" },
  { clave: "preventivos", href: "/gestion/preventivos", label: "Preventivos contratados", icono: "🔁" },
  { clave: "reportes", href: "/gestion/reportes", label: "Reportes por QR", icono: "📣" },
  { clave: "informe", href: "/gestion/informe", label: "Informe mensual", icono: "📝" },
  { clave: "planos", href: "/gestion/planos", label: "Planos", icono: "📐" },
  { clave: "tableros", href: "/gestion/tableros", label: "Tableros eléctricos", icono: "⚡" },
  { clave: "seguridad", href: "/gestion/seguridad", label: "Seguridad e ITSE", icono: "🧯" },
  { clave: "contratos", href: "/gestion/contratos", label: "Contratos", icono: "📄" },
  // Página propia en el menú principal («Preventivos»): no va entre las pestañas de Gestión.
  { clave: "plan", href: "/gestion/plan", label: "Preventivos por equipo", icono: "🗓", propia: true },
] as const;
/** Módulos que se muestran como pestañas de Gestión (los «propios» tienen su entrada en el menú). */
export const MODULOS_GESTION = MODULOS.filter((m) => !("propia" in m));
export type ClaveModulo = (typeof MODULOS)[number]["clave"];

/** Días antes del vencimiento en que algo pasa a "por vencer". */
export const DIAS_AVISO = 30;

export type Semaforo = "vencido" | "por_vencer" | "al_dia" | "sin_dato";
export function semaforo(fecha: string | null | undefined, hoy: string, aviso = DIAS_AVISO): Semaforo {
  const f = toDateOnly(fecha);
  if (!f) return "sin_dato";
  const d = diasEntre(hoy, f);
  return d < 0 ? "vencido" : d <= aviso ? "por_vencer" : "al_dia";
}
export const SEMAFORO_TEXTO: Record<Semaforo, string> = {
  vencido: "Vencido",
  por_vencer: "Por vencer",
  al_dia: "Al día",
  sin_dato: "Sin fecha",
};
export const SEMAFORO_COLOR: Record<Semaforo, string> = {
  vencido: "bg-danger-soft text-danger",
  por_vencer: "bg-aviso-soft text-aviso",
  al_dia: "bg-teal-soft text-teal",
  sin_dato: "bg-concrete-dim text-ink-soft",
};

/** Registro genérico de la tabla gestion_registros. */
export type Registro<T> = { id: number; datos: T; usuario: string | null; actualizado_en: string };

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Clave para comparar nombres (proveedores, cuentas): sin tildes, mayúsculas, espacios ni signos
 *  ("Frío S.A.C." = "FRIO SAC"). También sirve para buscar: `claveTexto(texto).includes(claveTexto(q))`. */
export const claveTexto = (s: string | null | undefined) =>
  sinTildes(String(s ?? "")).toUpperCase().replace(/[^A-Z0-9]+/g, "");

// ───────── Garantías ─────────

/** Lo que el servidor manda de cada ticket para calcular garantías y reclamos. */
export type TicketGestion = {
  id: number;
  refer: number | null;
  ticket: string | null;
  descripcion: string;
  lugar: string | null;
  proveedor: string | null;
  monto: number | null;
  estado: string;
  f_reg: string | null;
  f_inicio: string | null;
  f_fin: string | null;
  f_entrega: string | null;
  cuenta: string | null;
  area: string | null;
  sub_tipo_trab: string | null;
  garantia_meses: number | null;
  garantia_texto: string | null;
  /** Equipo del inventario enlazado al ticket. */
  codigo: string | null;
};

/** Ajuste manual de una garantía (meses que no venían en la cotización, nota y reclamo al proveedor). */
export type AjusteGarantia = {
  correctivo_id: number;
  meses?: number | null;
  nota?: string;
  reclamo?: { estado: (typeof ESTADOS_RECLAMO)[number]; fecha: string; nota?: string } | null;
};
export const ESTADOS_RECLAMO = ["Por reclamar", "Reclamado", "Atendido por el proveedor", "No procede"] as const;

export type Garantia = {
  t: TicketGestion;
  meses: number;
  desde: string;
  hasta: string;
  /** Días que faltan (negativo: ya venció). */
  dias: number;
  estado: Semaforo;
  fuente: "cotizacion" | "manual";
  ajuste: AjusteGarantia | null;
  /** Tickets abiertos después del trabajo, mientras la garantía regía, en el mismo equipo o ambiente. */
  posibles: TicketGestion[];
};

/** Códigos de ambiente que cita un texto ("A-301", "aula 301 B" → A301 / B301). */
export function ambientesDe(texto: string): Set<string> {
  const t = sinTildes(texto).toUpperCase();
  const r = new Set<string>();
  for (const m of t.matchAll(/(?<![A-Z0-9])([AB])\s*-?\s*(\d{3})(?!\d)/g)) r.add(m[1] + m[2]);
  for (const m of t.matchAll(/(?<!\d)(\d{3})\s*-?\s*([AB])(?![A-Z0-9])/g)) r.add(m[2] + m[1]);
  return r;
}

/** ¿El ticket `b` puede ser una falla del mismo trabajo `a` (mismo equipo, o mismo ambiente y especialidad)? */
export function mismoTrabajo(a: TicketGestion, b: TicketGestion): boolean {
  if (a.id === b.id) return false;
  if (a.codigo && b.codigo) return a.codigo === b.codigo;
  const amb = ambientesDe(`${a.descripcion} ${a.lugar ?? ""}`);
  if (amb.size === 0) return false;
  const otros = ambientesDe(`${b.descripcion} ${b.lugar ?? ""}`);
  if (![...amb].some((x) => otros.has(x))) return false;
  return !a.sub_tipo_trab || !b.sub_tipo_trab || a.sub_tipo_trab === b.sub_tipo_trab;
}

export function calcularGarantias(tickets: TicketGestion[], ajustes: AjusteGarantia[], hoy: string): Garantia[] {
  const porId = new Map(ajustes.map((a) => [a.correctivo_id, a]));
  const out: Garantia[] = [];
  for (const t of tickets) {
    const aj = porId.get(t.id) ?? null;
    const meses = aj?.meses ?? t.garantia_meses;
    const desde = toDateOnly(t.f_fin);
    if (!meses || meses <= 0 || !desde) continue;
    const hasta = sumarMeses(desde, meses);
    const posibles = tickets.filter((b) => {
      const f = toDateOnly(b.f_reg);
      return !!f && f > desde && f <= hasta && mismoTrabajo(t, b);
    });
    out.push({
      t, meses, desde, hasta, dias: diasEntre(hoy, hasta), estado: semaforo(hasta, hoy),
      fuente: aj?.meses ? "manual" : "cotizacion", ajuste: aj, posibles,
    });
  }
  return out.sort((a, b) => a.hasta.localeCompare(b.hasta));
}

// ───────── Agenda y contratistas ─────────

export const RIESGOS = ["Trabajo en altura", "Trabajo en caliente", "Riesgo eléctrico", "Espacio confinado"] as const;
const PALABRAS_RIESGO: [string, RegExp][] = [
  ["Trabajo en altura", /\b(ALTURA|TECHO|AZOTEA|FACHADA|ANDAMIO|ESCALERA|CUBIERTA|TECHADO|CANALETA|LUMINARIAS? ALTAS?|FALSO CIELO|DRYWALL EN TECHO|VIDRIOS? EXTERIOR)/],
  ["Trabajo en caliente", /\b(SOLDA|CORTE CON|ESMERIL|AMOLAD|OXICORTE|DISCO DE CORTE)/],
  ["Riesgo eléctrico", /\b(TABLERO|ELECTRIC|SUBESTACION|CABLEADO|TENSION|INTERRUPTOR|LLAVE TERMICA|POZO A TIERRA|GRUPO ELECTROGENO|UPS)/],
  ["Espacio confinado", /\b(CISTERNA|TANQUE|BUZON|POZO|CAMARA DE BOMBEO|SOTANO TECNICO|DUCTO)/],
];
/** Riesgos que sugiere la descripción del trabajo (la persona los confirma). */
export function riesgosSugeridos(texto: string): string[] {
  const t = sinTildes(texto).toUpperCase();
  return PALABRAS_RIESGO.filter(([, re]) => re.test(t)).map(([r]) => r);
}

export const ESTADOS_PERMISO = ["Pendiente", "Emitido", "No aplica"] as const;
export type Permiso = {
  correctivo_id: number;
  riesgos: string[];
  estado: (typeof ESTADOS_PERMISO)[number];
  numero?: string;
  nota?: string;
};

export const DOCUMENTOS_CONTRATISTA = [
  "SCTR salud",
  "SCTR pensión",
  "Póliza de responsabilidad civil",
  "Seguro Vida Ley",
  "Plan de seguridad (IPERC)",
  "Otro",
] as const;
/** Documentos sin los que el contratista no debería entrar a trabajar. */
export const DOCUMENTOS_OBLIGATORIOS = ["SCTR salud", "SCTR pensión"];

export type DocContratista = { tipo: string; vence: string | null; enlace?: string };
export type Contratista = {
  proveedor: string;
  documentos: DocContratista[];
  personal: { nombre: string; cargo?: string }[];
  contacto?: string;
  notas?: string;
};

/** Avisos de la documentación de un contratista a la fecha `hoy`. */
export function alertasContratista(c: Contratista | null | undefined, hoy: string): { texto: string; grave: boolean }[] {
  const out: { texto: string; grave: boolean }[] = [];
  if (!c) return [{ texto: "Sin documentación registrada (SCTR)", grave: true }];
  for (const tipo of DOCUMENTOS_OBLIGATORIOS) {
    if (!c.documentos.some((d) => d.tipo === tipo)) out.push({ texto: `Falta ${tipo}`, grave: true });
  }
  for (const d of c.documentos) {
    const s = semaforo(d.vence, hoy);
    if (s === "vencido") out.push({ texto: `${d.tipo} vencido (${d.vence})`, grave: true });
    else if (s === "por_vencer") out.push({ texto: `${d.tipo} vence en ${diasEntre(hoy, d.vence!)} días`, grave: false });
  }
  if (c.personal.length === 0) out.push({ texto: "Sin personal autorizado registrado", grave: false });
  return out;
}

/** Fechas en que el ticket está en obra: de inicio a fin (o a la fecha de entrega de la OC). */
export function rangoTrabajo(t: TicketGestion): { desde: string; hasta: string } | null {
  const ini = toDateOnly(t.f_inicio) || null;
  const fin = toDateOnly(t.f_fin) || toDateOnly(t.f_entrega) || ini;
  if (!ini && !fin) return null;
  const desde = (ini || fin)!;
  const hasta = fin && fin >= desde ? fin : desde;
  return { desde, hasta };
}

// ───────── Presupuesto ─────────

export type LineaPresupuesto = { anio: number; cuenta: string; monto: number; nota?: string };
/** Gasto de un mes por cuenta: comprometido = con OC y aún sin finalizar; ejecutado = finalizado. */
export type GastoCuenta = { cuenta: string; mes: number; comprometido: number; ejecutado: number; n: number };
/** % del presupuesto a partir del cual se avisa. */
export const ALERTA_PRESUPUESTO = 0.8;

// ───────── Preventivos contratados ─────────

export type Preventivo = {
  servicio: string;
  categoria: string;
  proveedor?: string;
  frecuencia_meses: number;
  ultimo: string | null;
  ubicacion?: string;
  /** Lo revisa Defensa Civil en la ITSE. */
  itse: boolean;
  contrato?: string;
  monto?: number | null;
  /** Enlace al informe o certificado (SharePoint, OneDrive…). */
  enlace?: string;
  notas?: string;
  activo: boolean;
  historial: { fecha: string; nota?: string; enlace?: string; usuario?: string }[];
  /** Fecha programada para la próxima visita (aparece en la orden de trabajo y en el calendario). */
  programado?: string | null;
};

/**
 * Cumplimiento de un servicio: de cada visita registrada, si llegó a tiempo (hasta `tolerancia` días después de
 * la fecha en que tocaba según la visita anterior). La primera visita no cuenta (no hay con qué comparar).
 */
export function cumplimientoPreventivo(p: Pick<Preventivo, "historial" | "frecuencia_meses">, tolerancia = 15): { visitas: number; aTiempo: number; atrasoProm: number | null } {
  const f = [...new Set(p.historial.map((h) => toDateOnly(h.fecha)).filter((x): x is string => !!x))].sort();
  let aTiempo = 0;
  let atraso = 0;
  let n = 0;
  for (let i = 1; i < f.length; i++) {
    const tocaba = sumarMeses(f[i - 1], p.frecuencia_meses);
    const d = diasEntre(tocaba, f[i]);
    n++;
    if (d <= tolerancia) aTiempo++;
    else atraso += d;
  }
  return { visitas: n, aTiempo, atrasoProm: n - aTiempo > 0 ? Math.round(atraso / (n - aTiempo)) : null };
}
export const CATEGORIAS_PREVENTIVO = ["Seguridad contra incendios", "Eléctrico", "Transporte vertical", "Sanitario", "Climatización", "Saneamiento ambiental", "Otro"] as const;

export function proximoPreventivo(p: Pick<Preventivo, "ultimo" | "frecuencia_meses">): string | null {
  const u = toDateOnly(p.ultimo);
  return u && p.frecuencia_meses > 0 ? sumarMeses(u, p.frecuencia_meses) : null;
}

/**
 * Servicios que suelen contratarse por frecuencia. Las frecuencias son de referencia: se ajustan al
 * contrato y a la norma vigente al agregarlos.
 */
export const SERVICIOS_SUGERIDOS: Omit<Preventivo, "ultimo" | "activo" | "historial">[] = [
  { servicio: "Mantenimiento de puertas cortafuego", categoria: "Seguridad contra incendios", frecuencia_meses: 6, itse: true },
  { servicio: "Sistema de detección y alarma contra incendios", categoria: "Seguridad contra incendios", frecuencia_meses: 6, itse: true },
  { servicio: "Red y bombas contra incendio (gabinetes, rociadores)", categoria: "Seguridad contra incendios", frecuencia_meses: 6, itse: true },
  { servicio: "Recarga y mantenimiento de extintores", categoria: "Seguridad contra incendios", frecuencia_meses: 12, itse: true },
  { servicio: "Luces de emergencia", categoria: "Seguridad contra incendios", frecuencia_meses: 6, itse: true },
  { servicio: "Señalización de seguridad", categoria: "Seguridad contra incendios", frecuencia_meses: 12, itse: true },
  { servicio: "Medición de pozos a tierra (certificado)", categoria: "Eléctrico", frecuencia_meses: 12, itse: true },
  { servicio: "Mantenimiento de subestación eléctrica", categoria: "Eléctrico", frecuencia_meses: 12, itse: true },
  { servicio: "Tableros eléctricos (mantenimiento y termografía)", categoria: "Eléctrico", frecuencia_meses: 12, itse: true },
  { servicio: "Grupo electrógeno", categoria: "Eléctrico", frecuencia_meses: 3, itse: false },
  { servicio: "UPS", categoria: "Eléctrico", frecuencia_meses: 6, itse: false },
  { servicio: "Pararrayos", categoria: "Eléctrico", frecuencia_meses: 12, itse: false },
  { servicio: "Ascensores (mantenimiento preventivo)", categoria: "Transporte vertical", frecuencia_meses: 1, itse: true },
  { servicio: "Limpieza y desinfección de cisternas y tanques", categoria: "Sanitario", frecuencia_meses: 6, itse: false },
  { servicio: "Fumigación, desinsectación y desratización", categoria: "Saneamiento ambiental", frecuencia_meses: 6, itse: false },
  { servicio: "Aire acondicionado (contrato de mantenimiento)", categoria: "Climatización", frecuencia_meses: 3, itse: false },
];

// ───────── Reportes por QR ─────────

export const CATEGORIAS_REPORTE = [
  "Eléctrico / iluminación",
  "Agua / baños",
  "Aire acondicionado / ventilación",
  "Mobiliario / puertas / ventanas",
  "Limpieza",
  "Seguridad / riesgo",
  "Otro",
] as const;
export const ESTADOS_REPORTE = ["Nuevo", "En atención", "Resuelto", "Descartado"] as const;
export type Reporte = {
  lugar: string;
  categoria: string;
  descripcion: string;
  contacto?: string;
  /** Llegó desde un QR emitido por la app (firma válida). */
  qr: boolean;
  estado: (typeof ESTADOS_REPORTE)[number];
  ticket_id?: number | null;
  ticket_texto?: string;
  nota?: string;
  foto?: boolean;
};
export const LIMITES_REPORTE = { lugar: 120, descripcion: 1000, contacto: 120 };

// ───────── Informe mensual ─────────

export type InformeMes = {
  mes: string; // YYYY-MM
  generado: string;
  tickets: {
    creados: number;
    finalizados: number;
    abiertos: number;
    atrasados: number;
    porEstado: { estado: string; n: number }[];
    antiguos: { id: number; refer: number | null; descripcion: string; estado: string; dias: number; proveedor: string | null }[];
  };
  gasto: {
    mes: number;
    anio: number;
    presupuestoAnio: number;
    porCuenta: { cuenta: string; monto: number }[];
    proveedores: { proveedor: string; monto: number; n: number }[];
    materiales: { n: number; total: number };
  };
  /** SLA cotización → OC de las OC emitidas en el mes (días hábiles). */
  sla: { meta: number; n: number; promedio: number | null; enMeta: number; fuera: number };
  garantias: { vigentes: number; porVencer: { refer: number | null; descripcion: string; proveedor: string | null; hasta: string }[]; posiblesReclamos: number };
  preventivos: { total: number; realizados: { servicio: string; fecha: string }[]; vencidos: { servicio: string; proximo: string | null }[]; proximos: { servicio: string; proximo: string }[] };
  reportes: { recibidos: number; pendientes: number; porCategoria: { categoria: string; n: number }[] };
  contratistas: { conAlertas: { proveedor: string; alertas: string[] }[] };
  inventario: Record<string, number> | null;
  /** Indicadores: tiempo de atención, costo por sistema y pabellón (en el año) y equipos con más correctivos (12 meses). */
  indicadores?: {
    atencion: { n: number; promedio: number | null; mediana: number | null; anterior: number | null };
    porSistema: { sistema: string; mes: number; anio: number; n: number }[];
    porPabellon: { pabellon: string; anio: number; n: number }[];
    equipos: { codigo: string; nombre: string; ubicacion: string; n: number; monto: number; vidaSuperada: boolean; recomendacion: string }[];
  };
  nota: string;
};

/** Qué hacer con un equipo según sus correctivos de 12 meses, su costo y si ya superó su vida útil. */
export function recomendacionEquipo(n: number, monto: number, vidaSuperada: boolean, precio?: number | null): string {
  if ((precio && monto >= precio * 0.5) || (vidaSuperada && n >= 2) || n >= 4) return "Evaluar reemplazo";
  if (n >= 3) return "Revisar el mantenimiento preventivo";
  if (vidaSuperada) return "Vida útil superada: programar reemplazo";
  return "Seguimiento";
}

// ───────── Planos ─────────

export const DISCIPLINAS_PLANO = [
  "Arquitectura", "Seguridad / ITSE", "Instalaciones eléctricas", "Instalaciones sanitarias", "Instalaciones mecánicas (HVAC)",
  "Estructuras", "Comunicaciones / Data", "Agua contra incendio", "Gas", "Otro",
] as const;
export const ESTADOS_PLANO = ["Vigente", "En revisión", "Reemplazado"] as const;
/** Formatos que se guardan: el DWG original, su versión PDF (para verlo en la app) e imágenes. */
export const EXT_PLANO = ["dwg", "dxf", "pdf", "png", "jpg", "jpeg", "webp"] as const;
/** Tamaño de cada parte al subir (Vercel no acepta más de 4,5 MB por envío) y máximo por archivo. */
export const PARTE_PLANO = 3 * 1024 * 1024;
// Cada MB subido o abierto aquí pasa por las funciones de Vercel (cuota gratuita de 10 GB al mes): los planos
// pesados se guardan en SharePoint u OneDrive y aquí solo su enlace.
export const MAX_PLANO = 20 * 1024 * 1024;

export type Plano = {
  codigo: string;
  titulo: string;
  disciplina: string;
  /** Sede, pabellón o nivel que muestra el plano. */
  ubicacion: string;
  revision: string;
  /** Fecha del plano o de su revisión (YYYY-MM-DD). */
  fecha: string | null;
  estado: (typeof ESTADOS_PLANO)[number];
  autor: string;
  notas: string;
  etiquetas: string[];
  /** Enlace al archivo en SharePoint u OneDrive: es lo recomendado (no consume la transferencia de la app). */
  enlace?: string;
};
export type ArchivoPlano = {
  id: number;
  plano_id: number;
  clase: "dwg" | "pdf" | "imagen" | "miniatura";
  nombre: string;
  tamano: number;
  subido_por: string | null;
  creado_en: string;
};

/**
 * Datos que se deducen del nombre del archivo, para registrar muchos planos de una vez:
 * «IE-0116_DIAGRAMAS_UNIFILARES_-_UPC_SI.dwg» → código IE-0116, «Diagramas unifilares», Instalaciones eléctricas.
 */
export function datosDesdeNombre(nombre: string): Pick<Plano, "codigo" | "titulo" | "disciplina" | "fecha" | "ubicacion"> {
  const base = nombre.replace(/\.[a-z0-9]+$/i, "");
  const cod = /^([A-Z]{1,4}[-_. ]?\d{1,4}(?:[-.]\d{1,3})?)(?=[_\s-]|$)/i.exec(base)?.[1] ?? "";
  const f = /(\d{2})[.\-/](\d{2})[.\-/](20\d{2})/.exec(base);
  const sin = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const n = sin(base);
  const disciplina =
    /ITSE|SEGURIDAD|EVACUACION|SENALIZ/.test(n) ? "Seguridad / ITSE"
    : /^IE\b|^IE[-_ ]|ELECTRIC|UNIFILAR|MONTANTE|TABLERO|ALUMBRADO/.test(n) ? "Instalaciones eléctricas"
    : /^IS[-_ ]|SANITAR|DESAGUE|AGUA FRIA/.test(n) ? "Instalaciones sanitarias"
    : /^IM[-_ ]|HVAC|MECANIC|AIRE ACOND|CLIMATIZ|VENTILAC/.test(n) ? "Instalaciones mecánicas (HVAC)"
    : /^E[-_ ]\d|ESTRUCT|CIMENTAC/.test(n) ? "Estructuras"
    : /ACI|ROCIADOR|CONTRA ?INCENDIO/.test(n) ? "Agua contra incendio"
    : /DATA|COMUNICAC|CABLEADO|CCTV/.test(n) ? "Comunicaciones / Data"
    : /^A[-_ ]\d|ARQ/.test(n) ? "Arquitectura"
    : "Otro";
  // Título legible: sin código, fecha ni marcas de impresión; separadores como espacios y siglas en mayúsculas.
  const SIGLAS = new Set(["UPC", "UPN", "ITSE", "IIEE", "IISS", "SI", "AA", "HVAC", "ACI", "CCTV", "TG", "TD", "SE", "GE"]);
  const MENORES = new Set(["de", "del", "la", "las", "el", "los", "y", "en", "a", "para", "con"]);
  const ABREV: Record<string, string> = { ARQ: "Arquitectura", ARQUIT: "Arquitectura", INST: "Instalaciones", ELECT: "Eléctricas", SANIT: "Sanitarias" };
  const resto = (cod ? base.slice(cod.length) : base)
    .replace(/(\d{2})[.\-/](\d{2})[.\-/](20\d{2})/g, " ")
    .replace(/\b(PLOTEADO|PLOT|FINAL|COPIA|COPY)\b/gi, " ")
    .replace(/\s*[_\s]-[_\s]\s*/g, " · ")
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-·\s]+|[-·\s]+$/g, "");
  const titulo = resto
    .split(" ")
    .map((w, i) => {
      const u = sin(w);
      if (ABREV[u]) return ABREV[u];
      if (SIGLAS.has(u) || /\d/.test(w)) return w.toUpperCase();
      const m = w.toLowerCase();
      return i > 0 && MENORES.has(m) ? m : m.charAt(0).toUpperCase() + m.slice(1);
    })
    .join(" ");
  const ubicacion =
    /SALAVERRY/.test(n) ? "Salaverry" : /SAN ?ISIDRO|[-_ ]SI$|[-_ ]SI[-_ ]/.test(n) ? "San Isidro" : /MONTERRICO/.test(n) ? "Monterrico"
    : /VILLA/.test(n) ? "Villa" : "";
  return { codigo: cod.toUpperCase().replace(/[_ ]/g, "-"), titulo: (titulo || base).slice(0, 200), disciplina, fecha: f ? `${f[3]}-${f[2]}-${f[1]}` : null, ubicacion };
}

/** Clase de archivo según la extensión (la API además comprueba el contenido). */
export function claseArchivoPlano(nombre: string): ArchivoPlano["clase"] | null {
  const ext = /\.([a-z0-9]+)$/i.exec(nombre)?.[1]?.toLowerCase() ?? "";
  if (ext === "dwg" || ext === "dxf") return "dwg";
  if (ext === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp"].includes(ext)) return "imagen";
  return null;
}


// ───────── Seguridad e ITSE ─────────

export const ESTADOS_OBS_ITSE = ["Abierta", "En proceso", "Levantada"] as const;
export const PRIORIDADES_OBS = ["Alta", "Media", "Baja"] as const;
/** Observación de la ITSE (o detectada antes de ella) con su seguimiento hasta levantarla. */
export type ObservacionItse = {
  titulo: string;
  detalle?: string;
  ubicacion?: string;
  /** De dónde salió: «ITSE 2026», «Revisión de planos», «Inspección interna»… */
  origen?: string;
  prioridad: (typeof PRIORIDADES_OBS)[number];
  estado: (typeof ESTADOS_OBS_ITSE)[number];
  responsable?: string;
  /** Fecha límite para levantarla. */
  limite: string | null;
  /** Fecha en que se levantó. */
  levantada?: string | null;
  /** Enlace a la evidencia (foto, informe, acta). */
  evidencia?: string;
  /** Identifica las observaciones generadas por la app (p. ej. «dif:TA-301:C-4») para no repetirlas. */
  clave?: string;
  /** Norma técnica en la que se basa (p. ej. «CNE-U Regla 020-132»). */
  norma?: string;
};
export const LIMITES_OBS = { titulo: 200, texto: 1000 };

/** Certificado ITSE vigente del campus, con su resolución, licencia y declaraciones juradas (los PDF van como archivos). */
export type CertificadoItse = {
  numero: string;
  nivel: string;
  resolucion: string;
  expediente: string;
  expedicion: string | null;
  /** Desde cuándo se puede pedir la renovación. */
  renovacion: string | null;
  caducidad: string | null;
  aforo: number | null;
  area_ocupada: number | null;
  area_techada: number | null;
  giro: string;
  direccion: string;
  diligencia: string | null;
  licencia: string;
  licencia_fecha: string | null;
  notas: string;
};
/** Datos del certificado ITSE N° 0302-2026 de San Isidro (resolución D003046-2026 y DJ de cajeros de 2019). */
export const CERT_ITSE_SAN_ISIDRO: CertificadoItse = {
  numero: "0302-2026-SLAC-GDUE/MSI",
  nivel: "Riesgo muy alto",
  resolucion: "D003046-2026-12.3.0-SLAC-GDUE/MSI (12/06/2026)",
  expediente: "2026-0019033 (27/04/2026)",
  expedicion: "2026-06-12",
  renovacion: "2028-04-28",
  caducidad: "2028-06-12",
  aforo: 5024,
  area_ocupada: 38110.18,
  area_techada: 33221.35,
  giro: "Escuela de postgrado – pregrado – oficina administrativa",
  direccion: "Av. General Salaverry N° 2251 – 2255 – 2261, San Isidro",
  diligencia: "2026-05-13",
  licencia: "000454-2017-12.1.0-SLA-GACU/MSI",
  licencia_fecha: "2017-07-13",
  notas: "Diligencia reprogramada 4 veces (30/04, 05/05, 07/05 y 11/05/2026) por complejidad; ejecutada el 13/05/2026 con Anexo 7a de observaciones subsanables. Exhibir el certificado en un lugar visible; tachas o enmendaduras lo invalidan; no reemplaza la licencia de funcionamiento. DJ de actividades simultáneas: 4 cajeros automáticos (Anexo D del Exp. 363652, 10/01/2019).",
};
/** Días antes de la fecha de renovación desde los que se avisa. */
export const AVISO_RENOVACION_ITSE_DIAS = 120;

// ───────── Contratos ─────────

/** Tarifa de mantenimiento preventivo por tipo de equipo (precio por intervención, con IGV). */
export type TarifaPreventivo = { equipo: string; cantidad: number | null; precio: number | null; visitas: number | null };
/** Tarifa de un correctivo recurrente (precio con IGV, incluye el repuesto salvo que se indique). */
export type TarifaCorrectivo = {
  sistema: string; actividad: string; detalle: string; marca: string; procedencia: string; cantidad: number | null; precio: number | null;
  /** Artículo del contrato en PeopleSoft (CNTRT…): el que se usa en la solicitud de compra y la OC. */
  articulo?: string;
};
/** Registro del contrato en PeopleSoft, según la hoja de ruta de Compras. */
export type ContratoPeoplesoft = {
  contrato: string; unidad: string; comprador: string; administrador: string; subcategoria: string;
  monto: number | null; con_igv: boolean | null; inicio: string | null; fin: string | null; renovacion: string; hoja_ruta: string;
};
/** IGV de Perú: los artículos de PeopleSoft están sin IGV; las tarifas del contrato, con IGV. */
export const IGV = 0.18;
export type Penalidad = { concepto: string; valor: string };
export type ValorAgregado = { concepto: string; monto: number | null };
/** Contrato de servicio (tipo "contrato" en gestion_registros). Los PDF se guardan como archivos del registro. */
export type Contrato = {
  numero: string;
  proveedor: string;
  ruc: string;
  servicio: string;
  categoria: string;
  descripcion: string;
  instituciones: string;
  firma: string | null;
  inicio: string | null;
  fin: string | null;
  plazo_meses: number | null;
  monto: number | null;
  monto_upc: number | null;
  equipos_upc: number | null;
  pago: string;
  sedes: string;
  garantias: string;
  condiciones: string;
  representante: string;
  contacto_proveedor: string;
  contacto_upc: string;
  notas: string;
  penalidades: Penalidad[];
  valor_agregado: ValorAgregado[];
  tarifas_preventivo: TarifaPreventivo[];
  tarifas_correctivo: TarifaCorrectivo[];
  peoplesoft?: ContratoPeoplesoft | null;
  /** Personal destacado (contratos de técnicos in house). */
  personal?: PuestoContrato[];
};
/** Días antes del fin del contrato en que empieza el aviso (renovar, prorrogar con adenda o licitar). */
export const AVISO_CONTRATO_DIAS = 90;
export const CATEGORIAS_CONTRATO = ["Climatización (HVAC)", "Técnicos in house (facility management)", "Electricidad", "Ascensores", "Seguridad contra incendios", "Limpieza", "Vigilancia", "Sanitarias y bombas", "Otro"] as const;
/** Estado del contrato según su fecha de fin. */
export function estadoContrato(c: Pick<Contrato, "inicio" | "fin">, hoy: string): { estado: "vigente" | "por_vencer" | "vencido" | "por_iniciar" | "sin_fecha"; dias: number | null } {
  if (c.inicio && c.inicio > hoy) return { estado: "por_iniciar", dias: diasEntre(hoy, c.inicio) };
  if (!c.fin) return { estado: "sin_fecha", dias: null };
  const d = diasEntre(hoy, c.fin);
  return { estado: d < 0 ? "vencido" : d <= AVISO_CONTRATO_DIAS ? "por_vencer" : "vigente", dias: d };
}

// ───────── Control de acceso (Seguridad e ITSE) ─────────

/** Columnas de chequeo del checklist de control de acceso, en el orden del Excel. */
export const CHEQUEOS_ACCESO = ["Energía", "Comunicación", "Cableado", "Lector", "Cerradura", "Sensor de puerta", "Controlador", "Sin alarmas"] as const;
export type ResultadoChequeo = "SÍ" | "NO" | "N/A" | "";
export const ESTADOS_ACCESO = ["OPERATIVO", "OBSERVADO", "INTERMITENTE", "EN MANTENIMIENTO", "FUERA DE SERVICIO", "RESERVA"] as const;
/** Un dispositivo del checklist (lectora, controlador, biométrico, tranquera…). */
export type DispositivoAcceso = {
  item: number; cant: number; parte: string; nombre: string; marca: string; modelo: string;
  /** Código del dispositivo en el sistema (LPS101, RDR8SA…). */
  codigo: string;
  tablero: string; direccion: string; ubicacion: string; piso: string; pabellon: string; ip: string;
  estado: string; fecha: string | null; observaciones: string;
  /** Resultados en el orden de CHEQUEOS_ACCESO. */
  chequeos: ResultadoChequeo[];
};
/** Checklist de control de acceso de un campus (tipo «acceso», clave «checklist»): se reemplaza al cargar el Excel de cada revisión. */
export type ChecklistAcceso = { local: string; archivo: string; cargado: string; dispositivos: DispositivoAcceso[] };
/** Días desde la última revisión del checklist en que se avisa que toca revisar de nuevo. */
export const AVISO_REVISION_ACCESO_DIAS = 90;
/** Estado que requiere atención (no operativo ni en reserva). */
export const accesoConFalla = (d: Pick<DispositivoAcceso, "estado">) => !["OPERATIVO", "RESERVA", ""].includes(d.estado);
export const esControlador = (d: Pick<DispositivoAcceso, "nombre">) => /controlador/i.test(d.nombre);

const nAcc = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
function chequeo(v: unknown): ResultadoChequeo {
  const t = nAcc(v);
  return t === "si" ? "SÍ" : t === "no" ? "NO" : t === "n/a" || t === "na" ? "N/A" : "";
}
function fechaCelda(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30 + Math.floor(v))).toISOString().slice(0, 10);
  const t = String(v ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}
/**
 * Lee la hoja del checklist (filas como las da leerArchivoExcel): busca la fila de títulos («Item», «Número de Parte»,
 * «Estado»…) y toma las columnas por su nombre, así no importa si cambian de lugar.
 */
export function leerChecklistAcceso(filas: unknown[][]): { local: string; dispositivos: DispositivoAcceso[] } | { error: string } {
  const i = filas.findIndex((f) => f.some((c) => nAcc(c) === "item") && f.some((c) => nAcc(c) === "estado"));
  if (i < 0) return { error: "No encontré la fila de títulos del checklist (Item, Estado, Energía OK…)." };
  const h = filas[i].map(nAcc);
  const col = (...nombres: string[]) => h.findIndex((x) => nombres.some((n) => x === n || x.startsWith(n)));
  const c = {
    item: col("item"), local: col("local"), cant: col("cant"), parte: col("numero de parte"), nombre: col("nombre del equipo"), marca: col("marca"),
    modelo: col("modelo"), codigo: col("descripcion"), tablero: col("tablero"), dir: col("dir"), ubic: col("ubicacion"), piso: col("nivel", "piso"),
    pab: col("pabellon"), ip: col("ip"), estado: col("estado"), fecha: col("fecha"), obs: col("observacion"),
  };
  const chk = ["energia", "comunicacion", "cableado", "lector", "cerradura", "sensor", "controlador", "sin alarma"].map((n) => col(n));
  if (c.estado < 0 || c.nombre < 0) return { error: "Faltan las columnas «Nombre del equipo» o «Estado»." };
  const val = (f: unknown[], k: number) => (k < 0 ? "" : String(f[k] ?? "").trim());
  let local = "";
  const dispositivos: DispositivoAcceso[] = [];
  for (const f of filas.slice(i + 1)) {
    if (!val(f, c.nombre) && !val(f, c.codigo)) continue;
    local ||= val(f, c.local);
    dispositivos.push({
      item: Number(val(f, c.item)) || dispositivos.length + 1, cant: Number(val(f, c.cant)) || 1,
      parte: val(f, c.parte), nombre: val(f, c.nombre), marca: val(f, c.marca), modelo: val(f, c.modelo), codigo: val(f, c.codigo),
      tablero: val(f, c.tablero), direccion: val(f, c.dir), ubicacion: val(f, c.ubic), piso: val(f, c.piso).toUpperCase(), pabellon: val(f, c.pab),
      ip: val(f, c.ip), estado: val(f, c.estado).toUpperCase(), fecha: c.fecha < 0 ? null : fechaCelda(f[c.fecha]), observaciones: val(f, c.obs),
      chequeos: chk.map((k) => (k < 0 ? "" : chequeo(f[k]))),
    });
    if (dispositivos.length > 2000) break;
  }
  if (!dispositivos.length) return { error: "La hoja no tiene dispositivos debajo de los títulos." };
  return { local, dispositivos };
}
/** Inconsistencias del checklist que conviene corregir con el proveedor (no son fallas, sino datos que no cuadran). */
export function inconsistenciasAcceso(ds: DispositivoAcceso[]): { item: number; texto: string }[] {
  const out: { item: number; texto: string }[] = [];
  const lugar = (u: string) => nAcc(u).replace(/^(ing(reso)?|sal(ida)?)\b\.?\s*/, "");
  const porCodigo = new Map<string, DispositivoAcceso[]>();
  for (const d of ds) if (d.codigo && !esControlador(d) && !/tranquera/i.test(d.nombre)) porCodigo.set(d.codigo, [...(porCodigo.get(d.codigo) ?? []), d]);
  for (const [cod, l] of porCodigo) {
    // Ingreso y salida de la misma puerta comparten código; otro lugar con el mismo código no.
    if (l.length > 1 && new Set(l.map((d) => lugar(d.ubicacion))).size > 1) {
      out.push({ item: l[l.length - 1].item, texto: `El código ${cod} se repite en lugares distintos: ${l.map((d) => d.ubicacion).join(", ")}` });
    }
  }
  for (const d of ds) {
    if (accesoConFalla(d) && !esControlador(d)) {
      // La observación habla de un componente que el chequeo da como bueno (p. ej. «falla la cerradura» con «Cerradura OK: SÍ»).
      const obs = nAcc(d.observaciones);
      const claves: [RegExp, number][] = [[/energia|alimentacion/, 0], [/comunicacion|red\b/, 1], [/cable/, 2], [/lector/, 3], [/cerradura|electroiman/, 4], [/sensor/, 5]];
      const choca = claves.filter(([re, k]) => re.test(obs) && d.chequeos[k] === "SÍ").map(([, k]) => CHEQUEOS_ACCESO[k]);
      if (choca.length) out.push({ item: d.item, texto: `${d.codigo || d.nombre} (${d.ubicacion}): la observación indica falla de ${choca.join(" y ").toLowerCase()}, pero el chequeo dice «OK: SÍ»` });
      else if (!obs) out.push({ item: d.item, texto: `${d.codigo || d.nombre} (${d.ubicacion}) está «${d.estado.toLowerCase()}» sin observación que lo explique` });
    }
    if (esControlador(d) && (d.chequeos[3] === "SÍ" || d.chequeos[4] === "SÍ" || d.chequeos[5] === "SÍ")) {
      out.push({ item: d.item, texto: `El controlador de dirección ${d.direccion || "?"} tiene chequeos de lector, cerradura o sensor de puerta (deberían ser N/A)` });
    }
    if (!d.parte && d.modelo) out.push({ item: d.item, texto: `${d.nombre} ${d.codigo} sin número de parte` });
    if (d.estado === "RESERVA" && /retir/i.test(d.observaciones)) out.push({ item: d.item, texto: `${d.codigo} (${d.ubicacion}) fue retirado pero sigue como «reserva»` });
  }
  return out;
}

export const CHECKLIST_ACCESO_SAN_ISIDRO: ChecklistAcceso = {
  local: "UPC SAN ISIDRO",
  archivo: "Checklist_Control_Acceso-1 - UPC SAN ISIDRO (1).xlsx",
  cargado: "2026-12-07",
  dispositivos: [
    {"item": 1, "cant": 1, "parte": "CK721-A", "nombre": "Controlador de red", "marca": "JCI", "modelo": "CK721-A", "codigo": "SI 1 PA", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Cuarto electrico", "piso": "PISO 2", "pabellon": "A", "ip": "10.20.25.10", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 2, "cant": 1, "parte": "RDR8SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR8SA", "codigo": "RDR8SA", "tablero": "ACC-00-SI", "direccion": "0", "ubicacion": "Cuarto electrico", "piso": "PISO 2", "pabellon": "A", "ip": "", "estado": "OBSERVADO", "fecha": "2026-07-10", "observaciones": "CONTROLADOR PRESENTA PUERTO 1 EN RESERVA. PUERTO 3 Y 4 EN FALLA.", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 3, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS101", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Almacen maquila", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OBSERVADO", "fecha": "2026-07-10", "observaciones": "CERRADURA ELECTROMAGNETICA PRESENTA UNA FALLA INTERNA", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 4, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS102", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Sistemas", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 5, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS105", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Seguridad", "piso": "SOTANO 1", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 6, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS104", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing CCTV", "piso": "SOTANO 1", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 7, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LVS106", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Tranquera 1", "piso": "SOTANO 1", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "N/A", "N/A", "SÍ", "N/A"]},
    {"item": 8, "cant": 1, "parte": "RDR8SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR8SA", "codigo": "RDR8SA", "tablero": "ACC-00-SI", "direccion": "1", "ubicacion": "Cuarto electrico", "piso": "PISO 2", "pabellon": "A", "ip": "", "estado": "OBSERVADO", "fecha": "2026-07-10", "observaciones": "CONTROLADOR PRESENTA EL PUERTO 3 Y 7 EN RESERVA. PUERTO 5 Y 6 EN FALLA.", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 9, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LVS107", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Tranquera 2", "piso": "SOTANO 1", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "N/A", "N/A", "SÍ", "N/A"]},
    {"item": 10, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP101", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Of Facultades", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "LECTORA REUBICADA DE PISO 7", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 11, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LVP103", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Salida tranquera 1", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "N/A", "N/A", "SÍ", "N/A"]},
    {"item": 12, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP102", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Sala de reuniones", "piso": "PISO 7", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 13, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-00-SI", "direccion": "3", "ubicacion": "Cuarto electrico", "piso": "PISO 2", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 14, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS103", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Sal Data center", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 15, "cant": 1, "parte": "", "nombre": "Lector biometrico", "marca": "HID", "modelo": "BEW2-OAP", "codigo": "LBS103", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Ing Data center", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 16, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-00-SI", "direccion": "4", "ubicacion": "Cuarto electrico", "piso": "PISO 2", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 17, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LVP104", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "Salida Tranquera 2", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "N/A", "N/A", "SÍ", "N/A"]},
    {"item": 18, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP301", "tablero": "ACC-00-SI", "direccion": "", "ubicacion": "ING Sala de reuniones 10", "piso": "PISO 3", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 19, "cant": 1, "parte": "RDR8SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR8SA", "codigo": "RDR8SA", "tablero": "ACC-01-SI", "direccion": "2", "ubicacion": "Cuarto electrico", "piso": "PISO 2", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "PUERTO 6, 7 Y 8 EN RESERVA", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 20, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS201", "tablero": "ACC-01-SI", "direccion": "", "ubicacion": "Ing Almacen Marketing", "piso": "SOTANO 2", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 21, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS101", "tablero": "ACC-01-SI", "direccion": "", "ubicacion": "Sal Almacen activos TI", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 22, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS102", "tablero": "ACC-01-SI", "direccion": "", "ubicacion": "Sal Sistemas", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 23, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS104", "tablero": "ACC-01-SI", "direccion": "", "ubicacion": "Sal CCTV", "piso": "SOTANO 1", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 24, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS105", "tablero": "ACC-01-SI", "direccion": "", "ubicacion": "Sal Seguridad", "piso": "SOTANO 1", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 25, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-P1-01", "direccion": "8", "ubicacion": "Cuarto electrico", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "SÍ", "SÍ", "NO"]},
    {"item": 26, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP105", "tablero": "ACC-P1-01", "direccion": "", "ubicacion": "Ingreso registros academicos Puerta 1", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 27, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP106", "tablero": "ACC-P1-01", "direccion": "", "ubicacion": "Ingreso registros academicos Puerta 2", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 28, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-P1-01", "direccion": "9", "ubicacion": "Cuarto electrico", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 29, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP107", "tablero": "ACC-P1-01", "direccion": "", "ubicacion": "Ingreso archivos academicos", "piso": "PISO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 30, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPS104", "tablero": "ACC-P1-01", "direccion": "", "ubicacion": "Ingreso activos", "piso": "SOTANO 1", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 31, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-P3-01", "direccion": "5", "ubicacion": "Cuarto electrico", "piso": "PISO 3", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "PUERTO 2 EN RESERVA", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 32, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP302", "tablero": "ACC-P3-01", "direccion": "", "ubicacion": "Almacen Ipads", "piso": "PISO 3", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A"]},
    {"item": 33, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-P3-01", "direccion": "7", "ubicacion": "Cuarto electrico", "piso": "PISO 3", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "PUERTO 1 RESERVA", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 34, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP703", "tablero": "ACC-P3-01", "direccion": "", "ubicacion": "RESERVA", "piso": "PISO 7", "pabellon": "A", "ip": "", "estado": "RESERVA", "fecha": "2026-07-10", "observaciones": "LECTORA REUBICADA AL PISO 1. PUERTO 1 QUEDARA EN RESERVA", "chequeos": ["NO", "NO", "NO", "NO", "NO", "NO", "SÍ", "N/A"]},
    {"item": 35, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP201", "tablero": "ACC-P3-01", "direccion": "", "ubicacion": "Direccion Academica", "piso": "PISO 2", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 36, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-P4-01", "direccion": "6", "ubicacion": "Cuarto electrico", "piso": "PISO 4", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "PUERTO 2 EN RESERVA", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 37, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP401", "tablero": "ACC-P4-01", "direccion": "", "ubicacion": "Almacen Audiovisual", "piso": "PISO 4", "pabellon": "B", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 38, "cant": 1, "parte": "RDR2SA", "nombre": "Controlador de campo", "marca": "JCI", "modelo": "S300-DIN-RDR2SA", "codigo": "RDR2SA", "tablero": "ACC-P6-01", "direccion": "10", "ubicacion": "Cuarto comunicaciones", "piso": "PISO 6", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "PUERTO 1 EN RESERVA", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "NO"]},
    {"item": 39, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP601", "tablero": "ACC-P6-01", "direccion": "", "ubicacion": "Ingreso Dirección Campus", "piso": "PISO 6", "pabellon": "A", "ip": "", "estado": "OPERATIVO", "fecha": "2026-07-10", "observaciones": "", "chequeos": ["SÍ", "SÍ", "SÍ", "SÍ", "SÍ", "N/A", "SÍ", "N/A"]},
    {"item": 40, "cant": 1, "parte": "R40E", "nombre": "Lectora de proximidad", "marca": "HID", "modelo": "HID iClass R40", "codigo": "LPP601", "tablero": "ACC-P6-01", "direccion": "", "ubicacion": "Salida Dirección Campus", "piso": "PISO 6", "pabellon": "A", "ip": "", "estado": "RESERVA", "fecha": "2026-07-10", "observaciones": "PUERTO 1 QUEDA EN RESERVA. LECTORA FUE RETIRADO. SE INSTALÓ UN PULSADOR DE SALIDA.", "chequeos": ["NO", "SÍ", "NO", "NO", "NO", "N/A", "NO", "NO"]},
    {"item": 41, "cant": 4, "parte": "001G4000", "nombre": "Tranquera vehicular", "marca": "CAME", "modelo": "001G4000", "codigo": "Tranquera vehicular", "tablero": "", "direccion": "", "ubicacion": "Ingreso Vehiculares", "piso": "PISO 1", "pabellon": "A / B", "ip": "", "estado": "OBSERVADO", "fecha": "2026-07-10", "observaciones": "Tranqueras de PAB A, DESHABILITADOS", "chequeos": ["SÍ", "SÍ", "SÍ", "N/A", "N/A", "N/A", "SÍ", "N/A"]},
  ],
};

// ───────── Observaciones (Panel) ─────────

/** De dónde sale cada observación que se monitorea en el Panel. */
export const ORIGENES_OBS = {
  contrato: { t: "Contratos", pagina: "/gestion/contratos" },
  preventivo: { t: "Preventivos del contrato", pagina: "/gestion/contratos" },
  itse: { t: "Seguridad e ITSE", pagina: "/gestion/seguridad" },
  reporte: { t: "Reportes por QR", pagina: "/gestion/reportes" },
  equipo: { t: "Equipos del inventario", pagina: "/inventario" },
  verificacion: { t: "Verificación en campo", pagina: "/inventario" },
  acceso: { t: "Control de acceso", pagina: "/gestion/seguridad" },
} as const;
export type OrigenObs = keyof typeof ORIGENES_OBS;
/** Una observación de cualquier parte de la app, con lo necesario para seguirla desde el Panel. */
export type ObservacionPanel = {
  id: string;
  origen: OrigenObs;
  titulo: string;
  detalle: string;
  lugar: string;
  equipo: string;
  fecha: string | null;
  limite: string | null;
  estado: string;
  /** Sigue pendiente (las notas y lo resuelto no lo están). */
  abierta: boolean;
  prioridad: "Alta" | "Media" | "Baja" | "";
  responsable: string;
  href: string;
};

// ───────── Seguimiento de contratos ─────────
// Registros hijos de un contrato (datos.contrato_id): obligaciones (garantías, documentos y entregables),
// avance de preventivos por sede y trimestre, incidencias y penalidades, y consumo (OC y facturas).

export type GrupoObligacion = "garantia" | "documento" | "entregable";
export const GRUPOS_OBLIGACION: Record<GrupoObligacion, string> = {
  garantia: "Garantías y pólizas",
  documento: "Documentos del proveedor",
  entregable: "Entregables y hitos",
};
/** Garantía o documento (con fecha de entrega y de vencimiento) o entregable (con fecha límite y de cumplimiento). */
export type CtObligacion = {
  contrato_id: number; grupo: GrupoObligacion; nombre: string; detalle: string;
  /** Fecha en que el proveedor lo entregó (o en que se cumplió el entregable). */
  entregado: string | null;
  /** Garantía o documento: fecha de vencimiento. Entregable: fecha límite. */
  vence: string | null;
  notas: string;
};
export type EstadoObligacion = "vigente" | "por_vencer" | "vencida" | "pendiente" | "cumplida" | "atrasada";
/** Días antes del vencimiento de una garantía o documento en que empieza el aviso. */
export const AVISO_OBLIGACION_DIAS = 30;
export function estadoObligacion(o: Pick<CtObligacion, "grupo" | "entregado" | "vence">, hoy: string): { estado: EstadoObligacion; dias: number | null } {
  if (o.grupo === "entregable") {
    if (o.entregado) return { estado: "cumplida", dias: null };
    if (!o.vence) return { estado: "pendiente", dias: null };
    const d = diasEntre(hoy, o.vence);
    return { estado: d < 0 ? "atrasada" : "pendiente", dias: d };
  }
  if (!o.entregado) return { estado: "pendiente", dias: null };
  if (!o.vence) return { estado: "vigente", dias: null };
  const d = diasEntre(hoy, o.vence);
  return { estado: d < 0 ? "vencida" : d <= AVISO_OBLIGACION_DIAS ? "por_vencer" : "vigente", dias: d };
}

/** Horas que tiene el proveedor para subsanar una observación (contrato HVC, Anexo 4). */
export const PLAZO_SUBSANAR_HORAS = 48;
export const TIPO_OBSERVACION = "Observación o falla del mantenimiento (subsanar en 48 h)";
export type EstadoIncidencia = "abierta" | "subsanada" | "penalizada" | "descartada";
export type CtIncidencia = {
  contrato_id: number; fecha: string; sede: string; tipo: string; descripcion: string; trabajador: string;
  /** Código del equipo del inventario (opcional). */
  equipo?: string;
  /** Fecha límite para subsanar (observaciones: fecha + 48 h). */
  limite: string | null;
  subsanado: string | null;
  estado: EstadoIncidencia;
  /** Penalidad: porcentaje del contrato y base (monto facturado del campus o sede en el periodo). */
  porcentaje: number | null;
  base: number | null;
  monto: number | null;
  notas: string;
};
/** Porcentaje de una penalidad a partir de su texto («4 %», «2 % + reposición…»). */
export function porcentajePenalidad(valor: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(valor);
  return m ? Number(m[1].replace(",", ".")) : null;
}
export function estadoIncidencia(i: Pick<CtIncidencia, "estado" | "limite" | "subsanado">, hoy: string): EstadoIncidencia | "vencida" {
  if (i.estado !== "abierta") return i.estado;
  return i.limite && i.limite < hoy ? "vencida" : "abierta";
}

/** Avance del preventivo (PAM) en una sede y un trimestre del contrato. */
export type CtPeriodo = {
  contrato_id: number; sede: string; periodo: number;
  ejecutado: string | null; informe: string | null; conformidad: string | null; notas: string;
};
export type EstadoPeriodo = "futuro" | "en_curso" | "atrasado" | "ejecutado" | "informe" | "conforme";
/** Trimestres del contrato (el PAM es trimestral: 4 visitas al año por equipo). */
export function periodosContrato(c: Pick<Contrato, "inicio" | "fin">): { n: number; desde: string; hasta: string }[] {
  if (!c.inicio || !c.fin) return [];
  const out: { n: number; desde: string; hasta: string }[] = [];
  for (let n = 1; n <= 40; n++) {
    const desde = sumarMeses(c.inicio, (n - 1) * 3);
    if (desde > c.fin) break;
    const sig = sumarMeses(c.inicio, n * 3);
    const fin = isoMenosUnDia(sig);
    const hasta = fin > c.fin ? c.fin : fin;
    out.push({ n, desde, hasta });
  }
  return out;
}
function isoMenosUnDia(f: string): string {
  const [y, m, d] = f.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}
export function estadoPeriodo(p: Pick<CtPeriodo, "ejecutado" | "informe" | "conformidad"> | null, rango: { desde: string; hasta: string }, hoy: string): EstadoPeriodo {
  if (p?.conformidad) return "conforme";
  if (p?.informe) return "informe";
  if (p?.ejecutado) return "ejecutado";
  if (hoy < rango.desde) return "futuro";
  return hoy > rango.hasta ? "atrasado" : "en_curso";
}
/** Sedes del contrato: el nombre antes de «:» en cada línea del campo Sedes. */
export function sedesContrato(c: Pick<Contrato, "sedes">): string[] {
  return [...new Set(c.sedes.split("\n").map((l) => l.split(":")[0].trim()).filter(Boolean))];
}

export type TipoConsumo = "preventivo" | "correctivo" | "fuera_alcance" | "otro";
export const TIPOS_CONSUMO: Record<TipoConsumo, string> = {
  preventivo: "Preventivo (PAM)", correctivo: "Correctivo del tarifario", fuera_alcance: "Correctivo fuera de alcance", otro: "Otro",
};
/** Plazo de pago del contrato HVC: 60 días desde que están conformes factura, OC y acta de conformidad. */
export const DIAS_PAGO_CONTRATO = 60;
/** Una OC o factura cargada al contrato (montos con IGV). */
export type CtConsumo = {
  contrato_id: number; fecha: string; tipo: TipoConsumo; sede: string; descripcion: string; articulo: string;
  oc: string; factura: string; monto: number | null; conformidad: string | null; pagado: string | null; notas: string;
};
/** Fecha en que vence el pago (conformidad + 60 días), o null. */
export function vencePago(x: Pick<CtConsumo, "conformidad">, dias = DIAS_PAGO_CONTRATO): string | null {
  return x.conformidad ? isoMasDias(x.conformidad, dias) : null;
}
function isoMasDias(f: string, dias: number): string {
  const [y, m, d] = f.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

/**
 * Lista base de obligaciones para empezar el seguimiento de un contrato. Para el contrato HVC (ID 23264) sigue sus
 * cláusulas y el Anexo 4; para los demás, una lista general. Las fechas de cierre salen de la fecha de fin.
 */
export function obligacionesBase(c: Pick<Contrato, "numero" | "fin" | "inicio" | "valor_agregado">): Omit<CtObligacion, "contrato_id">[] {
  const o = (grupo: GrupoObligacion, nombre: string, detalle: string, vence: string | null = null): Omit<CtObligacion, "contrato_id"> =>
    ({ grupo, nombre, detalle, entregado: null, vence, notas: "" });
  const antesDelFin = (dias: number) => (c.fin ? isoMasDias(c.fin, -dias) : null);
  const cierre = [
    o("entregable", "Decidir renovación (adenda) o nueva licitación", "La prórroga solo vale con adenda firmada por ambas partes", antesDelFin(180)),
    o("entregable", "Plan de transferencia del servicio", "Desde 30 días antes del fin, si la UPC lo pide (traspaso ordenado al nuevo proveedor)", antesDelFin(30)),
  ];
  if (c.numero === CONTRATO_SODEXO_SD.numero) {
    return [
      o("garantia", "Carta fianza de fiel cumplimiento", "10 % del valor contractual anual; vigencia de 1 año, renovar 30 días antes de vencer"),
      o("garantia", "Póliza de responsabilidad civil extracontractual", "US$ 1,000,000, endosada a la UPC; 12 meses renovables"),
      o("garantia", "Póliza de deshonestidad", "US$ 500,000, endosada a la UPC; 12 meses renovables; aseguradora supervisada por la SBS"),
      o("garantia", "Recibos de pago de las pólizas", "Copia del pago de ambas pólizas"),
      o("garantia", "SCTR salud y pensión del personal", "Constancia vigente del mes de todo el personal destacado"),
      o("documento", "CV del personal destacado y del supervisor", "Según los perfiles de las bases; la UPC puede evaluarlos antes de que empiecen"),
      o("documento", "Antecedentes policiales del personal", "Originales, con no más de 1 mes de emitidos"),
      o("documento", "Screening de antecedentes penales (10 % del personal)", "Hecho por un tercero, a las personas que indique la UPC"),
      o("documento", "Certificados de salud del personal", "Vigentes durante todo el contrato"),
      o("documento", "ESSALUD o EPS, ONP o AFP y seguro de vida del personal", "Contratos y comprobantes de pago de los aportes"),
      o("documento", "Reporte mensual de asistencia", "Del registro electrónico de asistencia; base del descuento por tardanzas e inasistencias"),
      o("documento", "Informe mensual de KPIs SD", "Dentro de los 5 primeros días hábiles de cada mes (si no, 2 % de penalidad)"),
      o("documento", "Capacitaciones trimestrales del personal", "Procedimientos de la UPC, SST, uso de EPP y primeros auxilios (obligatorias)"),
      o("documento", "Certificados de calibración de los equipos de medición", "Trazables a INACAL (multímetros, pinzas, megóhmetro, cámara termográfica, pirómetros)"),
      o("documento", "Relación de equipamiento y uniformes por puesto", "Dotación anual; renovar herramientas al menos una vez al año"),
      ...c.valor_agregado.map((v) => o("entregable", v.concepto, "Valor agregado de la propuesta aprobada (carta de adjudicación)")),
      o("entregable", "Adenda de prórroga (12 meses) o nueva licitación", "El plazo de 24 meses venció el 13/03/2026: confirmar si hay adenda firmada", c.fin),
      cierre[1],
    ];
  }
  if (c.numero !== CONTRATO_HV_COMERCIAL.numero) {
    return [
      o("garantia", "Carta fianza de fiel cumplimiento", "Monto y vigencia según el contrato"),
      o("garantia", "Póliza de responsabilidad civil", "Endosada a la UPC"),
      o("garantia", "SCTR salud y pensión del personal", "Constancia vigente del mes"),
      o("documento", "Vigencia de poderes del representante legal", "No mayor a 90 días"),
      ...cierre,
    ];
  }
  return [
    o("garantia", "Carta fianza de fiel cumplimiento", "Bancaria, solidaria, irrevocable, incondicional y de realización automática: 10 % del valor contractual anual"),
    o("garantia", "Póliza de responsabilidad civil extracontractual", "US$ 100,000, vigente durante todo el contrato"),
    o("garantia", "Póliza de deshonestidad", "US$ 100,000, 12 meses renovables, endosada a la UPC; aseguradora supervisada por la SBS"),
    o("garantia", "Recibos de pago de las pólizas", "Copia del pago de ambas pólizas"),
    o("garantia", "SCTR salud y pensión del personal", "Constancia vigente del mes, de todo el personal que ingresa a las sedes"),
    o("documento", "Vigencia de poderes del representante legal y copia de su DNI", "Vigencia no mayor a 90 días"),
    o("documento", "Antecedentes penales y policiales del personal", "Todo el personal asignado (cláusula 3.8)"),
    o("documento", "Evaluación psicológica aprobada del personal", "Cláusula 3.8"),
    o("documento", "Capacitación del personal en SST (Ley 29783)", "Constancias de capacitación en seguridad y salud en el trabajo"),
    o("documento", "Inventario de equipos del PAM (Anexo 01)", "No viene adjunto al contrato: pedirlo por sede para saber qué equipos están cubiertos"),
    o("documento", "Cronograma de preventivos por sede", "Fechas de las 4 visitas al año de cada sede"),
    o("documento", "Autorización escrita de subcontratistas", "Solo si el proveedor subcontrata (cláusula 3.4)"),
    // El contrato no fija fecha para el valor agregado: se acuerda con el proveedor y se registra al editar.
    ...c.valor_agregado.map((v) => o("entregable", v.concepto, "Valor agregado de la carta de adjudicación (Anexo 4); acordar la fecha con el proveedor")),
    ...cierre,
  ];
}

/**
 * Artículos de PeopleSoft del contrato HVC: CNTRT0000000070196 a …70272 en el orden de las tarifas correctivas
 * del contrato, y …70273 para los correctivos fuera de alcance (S/ 1 sin IGV por unidad: se pide por cantidad).
 */
const conArticulos = (l: TarifaCorrectivo[]): TarifaCorrectivo[] => [
  ...l.map((t, i) => ({ ...t, articulo: `CNTRT${String(70196 + i).padStart(13, "0")}` })),
  {
    sistema: "Fuera de alcance", actividad: "Servicio de mantenimiento correctivo fuera de alcance", marca: "", procedencia: "", cantidad: null,
    detalle: "Artículo de S/ 1 sin IGV por unidad: el monto del correctivo se pide como cantidad (correctivos que no están en el tarifario)",
    precio: 1.18, articulo: "CNTRT0000000070273",
  },
];
const tc = (sistema: string, filas: [string, string, string, string, number, number][]): TarifaCorrectivo[] =>
  filas.map(([actividad, detalle, marca, procedencia, cantidad, precio]) => ({ sistema, actividad, detalle, marca, procedencia, cantidad, precio }));

/**
 * Contrato ID 23264 con HV Comercial S.A.C. (mantenimiento preventivo y correctivo de climatización, UPC):
 * datos del contrato firmado (cláusulas, Anexos 1 a 4). Se registra solo en el campus principal y se puede editar.
 */
export const CONTRATO_HV_COMERCIAL: Contrato = {
  numero: "ID 23264",
  proveedor: "HV Comercial S.A.C.",
  ruc: "20608062905",
  servicio: "Mantenimiento preventivo y correctivo de equipos de climatización",
  categoria: "Climatización (HVAC)",
  descripcion:
    "Gestión integral de los mantenimientos preventivos y correctivos de todos los equipos de climatización de la UPC, según las frecuencias, " +
    "cronogramas e inventarios del Plan Anual de Mantenimiento Preventivo (PAM) de Laureate Perú. Incluye atención de incidencias, reposición de " +
    "componentes cuando corresponda, reportes técnicos y continuidad operativa.",
  instituciones: "UPC (licitación conjunta con UPN y Laureate)",
  firma: "2026-04-07",
  inicio: "2026-04-06",
  fin: "2028-04-05",
  plazo_meses: 24,
  monto: 1178048,
  monto_upc: 852268,
  equipos_upc: 2712,
  pago: "Crédito a 60 días, en soles. El plazo corre cuando están conformes la factura, la orden de compra y la nota de ingreso o el acta de conformidad registrada en el portal de proveedores de Laureate Perú.",
  sedes:
    "Monterrico: campus (Prolongación Primavera 2390, Surco), Edificio Los Álamos (Las Clivias s/n, Surco) y Estacionamiento Playa Central (Av. Central 361, Surco)\n" +
    "Studio 214: estudio (Calle Morales Duárez 214, San Borja)\n" +
    "San Isidro: campus (Av. Salaverry 2256, San Isidro)\n" +
    "Villa: campus (Av. Alameda San Marcos s/n, Chorrillos), incluye Clínica Universitaria y Clínica Veterinaria\n" +
    "San Miguel: campus (Av. La Marina esquina con Av. Rafael Escardó, San Miguel)\n" +
    "Hub San Miguel: hub de laboratorios (Av. Costanera 2650, San Miguel)",
  garantias:
    "Carta fianza bancaria solidaria, irrevocable, incondicional y de realización automática por el 10 % del valor contractual anual (fiel cumplimiento)\n" +
    "Póliza de responsabilidad civil extracontractual por US$ 100,000 durante la vigencia del contrato\n" +
    "Póliza de deshonestidad por US$ 100,000 (12 meses renovables, endosada a cada institución, emitida por empresa supervisada por la SBS)\n" +
    "Copia del recibo de pago de ambas pólizas\n" +
    "SCTR salud y pensión del personal\n" +
    "Vigencia de poderes del representante legal (no mayor a 90 días) y copia de su DNI",
  condiciones:
    "Observaciones o fallas del mantenimiento: subsanar en no más de 48 horas; si no, hay penalidad\n" +
    "La UPC puede terminar el contrato sin expresión de causa avisando con 5 días calendario\n" +
    "Termina si un caso fortuito o fuerza mayor impide el servicio por más de 30 días calendario\n" +
    "Al final del contrato, el proveedor debe transferir el control del servicio desde 30 días antes, si la UPC lo pide\n" +
    "Prórroga solo con adenda firmada por ambas partes\n" +
    "Reajuste por IPC solo excepcional: a pedido escrito del proveedor y con conformidad previa de la UPC; nunca automático ni retroactivo\n" +
    "No puede subcontratar sin autorización escrita de la UPC; no puede prestar servicios fuera del contrato sin OC previa\n" +
    "Personal sin antecedentes penales ni policiales y con evaluación psicológica aprobada; cumplir la Ley 29783 (SST)\n" +
    "Tarifas fijas durante la vigencia (precios de cierre del Anexo 02 de la carta de adjudicación)",
  representante: "Omar Max Vega Kajjak, gerente general",
  contacto_proveedor: "Tomas Alvarado (talvarado@hvc.com.pe) · Luis Vega (lvega@hvc.com.pe)",
  contacto_upc: "Paul H. León Acuña (paul.leon@upc.pe) · Gerson Humberto H. Cortez Valencia (gerson.cortez@upc.pe)",
  notas:
    "Firmado por la UPC el 06/04/2026 (Diego Vega Castro-Sayán) y el 07/04/2026 (Milagros Morgan); el plazo de 24 meses se cuenta desde la firma " +
    "(en PeopleSoft: del 06/04/2026 al 05/04/2028). " +
    "Carta de adjudicación del 02/03/2026. Monto referencial: puede variar según el inventario real de equipos.",
  penalidades: [
    { concepto: "Suspensión injustificada del servicio o retraso injustificado en el PAM o en los correctivos asignados", valor: "4 %" },
    { concepto: "No presentar la memoria o el informe técnico del PAM o de los correctivos a tiempo", valor: "2 %" },
    { concepto: "Instalaciones que incumplen normas técnicas nacionales u omitir las disposiciones de seguridad del local", valor: "3 %" },
    { concepto: "No portar uniforme y EPP o no traer la herramienta necesaria (por ocurrencia y por trabajador)", valor: "1 %" },
    { concepto: "Interrumpir la continuidad del negocio por causas imputables al proveedor", valor: "5 %" },
    { concepto: "Actos dolosos del personal (robos u otros delitos)", valor: "2 % + reposición o descuento del perjuicio y separación del infractor" },
  ],
  valor_agregado: [
    { concepto: "Software de mantenimiento y servicios (Protecnus) con accesos para la UPC", monto: 15650 },
    { concepto: "Software de servicio de las marcas VRV y VRF (Daikin, LG, Midea, Samsung)", monto: 16000 },
    { concepto: "Capacitaciones en HVAC al personal técnico y administrativo", monto: 9000 },
    { concepto: "Capacitación en sistemas chiller y plantas de agua helada", monto: 6500 },
  ],
  tarifas_preventivo: ([
    ["Fancoil de agua helada", 1013, 60], ["Expansión directa", 467, 88], ["Extractores de aire", 312, 63], ["Extractor de aire", 209, 63],
    ["Equipo VRV evaporador", 172, 60], ["Cortina de aire", 111, 44], ["Equipo VRV evaporador Daikin", 96, 60], ["Inyector de aire", 67, 120],
    ["Equipo VRV condensador", 50, 175], ["Equipo VRV evaporador", 38, 60], ["Presurización de escalera", 25, 163], ["Inyector de aire", 25, 90],
    ["Equipo VRV evaporador LG", 20, 60], ["Extractor de monóxido", 20, 128], ["Equipo VRV condensador Daikin", 14, 175], ["Equipo VRV evaporador Toshiba", 11, 60],
    ["Bomba primaria", 10, 123], ["Equipo VRV evaporador tipo casete CIAC", 10, 60], ["Chiller", 9, 1800], ["Bomba secundaria", 6, 153],
    ["Equipo VRV condensador", 6, 175], ["UMA (unidad manejadora de aire)", 4, 93], ["Equipo VRV condensador Toshiba", 3, 108], ["Bomba de condensado", 3, 170],
    ["Presurización de escalera", 3, 163], ["Inyector de aire", 2, 85], ["Equipo VRV condensador CIAC", 2, 175], ["Equipo VRV condensador LG", 2, 63],
    ["Torre de enfriamiento", 2, 1400],
  ] as [string, number, number][]).map(([equipo, cantidad, precio]) => ({ equipo, cantidad, precio, visitas: 4 })),
  tarifas_correctivo: conArticulos([
    ...tc("Presurización de escaleras / extractor de monóxido", [
      ["Rebobinado de motores de ventiladores", "Motores de hasta 20 kW; incluye cambio de rodamientos si se requiere", "Fabricante local", "Local", 1, 2900],
      ["Cambio de variadores", "Incluye el variador", "Danfoss", "Dinamarca", 1, 4100],
      ["Cambio de sensores de presión diferencial", "Incluye sensor 4-20 mA", "Dwyer", "EE. UU.", 1, 800],
      ["Cambio de filtros de malla", "", "Fabricación nacional", "Perú", 1, 190],
      ["Cambio de interruptores o contactores quemados", "Mismo amperaje, polos, curva y tensión de bobina", "Schneider Electric", "Alemania", 1, 790],
      ["Cambio de rodamientos, fajas y chumaceras", "Alineación con láser o reloj comparador", "FAG / Optibelt", "Brasil", 1, 2100],
      ["Balanceo dinámico de poleas", "Incluye la polea", "Herramientas Fluke", "EE. UU.", 1, 1600],
      ["Cambio de sensor de flujo", "Incluye el sensor", "Dwyer", "EE. UU.", 1, 500],
      ["Cambio de sensores de monóxido", "Incluye sensor de 220 V", "CMS", "Italia", 1, 970],
      ["Cambio de actuador o dámper", "", "Belimo", "Suiza", 1, 1500],
      ["Cambio de variadores", "Repetido en el contrato: tiene su propio artículo en PeopleSoft", "Danfoss", "Dinamarca", 1, 4100],
      ["Cambio de ductos", "Hasta 3 m de ducto de 24\" x 24\"", "Fabricación nacional", "Perú", 1, 120],
      ["Cambio de componentes eléctricos en tableros de control", "Mismo amperaje, polos, curva y tensión de bobina", "Schneider Electric", "Alemania", 1, 520],
    ]),
    ...tc("VRV (condensador y evaporador)", [
      ["Reparación de fugas de gas refrigerante", "Incluye 4 balones de 13,6 kg de R410A y 8 m³ de nitrógeno", "Refrigerante R410A", "China", 30, 4200],
      ["Falla en válvulas de expansión electrónicas (EEV)", "Incluye la válvula", "Samsung / LG / Midea / Daikin", "Corea / Japón", 1, 3200],
      ["Cambio de compresores dañados", "", "Samsung / LG / Midea / Daikin", "Corea / Japón", 1, 8100],
      ["Reparación de placas electrónicas", "Incluye la tarjeta", "Reparación local", "Local", 1, 6900],
      ["Cambio de sensores de temperatura y presión", "", "Samsung / LG / Midea / Daikin", "Corea / Japón", 1, 1400],
      ["Cambio de bomba de condensado", "Bomba de tanque alto", "Sauermann", "China", 1, 509],
      ["Reparación de bandeja de condensado", "Sellado con undercoating y prueba de estanqueidad", "Reparación local", "Local", 1, 350],
      ["Cambio de válvulas tipo bola (1/2\", 3/4\", 1\")", "", "Danfoss", "Dinamarca", 1, 900],
      ["Reparación de fugas de refrigerante", "Incluye gas R22, R32 o R410A y nitrógeno", "Refrigerante R410A", "China", 30, 5200],
      ["Cambio de filtros de malla", "", "Fabricación nacional", "Perú", 1, 190],
    ]),
    ...tc("Chiller y bombas", [
      ["Reparación de fugas de refrigerante en condensadores y evaporadores", "Incluye 4 balones de 13,6 kg de R410A y 8 m³ de nitrógeno", "Chemours", "China", 30, 9400],
      ["Fallas en bombas de agua helada o de condensado", "Sellos, rodamientos y alineamiento láser; bombas de hasta 20 HP", "Taco", "EE. UU.", 1, 7490],
      ["Cambio de acoples de bombas", "Incluye acople flexible y alineamiento láser", "Taco", "EE. UU.", 1, 3800],
      ["Cambio de aceite de chiller", "No incluye el aceite", "York", "EE. UU.", 1, 1600],
      ["Cambio de sensores", "", "York", "EE. UU.", 1, 2400],
      ["Cambio de manómetros", "", "Winters", "EE. UU.", 1, 350],
      ["Balanceo dinámico de ejes de bombas", "", "Herramientas Fluke", "EE. UU.", 1, 1100],
      ["Reparación de válvulas multipropósito", "Hasta 10\"", "Taco", "EE. UU.", 1, 2900],
      ["Reparación de arrancadores sólidos", "Mano de obra; dentro de la bolsa de variables", "Danfoss", "Dinamarca", 1, 1100],
      ["Compresores quemados o trabados", "Mano de obra del cambio de compresor; dentro de la bolsa de variables", "York", "EE. UU.", 1, 5200],
      ["Daños en intercambiadores de calor", "Dentro de la bolsa de variables", "Local", "Local", 1, 7000],
      ["Problemas eléctricos en tableros", "Mismo amperaje, polos, curva y tensión de bobina", "Schneider Electric", "Alemania", 1, 900],
      ["Cambio de fajas de torres de enfriamiento", "Incluye la faja; alineamiento láser o reloj comparador", "Optibelt", "Brasil", 1, 470],
      ["Lavado químico del condensador del chiller", "Dentro de la bolsa de variables", "Nexol", "China", 1, 3000],
      ["Fallas en controles electrónicos", "", "York", "EE. UU.", 1, 3200],
    ]),
    ...tc("Fancoils de agua helada", [
      ["Cambio de filtros de malla", "", "Fabricación nacional", "Perú", 1, 190],
      ["Reparación de fugas de agua helada", "Dentro de la bolsa de variables", "Local", "Local", 1, 700],
      ["Cambio de bombas de condensado", "Bomba de tanque alto", "Sauermann", "China", 1, 520],
      ["Cambio de ventiladores o rodamientos", "", "CGI", "China", 1, 550],
      ["Cambio de termostatos", "", "Honeywell", "EE. UU.", 1, 590],
      ["Reparación de bandeja de condensado", "", "Fabricación nacional", "Perú", 1, 320],
      ["Cambio de válvulas de doble vía", "Incluye la válvula y hasta 1 m de aislamiento térmico", "Honeywell", "EE. UU.", 1, 600],
      ["Cambio de vitaulicas", "Dentro de la bolsa de variables", "Bray", "EE. UU.", 1, 1300],
      ["Cambio de aislamiento térmico", "Por metro", "Huamei", "China", 1, 88],
      ["Cambio de filtro de agua", "", "Winters", "Canadá", 1, 350],
      ["Cambio de llave de paso", "", "Cimbal", "Italia", 1, 560],
      ["Cambio de sensores de caudal o temperatura", "", "Dwyer", "EE. UU.", 1, 420],
    ]),
    ...tc("Ventilación mecánica", [
      ["Rebobinado de motores de ventiladores", "Motores de 5,7 HP", "Fabricación nacional", "Perú", 1, 800],
      ["Cambio de variador", "", "Danfoss", "Dinamarca", 1, 2600],
      ["Cambio de sensores de presión diferencial", "", "Dwyer", "EE. UU.", 1, 850],
      ["Cambio de filtros de malla", "Filtro de malla sintética con marco galvanizado, 100 x 80 cm", "Fabricación nacional", "Perú", 1, 190],
      ["Cambio de interruptores o contactores quemados", "Mismo amperaje, polos, curva y tensión de bobina", "Schneider Electric", "Alemania", 1, 600],
      ["Cambio de rodamientos, fajas y chumaceras", "Alineación con láser o reloj comparador", "FAG / Optibelt", "Brasil", 1, 1200],
      ["Balanceo dinámico de poleas", "", "Herramientas Fluke", "EE. UU.", 1, 600],
      ["Cambio de componentes eléctricos en tableros de control", "Relés, ITM y pilotos; incluye relé térmico de 12 A", "Schneider Electric", "Alemania", 1, 600],
      ["Balanceo dinámico de ejes", "", "Herramientas Fluke", "EE. UU.", 1, 1500],
    ]),
    ...tc("Split piso-techo", [
      ["Cambio de filtro secador", "", "CGI", "China", 1, 450],
      ["Cambio de compresor", "Equipos de hasta 18 000 BTU/h", "Sanyo / Panasonic", "China", 1, 1600],
      ["Cambio de tarjeta principal", "", "Honeywell", "EE. UU.", 1, 1150],
      ["Cambio de termostato", "", "Honeywell", "EE. UU.", 1, 470],
      ["Cambio de rodamientos", "", "FAG / Optibelt", "Brasil", 1, 420],
      ["Cambio de filtros de malla", "", "Fabricación nacional", "Perú", 1, 160],
      ["Reparación de fugas de refrigerante", "Incluye R410A y nitrógeno", "Refrigerante R410A", "China", 6, 1600],
      ["Cambio de bomba de condensado", "", "Sauermann", "China", 1, 520],
      ["Reparación de drenaje de condensado", "Trampa de PVC y unión universal", "Fabricación nacional", "Perú", 1, 290],
    ]),
    ...tc("UMA (unidad manejadora de aire)", [
      ["Cambio de filtros de malla", "", "Fabricación nacional", "Perú", 1, 190],
      ["Cambio de filtros EPE / MERV", "Dentro de la bolsa de variables", "SKF", "China", 1, 260],
      ["Reparación de fugas de refrigerante", "Incluye R410A y nitrógeno", "Refrigerante R410A", "China", 6, 1900],
      ["Cambio de rodamientos, fajas y chumaceras", "", "FAG / Optibelt", "Brasil", 1, 1600],
      ["Cambio de electroválvula", "", "Belimo", "Suiza", 1, 390],
      ["Cambio de sensores de caudal o temperatura", "", "Daikin", "Japón", 1, 405],
      ["Cambio de componentes del tablero de control", "Mismo amperaje, polos, curva y tensión de bobina", "Schneider Electric", "Alemania", 1, 580],
      ["Correctivo de bandejas de drenaje y condensado", "", "Fabricación nacional", "Perú", 1, 315],
      ["Cambio de ductos", "Hasta 1 m de ducto de 24\" x 24\" en plancha galvanizada de 0,6 mm; sin aislamiento", "Fabricación nacional", "Perú", 1, 270],
    ]),
  ]),
  peoplesoft: {
    contrato: "0000000000000000000001785", unidad: "UPC", comprador: "Andrés Becerra", administrador: "Giamcarlo Reátegui Ruiz",
    subcategoria: "S030708 · Mantenimiento y reparación de calefacción, ventilación y aire acondicionado",
    monto: 852268, con_igv: false, inicio: "2026-04-06", fin: "2028-04-05", renovacion: "No",
    hoja_ruta: "Hoja de Ruta - HVC - UPC - Correctivos 01 (nuevo contrato; concepto: Servicio de Mantenimiento FM de Climatización)",
  },
};

/** Puesto de personal destacado por el proveedor (contratos de servicios in house). */
export type PuestoContrato = { puesto: string; cantidad: number | null; tarifa: number | null; detalle: string };

/**
 * Contrato de Prestación de Servicios Técnicos In House (Servicios Directos, SD) con Sodexo Perú S.A.C.:
 * Anexo 1 (partes, alcance, plazos, sedes, condiciones económicas), Anexo 2 (garantías y penalidades),
 * carta de adjudicación del 07/12/2023 (Anexos 01 y 02) y Anexo 6 (KPIs SD). Se registra solo en el campus principal.
 */
export const CONTRATO_SODEXO_SD: Contrato = {
  numero: "SD In House 2024",
  proveedor: "Sodexo Perú S.A.C.",
  ruc: "20414766308",
  servicio: "Servicios técnicos in house (Servicios Directos – SD)",
  categoria: "Técnicos in house (facility management)",
  descripcion:
    "Personal técnico calificado propio destacado en los campus y sedes de la UPC (técnicos multitask de 12 h diarias, 6 días a la semana, más un " +
    "coordinador), con sus herramientas, equipos de medición, EPP y uniformes. A pedido de la UPC: suministro de materiales según tarifario y " +
    "mantenimientos correctivos aprobados con orden de compra. Atención 24 x 7 para emergencias.",
  instituciones: "UPC (licitación conjunta con UPN, Cibertec y Laureate)",
  firma: "2024-03-13",
  inicio: "2024-03-13",
  fin: "2026-03-13",
  plazo_meses: 24,
  monto: 2459088.96,
  monto_upc: 2459088.96,
  equipos_upc: null,
  pago:
    "Mensual, a 60 días de ingresada la factura en la ORD. Antes, preliquidación del mes vencido por campus con informe de gestión mensual " +
    "(evaluación de KPIs SD, riesgos y mantenimiento predictivo), personal destacado con descuentos por tardanza e inasistencia, y materiales " +
    "adicionales a precios de tarifario con la aprobación del responsable del campus; con eso se emite el acta de conformidad.",
  sedes: CONTRATO_HV_COMERCIAL.sedes,
  garantias:
    "Carta fianza bancaria solidaria, irrevocable, incondicional y de realización automática por el 10 % del valor contractual anual (vigencia 1 año, renovar 30 días antes de vencer)\n" +
    "Póliza de responsabilidad civil extracontractual por US$ 1,000,000 durante la vigencia del contrato\n" +
    "Póliza de deshonestidad por US$ 500,000 (12 meses renovables, endosada a la UPC; aseguradora supervisada por la SBS)\n" +
    "Copia de los recibos de pago de ambas pólizas\n" +
    "SCTR salud y pensión del personal\n" +
    "Todo se entrega en 15 días desde la firma; no entregarlo o no renovarlo es causal de resolución",
  condiciones:
    "Emergencias (riesgo para personas, instalaciones o continuidad del negocio): atención en máximo 1 hora; 3 líneas telefónicas 24 h los 365 días\n" +
    "Averías tipo A (urgente: clases, eventos o vida humana), B (prioritaria) y C (normal); la UPC puede subir la prioridad (INDECI, SUNEDU, visitas VIP) dejando constancia\n" +
    "Materiales no tarifados: hasta S/ 1,000 con 1 cotización; hasta S/ 2,000 con 2; hasta S/ 4,000 con 3; más de S/ 4,000 solo con orden de compra\n" +
    "Daños causados por su personal: reponer en 5 días hábiles\n" +
    "Garantía: vicios ocultos 1 año desde la última conformidad; repuestos 6 meses; cada servicio 3 meses\n" +
    "Reubicar técnicos entre sedes en 3 días hábiles; aumentar o reducir puestos en 15 días hábiles\n" +
    "Cambios de personal solo con aprobación de la UPC; la UPC puede pedir retirar a un trabajador; reemplazos inmediatos por vacaciones o descanso médico\n" +
    "Documentos del personal antes de empezar: CV, antecedentes policiales (máx. 1 mes), screening de antecedentes penales (10 %), certificado de salud, ESSALUD/EPS, ONP/AFP\n" +
    "Capacitaciones trimestrales obligatorias: procedimientos de la UPC, SST, uso de EPP y primeros auxilios\n" +
    "Herramientas mínimas por técnico (multímetro, pinza amperimétrica, megóhmetro, cámara termográfica, pirómetro, escaleras certificadas…) con calibración trazable a INACAL a pedido\n" +
    "Registro electrónico de asistencia y reporte mensual a la UPC\n" +
    "La UPC puede terminar sin causa con 30 días de aviso; el proveedor, con 90 días\n" +
    "Termina si un caso fortuito o fuerza mayor impide el servicio por más de 30 días\n" +
    "Prórroga de 12 meses solo con acuerdo escrito; cambios por sueldo mínimo o IPC requieren aprobación de Compras Laureate\n" +
    "Los 3 primeros meses no se aplicaron penalidades por KPIs (aprendizaje)",
  representante: "Juan Nicolás Montoya Bamberger, representante legal",
  contacto_proveedor: "Roxana Byrne, gerente de operaciones (roxana.byrne@sodexo.com)",
  contacto_upc: "Carlos Eduardo E. Rivero Palomino, gerente sr. de operaciones (carlos.rivero@upc.pe) · Paul H. León Acuña, jefe de mantenimiento (paul.leon@upc.pe)",
  notas:
    "Carta de adjudicación del 07/12/2023. Firmado por Sodexo el 28/02/2024 y por la UPC el 29/02/2024 y el 13/03/2024; el plazo de 24 meses se " +
    "cuenta desde la firma, así que venció el 13/03/2026 salvo prórroga (12 meses, hasta el 13/03/2027) firmada por escrito: confirmar la adenda. " +
    "Valor referencial: S/ 102,462.04 al mes con IGV (20 técnicos y el coordinador); se paga solo lo prestado, según la preliquidación.",
  penalidades: [
    { concepto: "Suspensión injustificada del servicio o retraso injustificado en los trabajos asignados", valor: "4 %" },
    { concepto: "Instalaciones que incumplen normas y reglamentos técnicos, u omitir las disposiciones de seguridad del local", valor: "3 %" },
    { concepto: "No portar uniforme y EPP o no traer la herramienta necesaria (por ocurrencia y por trabajador)", valor: "1 %" },
    { concepto: "Tardanza o falta injustificada de un técnico (por trabajador)", valor: "1 %" },
    { concepto: "Interrumpir la continuidad del negocio por causas imputables al proveedor", valor: "5 %" },
    { concepto: "Actos dolosos del personal (robos u otros delitos)", valor: "2 % + reposición o descuento del perjuicio y separación del infractor" },
    { concepto: "KPI · Cumplimiento de inspecciones (checklist) por debajo del 95 % en el mes", valor: "3 %" },
    { concepto: "KPI · Atención de correctivos y emergencias a tiempo por debajo del 95 %", valor: "3 %" },
    { concepto: "KPI · Paralización de actividades por fallas de mantenimiento o respuesta de más de 15 minutos", valor: "5 % del rubro asociado a la falla" },
    { concepto: "KPI · Informe mensual de indicadores fuera de los 5 primeros días hábiles", valor: "2 %" },
    { concepto: "KPI · Uniformes y EPP: 5 observaciones críticas con foto en el mes", valor: "1 %" },
    { concepto: "KPI · Equipos, herramientas y materiales: 5 observaciones críticas con foto en el mes", valor: "2 %" },
    { concepto: "KPI · Documentación legal del personal incompleta", valor: "1 %" },
    { concepto: "KPI · Ausentismo: se descuenta el salario del ausente; con más de 5 ausencias en el mes, además", valor: "1 %" },
  ],
  valor_agregado: [
    { concepto: "Ahorro del 2 % a partir del mes 13", monto: null },
    { concepto: "Software de gestión (ahorro estimado de S/ 63,000 al año)", monto: 63000 },
    { concepto: "Gestión de proveedores para el mantenimiento correctivo", monto: null },
    { concepto: "Gestión del mantenimiento con indicadores", monto: null },
    { concepto: "Soporte de backoffice (equipo de más de 250 personas)", monto: null },
  ],
  personal: [
    { puesto: "Técnico multitask in house", cantidad: 20, tarifa: 4625.31, detalle: "12 h diarias, 6 días a la semana; tarifa mensual por técnico con IGV" },
    { puesto: "Coordinador", cantidad: 1, tarifa: 9955.92, detalle: "Coordinación del servicio; costo mensual con IGV" },
  ],
  tarifas_preventivo: [],
  tarifas_correctivo: [],
};

/** Tipos de elementos de seguridad que se cuentan en el plano (por el nombre del bloque de AutoCAD). */
export const TIPOS_SEGURIDAD: { tipo: string; grupo: string; re: RegExp }[] = [
  { tipo: "Zona segura en caso de sismo", grupo: "Señalización", re: /ZONA\s*_?SEGUR|ZONA\s*DE\s*SEGUR/ },
  { tipo: "Punto de reunión", grupo: "Señalización", re: /REUNION/ },
  { tipo: "Ruta de evacuación (flecha)", grupo: "Señalización", re: /FLECHA|RUTA|EVACU|ESCAPE/ },
  { tipo: "Salida / salida de emergencia", grupo: "Señalización", re: /SALIDA|EXIT/ },
  { tipo: "Extintor (señal o equipo)", grupo: "Equipos contra incendio", re: /EXTINT|EXTIN|\bPQS\b|\bCO2\b|^S-?EXT/ },
  { tipo: "Gabinete contra incendio", grupo: "Equipos contra incendio", re: /GABINETE|\bGCI\b|MANGUERA/ },
  { tipo: "Rociador", grupo: "Equipos contra incendio", re: /ROCIAD|SPRINK/ },
  { tipo: "Luz de emergencia", grupo: "Equipos de emergencia", re: /L\.?\s?E\.?$|LUZ.{0,6}EMERG|LUCES?\s*DE\s*EMERG|S-L\.?E/ },
  { tipo: "Detector de humo o temperatura", grupo: "Detección y alarma", re: /DETECT|HUMO|TEMPERAT/ },
  { tipo: "Pulsador o estación manual", grupo: "Detección y alarma", re: /PULSAD|ESTACION\s*MANUAL|PULL/ },
  { tipo: "Alarma, sirena o luz estroboscópica", grupo: "Detección y alarma", re: /ALARMA|SIRENA|ESTROB|STROBE/ },
  { tipo: "Ascensor (no usar en emergencia)", grupo: "Señalización", re: /ASCENSOR|ASENSOR|ELEVADOR/ },
  { tipo: "Riesgo eléctrico", grupo: "Señalización", re: /RIESGO\s*_?ELEC|ELECTRIC|ALTA\s*TENSION/ },
  { tipo: "Prohibido fumar", grupo: "Señalización", re: /FUMAR/ },
  { tipo: "Otras prohibiciones", grupo: "Señalización", re: /PROHIB|NO\s*(USAR|PASAR|INGRES)/ },
  { tipo: "Obligación (EPP, mantener cerrado…)", grupo: "Señalización", re: /OBLIG|MANTENER|USO\s*DE/ },
  { tipo: "Advertencia (piso mojado, caída…)", grupo: "Señalización", re: /ADVERT|CUIDADO|ATENCION|PELIGRO|PRECAUC/ },
  { tipo: "Primeros auxilios / botiquín", grupo: "Equipos de emergencia", re: /BOTIQ|AUXILIO|CAMILLA/ },
  { tipo: "Cartel de aforo", grupo: "Señalización", re: /AFORO/ },
];
/** Tipo de un bloque según su nombre (o la capa), o null si no es un elemento de seguridad conocido. */
export function tipoSeguridad(bloque: string, capa = ""): string | null {
  const n = sinTildes(bloque).toUpperCase();
  for (const t of TIPOS_SEGURIDAD) if (t.re.test(n)) return t.tipo;
  const c = sinTildes(capa).toUpperCase();
  if (/SENAL|SEGURIDAD|EVACU|INCENDIO|ITSE/.test(c) && !/^\*/.test(bloque)) return null; // en capa de seguridad, sin tipo: lo decide la persona
  return null;
}
export const grupoSeguridad = (tipo: string) => TIPOS_SEGURIDAD.find((t) => t.tipo === tipo)?.grupo ?? "Otros";

/** Lo que se guarda del plano de seguridad: conteos por bloque y nivel (no la geometría). */
export type PlanoSeguridad = {
  archivo: string;
  /** Bloques del plano: nombre, capa más usada, tipo (automático o el que eligió la persona) y conteo por nivel. */
  bloques: { bloque: string; capa: string; tipo: string | null; porNivel: Record<string, number> }[];
  /** Niveles encontrados (títulos «PLANTA PRIMER PISO», «SÓTANO 2»…), en orden. */
  niveles: string[];
  /** Tipos elegidos a mano para bloques que la app no reconoció (o reconoció mal). */
  mapa?: Record<string, string>;
  cargado?: string;
};

/** Nivel normalizado de un título de plano: «PLANTA DEL TERCER PISO - PABELLÓN A» → «Pab. A · Piso 3». */
export function nivelDeTitulo(texto: string): string | null {
  const t = sinTildes(texto).toUpperCase().replace(/\s+/g, " ");
  const ord: Record<string, number> = {
    PRIMER: 1, PRIMERO: 1, SEGUNDO: 2, TERCER: 3, TERCERO: 3, CUARTO: 4, QUINTO: 5, SEXTO: 6, SEPTIMO: 7, OCTAVO: 8, NOVENO: 9, DECIMO: 10,
  };
  let nivel = "";
  let m = /(SOTANO|SEMISOTANO)\s*(?:N[°º]?\s*)?(\d+)?/.exec(t);
  if (m) nivel = m[1] === "SEMISOTANO" ? "Semisótano" : `Sótano ${m[2] ?? "1"}`;
  else if ((m = /\b(\d{1,2})\s*(?:°|º|ER|DO|RO|TO|VO|NO|MO)?\s*(?:NIVEL|PISO)\b/.exec(t))) nivel = `Piso ${Number(m[1])}`;
  else if ((m = /\b(PRIMER|PRIMERO|SEGUNDO|TERCER|TERCERO|CUARTO|QUINTO|SEXTO|SEPTIMO|OCTAVO|NOVENO|DECIMO)\s+(?:NIVEL|PISO)\b/.exec(t))) nivel = `Piso ${ord[m[1]]}`;
  else if ((m = /\bPISO\s*(\d{1,2})\b/.exec(t))) nivel = `Piso ${Number(m[1])}`;
  else if (/AZOTEA|TECHO/.test(t)) nivel = "Azotea";
  if (!nivel) return null;
  const p = /PABELL?ON\s*"?([A-C])\b/.exec(t);
  return p ? `Pab. ${p[1]} · ${nivel}` : nivel;
}
/** Orden de los niveles: sótanos (más profundo primero), pisos y azotea; por pabellón. */
export function ordenNivel(n: string): string {
  const pab = /Pab\. ([A-C])/.exec(n)?.[1] ?? "Z";
  const s = /Sótano (\d+)/.exec(n);
  const p = /Piso (\d+)/.exec(n);
  const k = s ? 50 - Number(s[1]) : /Semisótano/.test(n) ? 55 : p ? 60 + Number(p[1]) : /Azotea/.test(n) ? 99 : 98;
  return `${pab}${String(k).padStart(3, "0")}`;
}


// ───────── Plan de mantenimiento preventivo por equipo ─────────

/**
 * Un plan agrupa equipos del inventario (por sistema y tipos, más los agregados a mano y menos los
 * quitados) con una frecuencia, el mes en que empieza el ciclo y la lista de tareas (checklist).
 */
export type PlanPreventivo = {
  nombre: string;
  sistema: string;
  tipos: string[];
  codigos: string[];
  excluidos: string[];
  frecuencia_meses: number;
  /** Mes (1-12) en que toca la primera visita del año; después cada `frecuencia_meses`. */
  mes_inicio: number;
  tareas: string[];
  responsable: string;
  activo: boolean;
  notas?: string;
};
export const RESULTADOS_PREVENTIVO = ["Conforme", "Con observación", "Requiere correctivo"] as const;
/** Una visita registrada: cubre uno o varios equipos del plan en la misma fecha. */
export type EjecucionPreventivo = {
  plan_id: number;
  codigos: string[];
  fecha: string;
  /** Índices de las tareas del checklist que se hicieron, y cuántas tenía el plan en ese momento. */
  hechas: number[];
  total: number;
  resultado: (typeof RESULTADOS_PREVENTIVO)[number];
  tecnico?: string;
  nota?: string;
  enlace?: string;
};
export const FRECUENCIAS_PLAN: { meses: number; texto: string }[] = [
  { meses: 1, texto: "Mensual" }, { meses: 2, texto: "Bimestral" }, { meses: 3, texto: "Trimestral" }, { meses: 4, texto: "Cuatrimestral" },
  { meses: 6, texto: "Semestral" }, { meses: 12, texto: "Anual" }, { meses: 24, texto: "Cada 2 años" },
];
export const textoFrecuencia = (m: number) => FRECUENCIAS_PLAN.find((f) => f.meses === m)?.texto ?? `Cada ${m} meses`;
export const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Set", "Oct", "Nov", "Dic"];

const normalizarTexto = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
type EquipoPlan = { codigo: string; sistema?: string; tipo?: string };
/** ¿El equipo entra en el plan? (por sistema y tipos, o agregado a mano; nunca si se quitó). */
export function equipoEnPlan(p: Pick<PlanPreventivo, "sistema" | "tipos" | "codigos" | "excluidos">, e: EquipoPlan): boolean {
  if (p.excluidos.includes(e.codigo)) return false;
  if (p.codigos.includes(e.codigo)) return true;
  if (!p.sistema) return false;
  if (normalizarTexto(e.sistema ?? "") !== normalizarTexto(p.sistema)) return false;
  return p.tipos.length === 0 || p.tipos.some((t) => normalizarTexto(t) === normalizarTexto(e.tipo ?? ""));
}

/** Meses del año (1-12) en que toca visita según la frecuencia y el mes de inicio. */
export function mesesProgramados(p: Pick<PlanPreventivo, "frecuencia_meses" | "mes_inicio">): number[] {
  const f = Math.max(1, p.frecuencia_meses);
  if (f > 12) return [p.mes_inicio];
  return Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => (((m - p.mes_inicio) % f) + f) % f === 0);
}

export type EstadoVisita = "hecha" | "pendiente" | "atrasada" | "no_realizada" | "futura";
/**
 * Estado de cada visita programada de un equipo en el año: «hecha» si hay una ejecución entre ese mes y el
 * mes anterior a la siguiente visita; si no, «pendiente» (mes actual), «atrasada» (ya pasó su mes pero aún
 * está dentro de su plazo), «no_realizada» (pasó el plazo) o «futura».
 */
export function visitasDelAnio(
  p: Pick<PlanPreventivo, "frecuencia_meses" | "mes_inicio">,
  fechas: string[],
  anio: number,
  hoy: string
): { mes: number; estado: EstadoVisita; fecha?: string }[] {
  const f = Math.max(1, p.frecuencia_meses);
  const mesHoy = Number(hoy.slice(0, 4)) * 12 + Number(hoy.slice(5, 7));
  return mesesProgramados(p).map((mes) => {
    const ini = anio * 12 + mes;
    const fin = ini + Math.min(f, 12) - 1;
    const hecha = fechas.filter((x) => {
      const k = Number(x.slice(0, 4)) * 12 + Number(x.slice(5, 7));
      return k >= ini && k <= fin;
    }).sort()[0];
    if (hecha) return { mes, estado: "hecha" as const, fecha: hecha };
    if (ini > mesHoy) return { mes, estado: "futura" as const };
    if (ini === mesHoy) return { mes, estado: "pendiente" as const };
    return { mes, estado: fin >= mesHoy ? ("atrasada" as const) : ("no_realizada" as const) };
  });
}

/** Plantillas para crear planes desde el inventario (frecuencias y tareas de referencia, ajustables). */
export const PLANTILLAS_PLAN: { patron: RegExp; frecuencia_meses: number; tareas: string[] }[] = [
  { patron: /SPLIT|VRV|VRF|EXPANSION DIRECTA|AIRE ACONDICIONADO/, frecuencia_meses: 3, tareas: ["Limpieza o cambio de filtros", "Limpieza de serpentines (evaporador y condensador)", "Revisión y limpieza de bandeja y drenaje", "Medición de presiones y temperatura de salida", "Ajuste de conexiones eléctricas y medición de amperaje", "Prueba de funcionamiento y control remoto"] },
  { patron: /AGUA HELADA|FAN ?COIL|CHILLER|MANEJADORA|UMA\b/, frecuencia_meses: 3, tareas: ["Limpieza o cambio de filtros", "Limpieza de serpentín y bandeja de condensado", "Revisión de válvulas y fugas en tuberías de agua helada", "Revisión de motor y ventilador (ruido, vibración)", "Ajuste de conexiones eléctricas", "Prueba de funcionamiento y termostato"] },
  { patron: /BOMBA/, frecuencia_meses: 3, tareas: ["Revisión de ruido y vibración", "Revisión de sello mecánico y fugas", "Medición de presión de descarga", "Medición de amperaje y aislamiento del motor", "Lubricación de rodamientos (si aplica)", "Prueba del tablero de control y alternancia"] },
  { patron: /TABLERO/, frecuencia_meses: 6, tareas: ["Termografía del tablero", "Ajuste de bornes y barras", "Limpieza interior (sin polvo ni objetos)", "Prueba de interruptores diferenciales (botón de prueba)", "Revisión de rotulado y directorio de circuitos", "Revisión de puesta a tierra"] },
  { patron: /LUZ|LUCES|EMERGENCIA/, frecuencia_meses: 1, tareas: ["Prueba de encendido al cortar la energía", "Revisión del indicador de carga", "Limpieza del equipo", "Prueba de autonomía (mín. 90 min) cada 6 meses"] },
  { patron: /EXTINTOR/, frecuencia_meses: 1, tareas: ["Manómetro en zona verde", "Precinto y pasador en su lugar", "Señalización visible y acceso libre", "Etiqueta de recarga y prueba hidrostática vigentes", "Sin golpes ni corrosión en el cilindro"] },
  { patron: /EXTRACTOR|INYECTOR|VENTILACION|VM -|PRESURIZ|JETFAN/, frecuencia_meses: 6, tareas: ["Limpieza de rodete y carcasa", "Revisión de rodamientos y faja", "Medición de amperaje", "Ajuste de conexiones eléctricas", "Prueba de funcionamiento y del mando automático"] },
  { patron: /GRUPO ELECTROGENO|GENERADOR/, frecuencia_meses: 1, tareas: ["Prueba en vacío (30 min)", "Nivel de combustible, aceite y refrigerante", "Estado y carga de batería", "Revisión de fugas y mangueras", "Prueba de transferencia automática (trimestral)"] },
  { patron: /DETECTOR|SENSOR|PULSADOR|SIRENA|ESTROBO|ALARMA|DETECCION/, frecuencia_meses: 6, tareas: ["Prueba de funcionamiento", "Limpieza del dispositivo", "Revisión de señal en el panel de alarma", "Revisión de rotulado y ubicación"] },
  { patron: /GABINETE CONTRA INCENDIO|ROCIADOR/, frecuencia_meses: 3, tareas: ["Manguera y pitón completos", "Válvula sin fugas y operable", "Vidrio, señalización y acceso libre", "Presión de la red"] },
  { patron: /ASCENSOR|ELEVADOR|MONTACARGA/, frecuencia_meses: 1, tareas: ["Prueba de nivelación y puertas", "Revisión de botonera e intercomunicador", "Revisión de iluminación y ventilación de cabina", "Registro del mantenimiento del proveedor"] },
];
export function plantillaPlan(sistema: string, tipo: string) {
  const t = normalizarTexto(`${tipo} ${sistema}`);
  return PLANTILLAS_PLAN.find((x) => x.patron.test(t)) ?? null;
}


// ───────── Normas técnicas de referencia para las observaciones ─────────

/** Fecha en que se revisó la vigencia de las normas (actualizar al volver a revisarlas). */
export const VIGENCIA_NORMAS_REVISADA = "2026-12-04";
/** grupo: «electrico» (diagnóstico de tableros) o «itse» (resto de la inspección ITSE). */
export type NormaTecnica = { clave: string; nombre: string; dispositivo: string; estado: string; nota?: string; aplica?: string; grupo?: "electrico" | "itse" };
/**
 * Normas con las que se diagnostican las observaciones de tableros eléctricos (planos IE-0116 e inspección
 * de tableros) y de seguridad, con su vigencia revisada a la fecha indicada. Las NTP y normas internacionales
 * son de referencia técnica (no obligatorias por sí mismas, salvo que un reglamento las exija).
 */
export const NORMAS_TECNICAS: NormaTecnica[] = [
  {
    clave: "CNE-U", nombre: "Código Nacional de Electricidad – Utilización", dispositivo: "R.M. N° 037-2006-MEM/DM",
    estado: "Vigente", nota: "No se encontró una norma que lo reemplace. Secciones usadas: 020 (prescripciones generales), 030 (conductores; Regla 030-036: tierra verde o verde con franjas amarillas), 050 (cargas y factores de demanda), 060 (puesta a tierra y enlace equipotencial), 080 (protección y control) y 150 (instalación de equipo eléctrico).",
    aplica: "Diferenciales y tomas en baños, coordinación de protecciones, cargas, barra a tierra, mandil y puerta aterrados, directorio e identificación de circuitos y conductores",
  },
  {
    clave: "RESESATE", nombre: "Reglamento de Seguridad y Salud en el Trabajo con Electricidad – 2013", dispositivo: "R.M. N° 111-2013-MEM/DM",
    estado: "Vigente · proyecto de reemplazo sin aprobar", nota: "El MINEM publicó el proyecto RESESATE-2022 (R.M. N° 142-2022-MINEM/DM); no se encontró su aprobación. Art. 29: previsiones contra contactos con partes con tensión.",
    aplica: "Tableros abiertos o con partes con tensión accesibles, mandil y puerta sin aterrar, señalización de riesgo eléctrico",
  },
  {
    clave: "EM.010", nombre: "Norma Técnica EM.010 Instalaciones eléctricas interiores (RNE)", dispositivo: "R.M. N° 083-2019-VIVIENDA",
    estado: "Vigente",
    aplica: "Planos de instalaciones (unifilares y montantes), diagrama unifilar en el tablero, diferencias entre planos",
  },
  {
    grupo: "itse", clave: "A.130", nombre: "Norma Técnica A.130 Requisitos de seguridad (RNE)", dispositivo: "D.S. N° 011-2006-VIVIENDA, modificada por D.S. N° 017-2012-VIVIENDA y R.M. N° 061-2021-VIVIENDA",
    estado: "Vigente · en proceso de modificación", nota: "El MVCS publicó para comentarios el proyecto de modificación (R.M. N° 264-2026-VIVIENDA, julio 2026). Mientras no se apruebe, rige la versión actual: revisar cuando se publique la aprobación.",
    aplica: "Respaldo de los servicios de seguridad: bombas contra incendio, presurización de escaleras, ascensores, extracción de CO y luces de emergencia",
  },
  {
    grupo: "itse", clave: "ITSE", nombre: "Reglamento de Inspecciones Técnicas de Seguridad en Edificaciones", dispositivo: "D.S. N° 002-2018-PCM, modificado por D.S. N° 064-2018-PCM",
    estado: "Vigente · nuevo reglamento en elaboración", nota: "El MVCS conformó un grupo de trabajo para proponer un nuevo reglamento (R.M. N° 173-2026-VIVIENDA, abril 2026).",
    aplica: "Observaciones del inspector ITSE: rotulado, directorio, unifilar, protecciones y puesta a tierra de los tableros",
  },
  {
    grupo: "itse", clave: "SST", nombre: "Ley N° 29783, Ley de Seguridad y Salud en el Trabajo, y su Reglamento", dispositivo: "Ley N° 29783 y D.S. N° 005-2012-TR (con sus modificatorias)",
    estado: "Vigente",
    aplica: "Marco general: identificación de peligros eléctricos y medidas de control en los tableros",
  },
  {
    clave: "NTP-IEC 60364-4-41", nombre: "Instalaciones eléctricas de baja tensión. Protección contra el choque eléctrico", dispositivo: "NTP-IEC 60364-4-41:2013 (revisada el 2024) · INACAL",
    estado: "Vigente (revisada 2024)", nota: "Norma técnica de referencia (voluntaria).",
    aplica: "Protección contra contactos directos e indirectos: diferenciales, conductor de protección, barra a tierra",
  },
  {
    clave: "NTP-IEC 60364-4-42", nombre: "Instalaciones eléctricas de baja tensión. Protección contra los efectos térmicos", dispositivo: "NTP-IEC 60364-4-42:2013 (revisada el 2024) · INACAL",
    estado: "Vigente (revisada 2024)", nota: "Norma técnica de referencia (voluntaria).",
    aplica: "Temperaturas medidas en los tableros (puntos calientes, termografía)",
  },
  {
    grupo: "itse", clave: "NTP 399.010-1", nombre: "Señales de seguridad. Símbolos gráficos y colores de seguridad. Parte 1", dispositivo: "NTP 399.010-1:2016, 3ª edición (R.D. N° 043-2016-INACAL/DN)",
    estado: "Vigente (3ª ed. 2016)", nota: "Norma técnica de referencia; el RNE pide señales que la cumplan. Confirmar en INACAL si tiene una revisión más reciente.",
    aplica: "Rótulo externo y señal de riesgo eléctrico en la puerta del tablero",
  },
  {
    clave: "NTP-IEC 60898-1", nombre: "Interruptores automáticos (ITM) para instalaciones domésticas y similares", dispositivo: "NTP-IEC 60898-1:2015 · INACAL",
    estado: "Vigente (referencia) · reglamento técnico en proyecto", nota: "PRODUCE publicó para comentarios el proyecto de Reglamento Técnico de interruptores automáticos para instalaciones domiciliarias, comerciales y similares (R.M. N° 00315-2026-PRODUCE, setiembre 2026).",
    aplica: "ITM de tableros de distribución: lo exigible es el poder de corte frente a la corriente de cortocircuito, no que sean «industriales»",
  },
  {
    clave: "NTP-IEC 60947-2", nombre: "Interruptores automáticos de baja tensión (uso industrial)", dispositivo: "NTP-IEC 60947-2:2016 · INACAL",
    estado: "Vigente (referencia)", nota: "Norma técnica de referencia (voluntaria).",
    aplica: "Llaves generales y de caja moldeada; ITM dañados por cortocircuito",
  },
  {
    clave: "IEC 61008-1", nombre: "Interruptores diferenciales sin protección contra sobrecorriente", dispositivo: "IEC 61008-1:2024 (ed. 4.0)",
    estado: "Referencia internacional", nota: "Cubre los ID de uso doméstico y similar; no define un «ID industrial».",
    aplica: "Capacidad del ID igual o mayor que su ITM; tipo AC, A o superinmunizado según la carga",
  },
  {
    clave: "NTP-IEC 60479-1", nombre: "Efectos de la corriente sobre los seres humanos y los animales domésticos", dispositivo: "NTP-IEC 60479-1:2021 (revisada el 2026) · INACAL",
    estado: "Vigente (revisada 2026)", nota: "Norma técnica de referencia (voluntaria).",
    aplica: "Fundamento de la protección diferencial de 30 mA",
  },
  {
    clave: "IEC 61439 / NTP-IEC 61439-3", nombre: "Conjuntos de aparamenta de baja tensión (tableros)", dispositivo: "IEC 61439-1/-2 y NTP-IEC 61439-3:2016 (con CT 1:2022)",
    estado: "Vigente (referencia)", nota: "La parte 3 (tableros operados por personal no calificado) está adoptada como NTP; las partes 1 y 2 son referencia internacional.",
    aplica: "Envolvente, puertas, mandiles, tapas ciegas, tren de barras, identificación",
  },
  {
    clave: "NFPA 70B", nombre: "Mantenimiento de equipos eléctricos", dispositivo: "Norma internacional NFPA",
    estado: "Referencia internacional", nota: "No es obligatoria en Perú; buena práctica para el mantenimiento preventivo y la termografía de tableros.",
    aplica: "Frecuencia del mantenimiento preventivo y criterios de termografía",
  },
  {
    grupo: "itse", clave: "Manual ITSE", nombre: "Manual de Ejecución de Inspección Técnica de Seguridad en Edificaciones", dispositivo: "R.J. N° 016-2018-CENEPRED/J",
    estado: "Vigente", nota: "Incluye la matriz de riesgos y los formatos: informe de ITSE (Anexo 7), observaciones subsanables (Anexo 7a) y acta de diligencia (Anexo 9). Las funciones ITSE pasaron al Ministerio de Vivienda.",
    aplica: "Procedimiento de la inspección, nivel de riesgo, actas y plazos para levantar observaciones",
  },
  {
    grupo: "itse", clave: "Ley 28976", nombre: "Ley Marco de Licencia de Funcionamiento (TUO)", dispositivo: "D.S. N° 163-2020-PCM",
    estado: "Vigente", nota: "Art. 3: actividades simultáneas y adicionales con declaración jurada (p. ej., cajeros automáticos).",
    aplica: "Relación entre el certificado ITSE y la licencia de funcionamiento",
  },
  {
    grupo: "itse", clave: "G.010 / G.020", nombre: "Consideraciones básicas y principios generales del RNE", dispositivo: "D.S. N° 011-2006-VIVIENDA, modificadas por R.M. N° 278-2026-VIVIENDA (25/07/2026)",
    estado: "Vigente (modificada 2026)", nota: "La modificación de 2026 refuerza el principio de seguridad del RNE.",
    aplica: "Marco general del Reglamento Nacional de Edificaciones",
  },
  {
    grupo: "itse", clave: "A.010", nombre: "Condiciones generales de diseño (RNE)", dispositivo: "D.S. N° 011-2006-VIVIENDA, modificada por D.S. N° 005-2014-VIVIENDA y R.M. N° 191-2021-VIVIENDA",
    estado: "Vigente", nota: "Las actas ITSE la citan para accesos y salidas (art. 25).",
    aplica: "Accesos, salidas, circulaciones y escaleras",
  },
  {
    grupo: "itse", clave: "A.040", nombre: "Educación (RNE)", dispositivo: "R.M. N° 068-2020-VIVIENDA (modificación integral)",
    estado: "Vigente",
    aplica: "Condiciones de diseño de ambientes educativos: aulas, laboratorios, confort e iluminación",
  },
  {
    grupo: "itse", clave: "A.120", nombre: "Accesibilidad universal en edificaciones (RNE)", dispositivo: "R.M. N° 072-2019-VIVIENDA, modificada por R.M. N° 075-2023-VIVIENDA",
    estado: "Vigente", nota: "Se complementa con la NTP 873.001:2018 (señalización braille, piso podotáctil, planos hápticos).",
    aplica: "Rampas, ascensores, SS.HH. accesibles, estacionamientos y señalización para personas con discapacidad",
  },
  {
    grupo: "itse", clave: "E.030", nombre: "Diseño sismorresistente (RNE)", dispositivo: "R.M. N° 183-2026-VIVIENDA (28/04/2026); disposición transitoria modificada por R.M. N° 217-2026-VIVIENDA",
    estado: "Vigente (modificada 2026)", nota: "Las obras con expediente aprobado antes de la modificación siguen con el texto anterior. En la ITSE se verifica el estado de la estructura (fisuras, daños, cargas no previstas).",
    aplica: "Seguridad estructural y elementos no estructurales (tabiques, falsos techos, equipos anclados)",
  },
  {
    grupo: "itse", clave: "EM.030", nombre: "Instalaciones de ventilación (RNE)", dispositivo: "R.M. N° 232-2020-VIVIENDA",
    estado: "Vigente",
    aplica: "Extracción de monóxido en estacionamientos, ventilación de SS.HH., cocinas y cuartos técnicos",
  },
  {
    grupo: "itse", clave: "EM.070", nombre: "Transporte mecánico (RNE)", dispositivo: "D.S. N° 011-2006-VIVIENDA",
    estado: "Vigente · confirmar modificatorias", nota: "No se encontró una modificación reciente; confirmar en el portal del MVCS.",
    aplica: "Ascensores: mantenimiento, certificados de operatividad y rescate",
  },
  {
    grupo: "itse", clave: "IS.010", nombre: "Instalaciones sanitarias para edificaciones (RNE)", dispositivo: "D.S. N° 011-2006-VIVIENDA, modificada por R.M. N° 0107-2025-VIVIENDA (dotaciones)",
    estado: "Vigente (modificada 2025)",
    aplica: "Agua, desagüe, agua contra incendio, cisternas y bombas",
  },
  {
    grupo: "itse", clave: "NTP 350.043-1", nombre: "Extintores portátiles: selección, distribución, inspección, mantenimiento, recarga y prueba hidrostática", dispositivo: "NTP 350.043-1 · INACAL (las actas ITSE citan la edición 2011)",
    estado: "Vigente · confirmar edición en INACAL", nota: "Junto con A.130 arts. 163 y 165: tarjeta de control, altura máxima 1,50 m, numerados, accesibles; acetato de potasio (tipo K) en cocinas.",
    aplica: "Cantidad, tipo, ubicación, señalización y mantenimiento de extintores",
  },
  {
    grupo: "itse", clave: "NFPA 10 / 13 / 20 / 25 / 72 / 101", nombre: "Extintores, rociadores, bombas contra incendio, mantenimiento de sistemas de agua, detección y alarma, código de seguridad humana", dispositivo: "Normas internacionales NFPA (citadas por A.130)",
    estado: "Referencia internacional", nota: "Obligatorias en lo que la A.130 remite a ellas.",
    aplica: "Sistema contra incendio: gabinetes, rociadores, bombas, detección, alarma y medios de evacuación",
  },
];
/** Referencias sugeridas al escribir la base normativa de una observación. */
export const BASES_SUGERIDAS = [
  "CNE-U Regla 020-132 (interruptor diferencial de 30 mA)",
  "CNE-U Regla 020-132 y Regla 150-700 (13) (tomacorrientes en baños)",
  "CNE-U Sección 080 (protección y control: coordinación de protecciones)",
  "CNE-U Sección 050 (cargas de circuitos y factores de demanda)",
  "CNE-U Sección 060 (puesta a tierra y enlace equipotencial)",
  "CNE-U Sección 020 (identificación de circuitos en tableros)",
  "RESESATE (R.M. 111-2013-MEM/DM) art. 29 (protección contra contactos con partes con tensión)",
  "NTP-IEC 60364-4-41 (protección contra el choque eléctrico)",
  "NTP-IEC 60364-4-42 (protección contra efectos térmicos / temperatura)",
  "NTP 399.010-1 (señalización de riesgo eléctrico)",
  "CNE-U Regla 030-036 (color de conductores: tierra verde o verde/amarillo)",
  "NTP-IEC 60898-1 (interruptores termomagnéticos)",
  "IEC 61008-1 (interruptores diferenciales)",
  "IEC 61439 / NTP-IEC 61439-3 (tableros)",
  "EM.010 Instalaciones eléctricas interiores",
  "A.130 Requisitos de seguridad (evacuación y protección contra incendios)",
  "Reglamento ITSE (D.S. 002-2018-PCM)",
  "Manual de Ejecución ITSE (R.J. 016-2018-CENEPRED/J)",
  "RNE A.130 Art. 39; NTP 399.010-1 (señalización de seguridad)",
  "RNE A.130 Art. 40 (luces de emergencia)",
  "RNE A.130 Art. 163 y 165; NTP 350.043-1 (extintores)",
  "RNE A.130 Art. 13; A.010 Art. 25 (accesos y salidas)",
  "RNE A.120 (accesibilidad universal)",
  "RNE A.040 (edificaciones de uso educativo)",
  "RNE E.030 (seguridad estructural)",
  "RNE EM.030 (ventilación y extracción de monóxido)",
  "RNE EM.070 (ascensores)",
  "RNE IS.010 (instalaciones sanitarias y agua contra incendio)",
  "NFPA 72 (detección y alarma contra incendios)",
];
