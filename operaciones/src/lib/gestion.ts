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
