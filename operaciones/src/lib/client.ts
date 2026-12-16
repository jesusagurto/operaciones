"use client";

import type { Correctivo, DatosOC } from "@/lib/shared";
import { DOC_LINEAS as DOCUMENTOS } from "@/lib/shared";
import type { Archivo } from "@/lib/shared";
import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// ───────── confirmación en línea ─────────
/**
 * Confirmación sin ventanas emergentes: el primer clic «arma» el botón (que cambia su texto, p. ej.
 * «¿Eliminar? Clic otra vez») durante 5 segundos y el segundo clic ejecuta la acción.
 */
export function useConfirmarEnLinea() {
  const [armado, setArmado] = useState<string | null>(null);
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (reloj.current) clearTimeout(reloj.current);
  }, []);
  function pedir(clave: string, accion: () => void) {
    if (reloj.current) clearTimeout(reloj.current);
    if (armado === clave) {
      setArmado(null);
      accion();
      return;
    }
    setArmado(clave);
    reloj.current = setTimeout(() => setArmado(null), 5000);
  }
  return { armado, pedir };
}

// ───────── carpetaLocal.ts ─────────
// Guardado en una carpeta del equipo con la File System Access API
// (Chrome / Edge en computador). La carpeta elegida se recuerda en
// IndexedDB, así que solo se escoge una vez.

type PermisoModo = { mode: "readwrite" };
type DirHandle = FileSystemDirectoryHandle & {
  queryPermission(d: PermisoModo): Promise<PermissionState>;
  requestPermission(d: PermisoModo): Promise<PermissionState>;
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
};

const DB = "correctivos-carpeta";
const STORE = "handles";
const KEY = "raiz";

export function carpetaSoportada(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

function abrirDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

async function leerHandle(): Promise<DirHandle | null> {
  const db = await abrirDB();
  return new Promise((res, rej) => {
    const r = db.transaction(STORE).objectStore(STORE).get(KEY);
    r.onsuccess = () => res((r.result as DirHandle) ?? null);
    r.onerror = () => rej(r.error);
  });
}

async function guardarHandle(h: DirHandle | null): Promise<void> {
  const db = await abrirDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, "readwrite");
    if (h) tx.objectStore(STORE).put(h, KEY);
    else tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

/** Nombre de la carpeta guardada, o null si todavía no se eligió. */
export async function nombreCarpetaGuardada(): Promise<string | null> {
  try {
    return (await leerHandle())?.name ?? null;
  } catch {
    return null;
  }
}

/** Abre el selector de carpetas del sistema y la deja guardada. */
export async function elegirCarpeta(): Promise<string | null> {
  try {
    const h = (await (
      window as unknown as {
        showDirectoryPicker(o: { mode: "readwrite" }): Promise<DirHandle>;
      }
    ).showDirectoryPicker({ mode: "readwrite" })) as DirHandle;
    await guardarHandle(h);
    // Pide al navegador que no borre lo guardado (la carpeta elegida) al limpiar espacio.
    void navigator.storage?.persist?.().catch(() => {});
    return h.name;
  } catch (e) {
    if ((e as DOMException).name === "AbortError") return null; // canceló
    throw e;
  }
}

/**
 * Devuelve la carpeta lista para escribir. Si el navegador pide
 * confirmar el permiso (pasa al reabrirlo), se pide aquí: debe
 * llamarse desde un clic del usuario.
 */
export async function carpetaLista(): Promise<DirHandle | null> {
  const h = await leerHandle();
  if (!h) return null;
  const opts: PermisoModo = { mode: "readwrite" };
  if ((await h.queryPermission(opts)) === "granted") return h;
  if ((await h.requestPermission(opts)) === "granted") return h;
  throw new Error("El navegador no dio permiso a la carpeta: vuelve a pulsar y elige «Permitir en cada visita»");
}

/**
 * La carpeta queda elegida para siempre (IndexedDB), pero Chrome/Edge piden confirmar el permiso de
 * escritura en cada visita. Esto lo pide UNA vez, con el primer clic que se haga en la app (el navegador
 * exige un clic): en ese aviso conviene elegir «Permitir en cada visita» y ya no se vuelve a preguntar.
 * Así el guardado automático funciona sin tocar el botón y nunca hay que volver a elegir la carpeta.
 */
let permisoPedido = false;
export function activarCarpetaAlPrimerClic() {
  if (permisoPedido || !carpetaSoportada()) return;
  permisoPedido = true;
  void (async () => {
    try {
      void navigator.storage?.persist?.().catch(() => {});
      const h = await leerHandle();
      if (!h || (await h.queryPermission({ mode: "readwrite" })) !== "prompt") return;
      const alClic = () => {
        void h.requestPermission({ mode: "readwrite" }).catch(() => {});
      };
      window.addEventListener("pointerup", alClic, { once: true, capture: true });
    } catch {
      /* sin IndexedDB */
    }
  })();
}

function limpiarNombre(s: string): string {
  return s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 120) || "archivo";
}

async function escribir(dir: FileSystemDirectoryHandle, nombre: string, data: Blob | string) {
  const fh = await dir.getFileHandle(nombre, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

async function tamanoActual(dir: FileSystemDirectoryHandle, nombre: string): Promise<number | null> {
  try {
    return (await (await dir.getFileHandle(nombre)).getFile()).size;
  } catch {
    return null;
  }
}

/** Nombre de la carpeta del ticket: "<N° Refer.>_<descripción>", ej. "1_Cambio de luminarias". */
export function nombreCarpetaTicket(c: Correctivo): string {
  const numero = c.refer ?? c.id;
  const desc = (c.descripcion ?? "").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  // Windows no admite nombres que terminen en punto o espacio.
  return limpiarNombre(desc ? `${numero}_${desc}` : String(numero)).replace(/[. ]+$/, "");
}

/**
 * Crea (o actualiza) la carpeta del ticket dentro de la carpeta elegida:
 *
 *   123_Descripción del ticket/
 *     visita_tecnica/ <- archivo de la línea Visita técnica
 *     cotizacion/  <- archivo de la línea Cotización
 *     oc/          <- archivo de la línea OC
 *     informe/     <- archivo de la línea Informe
 *     certificado/ <- archivo de la línea Certificado
 *     acta/        <- archivo de la línea AC (acta de conformidad)
 *
 * Solo se guardan los archivos subidos a cada línea de documentos (no
 * hay fichas ni datos sueltos). Si una línea cambia de archivo, el
 * anterior se quita de su subcarpeta. Si el archivo ya está con el mismo
 * tamaño no se vuelve a bajar. Devuelve cuántos archivos se guardaron.
 */
export async function guardarTicket(
  raiz: DirHandle,
  c: Correctivo,
  archivos: Archivo[],
  /** Archivos que ya están en memoria (recién subidos), por id: no se vuelven a bajar del servidor. */
  locales?: Map<number, Blob>
): Promise<number> {
  const dir = await raiz.getDirectoryHandle(nombreCarpetaTicket(c), { create: true });
  let guardados = 0;

  for (const { clave } of DOCUMENTOS) {
    // Solo cuentan los archivos subidos a este ticket (no los enlaces web): el de la línea y sus adicionales.
    const linea = c.documentos?.[clave];
    const urls = [linea?.url ?? "", ...(linea?.adicionales ?? []).map((a) => a.url)];
    const delaLinea = urls
      .map((url) => url.match(/^\/api\/correctivos\/\d+\/archivos\/(\d+)$/))
      .map((m) => (m ? archivos.find((a) => a.id === Number(m[1])) : undefined))
      .filter((a): a is Archivo => !!a);
    if (delaLinea.length === 0) continue; // línea sin archivo: no se crea la subcarpeta

    const sub = await dir.getDirectoryHandle(clave, { create: true });
    const nombreDe = nombresEnCarpeta(delaLinea);
    const nombres = new Set(nombreDe.values());

    // Quita lo que ya no corresponde a la línea (archivos anteriores).
    const sobrantes: string[] = [];
    for await (const [existente] of (sub as DirHandle).entries()) {
      if (!nombres.has(existente)) sobrantes.push(existente);
    }
    for (const x of sobrantes) {
      await sub.removeEntry(x, { recursive: true }).catch(() => {});
    }

    for (const archivo of delaLinea) {
      const nombre = nombreDe.get(archivo.id)!;
      if ((await tamanoActual(sub, nombre)) === archivo.tamano) continue;
      const local = locales?.get(archivo.id);
      if (local) {
        await escribir(sub, nombre, local);
      } else {
        const res = await fetch(`/api/correctivos/${c.id}/archivos/${archivo.id}`);
        if (!res.ok) throw new Error(`No se pudo bajar "${archivo.nombre}"`);
        await escribir(sub, nombre, await res.blob());
      }
      guardados++;
    }
  }
  return guardados;
}

/** Nombre de cada archivo dentro de la subcarpeta de su línea (dos iguales: al segundo se le antepone su id). */
function nombresEnCarpeta(delaLinea: Archivo[]): Map<number, string> {
  const nombreDe = new Map<number, string>();
  for (const a of delaLinea) {
    let n = limpiarNombre(a.nombre);
    if ([...nombreDe.values()].includes(n)) n = `${a.id}-${n}`;
    nombreDe.set(a.id, n);
  }
  return nombreDe;
}

// ───────────── Documentos en OneDrive ─────────────
// La carpeta elegida en «Guardar en carpeta» puede ser una carpeta de OneDrive sincronizada en el equipo.
// Con la dirección web de esa misma carpeta, cada documento del ticket pasa a ser un ENLACE a OneDrive y el
// archivo se borra de la app: deja de ocupar espacio en Vercel/Neon y abrirlo no consume la cuota de Vercel.

const ONEDRIVE_KEY = "correctivos-onedrive-base";

/**
 * Convierte lo que se copia de la barra del navegador en la dirección directa de la carpeta:
 *  - …/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fusuario%2FDocuments%2FOperaciones → https://…/personal/usuario/Documents/Operaciones
 *  - https://…-my.sharepoint.com/personal/usuario/Documents/Operaciones (ya directa) → igual, sin «/» final.
 */
export function normalizarCarpetaOneDrive(texto: string): string | null {
  let u: URL;
  try {
    u = new URL(texto.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !/(sharepoint\.com|onedrive\.live\.com|1drv\.ms)$/i.test(u.hostname)) return null;
  const id = u.searchParams.get("id");
  let ruta: string;
  if (id && id.startsWith("/")) ruta = id;
  else if (/\/_layouts\/|^\/:\w:\//.test(u.pathname) || u.hostname === "1drv.ms") return null; // enlace para compartir: no sirve como base
  else {
    try {
      ruta = decodeURIComponent(u.pathname);
    } catch {
      return null;
    }
  }
  const partes = ruta.split("/").filter(Boolean);
  return partes.length ? `${u.origin}/${partes.map(encodeURIComponent).join("/")}` : null;
}
export function carpetaOneDrive(): string {
  try {
    return localStorage.getItem(ONEDRIVE_KEY) ?? "";
  } catch {
    return "";
  }
}
export function setCarpetaOneDrive(base: string) {
  try {
    if (base) localStorage.setItem(ONEDRIVE_KEY, base);
    else localStorage.removeItem(ONEDRIVE_KEY);
  } catch {
    /* sin almacenamiento local */
  }
}
const segmento = encodeURIComponent;

/**
 * Pasa los documentos del ticket a OneDrive: los guarda en la carpeta local (sincronizada), cambia cada
 * documento por su enlace de OneDrive y borra el archivo de la app. Devuelve cuántos archivos se movieron.
 */
export async function moverTicketAOneDrive(raiz: DirHandle, c: Correctivo, base: string): Promise<number> {
  const archivos = await listarArchivos(c.id);
  await guardarTicket(raiz, c, archivos); // primero quedan en la carpeta de OneDrive del equipo
  const carpetaTicket = nombreCarpetaTicket(c);
  const dir = await raiz.getDirectoryHandle(carpetaTicket);
  const docs = (c.documentos ?? {}) as Record<string, { numero: string; estado: string; url: string; adicionales?: { nombre: string; url: string }[]; monto?: number | null; moneda?: string }>;
  const nuevos: Record<string, unknown> = {};
  const aBorrar: string[] = [];
  for (const { clave } of DOCUMENTOS) {
    const linea = docs[clave];
    if (!linea) continue;
    const urls = [linea.url ?? "", ...(linea.adicionales ?? []).map((a) => a.url)];
    const delaLinea = urls
      .map((url) => url.match(/^\/api\/correctivos\/\d+\/archivos\/(\d+)$/))
      .map((m) => (m ? archivos.find((a) => a.id === Number(m[1])) : undefined))
      .filter((a): a is Archivo => !!a);
    if (delaLinea.length === 0) {
      nuevos[clave] = linea;
      continue;
    }
    const nombreDe = nombresEnCarpeta(delaLinea);
    const sub = await dir.getDirectoryHandle(clave);
    const enOneDrive = new Map<string, string>(); // url de la app → enlace de OneDrive
    for (const a of delaLinea) {
      const nombre = nombreDe.get(a.id)!;
      // Solo se mueve si el archivo quedó completo en la carpeta (mismo tamaño).
      if ((await tamanoActual(sub, nombre)) !== a.tamano) continue;
      enOneDrive.set(`/api/correctivos/${c.id}/archivos/${a.id}`, `${base}/${segmento(carpetaTicket)}/${segmento(clave)}/${segmento(nombre)}`);
    }
    nuevos[clave] = {
      ...linea,
      url: enOneDrive.get(linea.url) ?? linea.url,
      ...(linea.adicionales?.length ? { adicionales: linea.adicionales.map((a) => ({ ...a, url: enOneDrive.get(a.url) ?? a.url })) } : {}),
    };
    aBorrar.push(...enOneDrive.keys());
  }
  if (aBorrar.length === 0) return 0;
  const r = await fetch(`/api/correctivos/${c.id}/documentos`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...nuevos, _traslado: true, _base: docs }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `No se pudo actualizar el ticket #${c.refer ?? c.id}`);
  for (const u of aBorrar) await fetch(u, { method: "DELETE" }).catch(() => {});
  return aBorrar.length;
}

export async function listarArchivos(id: number): Promise<Archivo[]> {
  const res = await fetch(`/api/correctivos/${id}/archivos`);
  if (!res.ok) throw new Error("No se pudo leer la lista de archivos");
  return (await res.json()).data as Archivo[];
}

// ───────────── Guardado automático ─────────────

const AUTO_KEY = "correctivos-autoguardado";

/** Activado por defecto; solo tiene efecto si ya hay una carpeta elegida. */
export function autoActivado(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setAutoActivado(v: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, v ? "1" : "0");
  } catch {
    /* sin almacenamiento disponible: se queda en el valor por defecto */
  }
}

/**
 * Se llama justo al hacer clic en "Guardar": si el navegador había
 * quitado el permiso (pasa al reabrirlo), lo vuelve a pedir en ese
 * momento, que es cuando el navegador lo permite. Nunca lanza error.
 */
export async function prepararAutoguardado(): Promise<boolean> {
  if (!carpetaSoportada() || !autoActivado()) return false;
  try {
    return (await carpetaLista()) !== null;
  } catch {
    return false;
  }
}

let ultimoAuto = 0;

/**
 * Guarda el ticket en la carpeta elegida SIN mostrar ningún aviso del
 * navegador. Si no hay carpeta, está desactivado o falta el permiso,
 * simplemente no hace nada. Con `forzar` ignora el intervalo mínimo.
 */
export async function autoGuardarTicket(
  id: number,
  forzar = true,
  locales?: Map<number, Blob>
): Promise<"ok" | "omitido" | "error"> {
  try {
    if (!carpetaSoportada() || !autoActivado()) return "omitido";
    if (!forzar && Date.now() - ultimoAuto < 20_000) return "omitido";
    const h = await leerHandle();
    if (!h) return "omitido";
    if ((await h.queryPermission({ mode: "readwrite" })) !== "granted") return "omitido";

    const res = await fetch(`/api/correctivos/${id}`);
    if (!res.ok) return "error";
    const c = (await res.json()).data as Correctivo;
    await guardarTicket(h, c, await listarArchivos(id), locales);
    ultimoAuto = Date.now();
    return "ok";
  } catch {
    return "error";
  }
}

// ───────── leerOC.ts ─────────
/** Evento con el que la sección Documentos le pasa al formulario la OC que acaba de leer. */
export const EVENTO_OC_LEIDA = "correctivo:oc-leida";

export function emitirOcLeida(datos: DatosOC) {
  window.dispatchEvent(new CustomEvent<DatosOC>(EVENTO_OC_LEIDA, { detail: datos }));
}

/**
 * Evento con el que "Leer OC" le pide a la sección Documentos que guarde el PDF leído como el
 * documento de la línea "Orden de compra" (así queda en el ticket y en la carpeta local).
 */
export const EVENTO_OC_GUARDAR = "correctivo:oc-guardar";

export function emitirOcGuardar(archivo: File) {
  // El servidor decide el tipo por la extensión: un PDF sin ".pdf" en el nombre se guarda con ella.
  const nombre = /\.pdf$/i.test(archivo.name) ? archivo.name : `${archivo.name || "oc"}.pdf`;
  const pdf = new File([archivo], nombre, { type: "application/pdf" });
  window.dispatchEvent(new CustomEvent<File>(EVENTO_OC_GUARDAR, { detail: pdf }));
}

/** Manda el PDF de la OC al servidor y devuelve lo que se leyó. Lanza Error con un mensaje claro. */
export async function leerOrdenCompra(archivo: Blob, nombre: string, excluirId?: number): Promise<DatosOC> {
  const fd = new FormData();
  fd.append("file", archivo, nombre);
  if (excluirId) fd.append("excluir", String(excluirId));
  const res = await fetch("/api/ordenes-compra/leer", { method: "POST", body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "No se pudo leer la orden de compra");
  return data.data as DatosOC;
}

// ───────── estado automático ─────────
/** Evento con el que Documentos avisa al formulario que el servidor cambió el estado (y la fecha de fin). */
export const EVENTO_ESTADO_AUTO = "correctivo:estado-auto";
export type EstadoAuto = { estado: string; f_fin: string; /** Ticket al que corresponde (sin él: el ticket abierto). */ id?: number; /** El ticket tiene informe (cargado o «No aplica»). */ informe?: boolean };

export function emitirEstadoAuto(d: EstadoAuto) {
  window.dispatchEvent(new CustomEvent<EstadoAuto>(EVENTO_ESTADO_AUTO, { detail: d }));
}

/** Evento con el que Documentos avisa al formulario que el servidor completó datos vacíos (cotización leída). */
export const EVENTO_CAMPOS_AUTO = "correctivo:campos-auto";
export type CamposAuto = Partial<{ proveedor: string; ruc_proveedor: string; f_coti: string; monto: number; moneda: string; monto_usd: number; tipo_cambio: number }>;

export function emitirCamposAuto(c: CamposAuto) {
  window.dispatchEvent(new CustomEvent<CamposAuto>(EVENTO_CAMPOS_AUTO, { detail: c }));
}

// ───────── useMe.ts ─────────
export type Me = {
  username: string;
  rol: "admin" | "lectura";
  /** null = todas las páginas */
  paginas?: string[] | null;
  /** Campus de los datos que se ven ahora, los que puede ver y lo asignado ("*" = todos). */
  campus?: string;
  campusPermitidos?: string[];
  campusAsignado?: string;
};

let cache: Promise<Me | null> | null = null;

/** Olvida el usuario guardado (se llama al iniciar o cerrar sesión). */
export function resetMe() {
  cache = null;
}

/**
 * Usuario que el servidor ya conoce al armar la página (lo pone el layout): así el menú y los botones de
 * administrador salen en el primer dibujo, sin esperar a /api/auth/me. Va por contexto (no en una variable
 * global) para que en el servidor nunca se mezclen las sesiones de dos personas.
 */
const ContextoMe = createContext<Me | null>(null);
export function ProveedorMe({ me, children }: { me: Me | null; children: ReactNode }) {
  return createElement(ContextoMe.Provider, { value: me }, children, createElement(AvisoSinConexion));
}

/** Devuelve el usuario en sesión (null mientras carga). */
export function useMe(): Me | null {
  const delServidor = useContext(ContextoMe);
  const [me, setMe] = useState<Me | null>(delServidor);
  useEffect(() => {
    // El servidor ya lo dio (y tras iniciar/cerrar sesión la página se refresca con el nuevo).
    if (delServidor) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMe(delServidor);
      return;
    }
    if (!cache) {
      cache = fetch("/api/auth/me")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (d?.user as Me) ?? null)
        .catch(() => null);
    }
    let vivo = true;
    cache.then((u) => vivo && setMe(u));
    return () => {
      vivo = false;
    };
  }, [delServidor]);
  return me;
}

// ───────── Uso sin internet (public/sw.js) ─────────

/**
 * Borra todo lo que el equipo guardó para usar la app sin internet. Se llama al iniciar y al cerrar
 * sesión, para que otra persona que use el mismo equipo no vea datos ajenos.
 */
export async function borrarDatosSinConexion() {
  try {
    navigator.serviceWorker?.controller?.postMessage({ tipo: "borrar" });
    if ("caches" in window) await caches.delete("datos");
  } catch {
    /* el navegador no lo permite: nada que borrar */
  }
}

/** La lista avisa qué tickets muestra, para guardarlos en segundo plano y verlos luego sin internet. */
export function guardarTicketsSinConexion(ids: number[]) {
  try {
    // Solo en la app instalada (celular en campo): en el navegador de la PC no se precargan tickets,
    // porque cada uno es una ejecución en Vercel.
    const instalada = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (instalada && navigator.onLine && ids.length) navigator.serviceWorker?.controller?.postMessage({ tipo: "guardarTickets", ids });
  } catch {
    /* sin service worker: no pasa nada */
  }
}

/**
 * Registra el service worker y, cada vez que vuelve la conexión, envía solos los cambios de tickets que
 * quedaron pendientes en el equipo. Sin mensajes ni ventanas: todo pasa en segundo plano.
 */
function AvisoSinConexion() {
  useEffect(() => {
    // Solo en producción: en desarrollo guardaría código viejo y confundiría al programar.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => console.warn("Sin modo sin conexión", e));
    }
    const enviar = () => void sincronizarPendientes();
    enviar();
    window.addEventListener("online", enviar);
    const cada = setInterval(enviar, 60_000); // por si el aviso "online" no llega (pasa en algunos celulares)
    return () => {
      window.removeEventListener("online", enviar);
      clearInterval(cada);
    };
  }, []);
  return null;
}

// ───────── Guardado automático de tickets (con cola para cuando no hay internet) ─────────

const CLAVE_PENDIENTES = "correctivos-cambios-pendientes";
type Datos = Record<string, unknown>;
/** Cambios de un ticket aún no confirmados por el servidor: cómo quedó el formulario y cómo estaba antes. */
export type Pendiente = { form: Datos; base: Datos; t: number; error?: string };

function leerPendientes(): Record<string, Pendiente> {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE_PENDIENTES) || "{}");
    return d && typeof d === "object" && !Array.isArray(d) ? d : {};
  } catch {
    return {};
  }
}
function escribirPendientes(p: Record<string, Pendiente>) {
  try {
    if (Object.keys(p).length) localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(p));
    else localStorage.removeItem(CLAVE_PENDIENTES);
  } catch {
    /* sin almacenamiento */
  }
}
export function pendienteDe(id: number): Pendiente | null {
  return leerPendientes()[id] ?? null;
}
export function guardarPendiente(id: number, form: Datos, base: Datos, error?: string) {
  const p = leerPendientes();
  // Si ya había uno, se conserva su "antes" original: así el servidor recibe todo lo cambiado.
  p[id] = { form, base: p[id]?.base ?? base, t: Date.now(), ...(error ? { error } : {}) };
  escribirPendientes(p);
}
export function quitarPendiente(id: number) {
  const p = leerPendientes();
  delete p[id];
  escribirPendientes(p);
}

/** Envía los cambios de un ticket. "sinRed" = no hay conexión (quedan en la cola y se envían luego). */
export async function enviarTicket(id: number, form: Datos, base: Datos, keepalive = false): Promise<"ok" | "sinRed" | { error: string }> {
  try {
    const res = await fetch(`/api/correctivos/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, _original: base }),
      keepalive,
    });
    if (res.ok) {
      // El servidor puede haber cambiado el estado solo (N° o fecha de OC → «Por Ejecutar»): el formulario lo refleja.
      const r = (await res.json().catch(() => null)) as { data?: { estado?: string } } | null;
      const estado = r?.data?.estado;
      if (typeof estado === "string" && estado !== form.estado && typeof window !== "undefined") emitirEstadoAuto({ id, estado, f_fin: "" });
      return "ok";
    }
    const d = (await res.json().catch(() => ({}))) as { error?: string; sinConexion?: boolean };
    if (d.sinConexion || res.status >= 502) return "sinRed";
    return { error: d.error || "No se pudo guardar el registro" };
  } catch {
    return "sinRed";
  }
}

let sincronizando = false;

/**
 * Tickets abiertos en pantalla. Su formulario guarda solo; si la cola de segundo plano enviara a la vez el
 * mismo ticket (con la versión de «antes» guardada en la cola), el servidor veía un cambio «de otra persona»
 * y rechazaba el guardado («Otra persona cambió … mientras editabas»). Por eso la cola salta los tickets
 * abiertos, en esta pestaña (memoria) y en otras del mismo navegador (marca con hora en el almacenamiento).
 */
const ABIERTOS = new Set<number>();
const CLAVE_ABIERTO = (id: number) => `correctivos-ticket-abierto:${id}`;
const VIGENCIA_ABIERTO_MS = 90_000;
/** El formulario de un ticket lo marca como abierto mientras está en pantalla; devuelve cómo desmarcarlo. */
export function marcarTicketAbierto(id: number): () => void {
  ABIERTOS.add(id);
  const latir = () => { try { localStorage.setItem(CLAVE_ABIERTO(id), String(Date.now())); } catch { /* sin almacenamiento */ } };
  latir();
  const cada = setInterval(latir, 30_000);
  return () => {
    clearInterval(cada);
    ABIERTOS.delete(id);
    try { localStorage.removeItem(CLAVE_ABIERTO(id)); } catch { /* nada */ }
  };
}
function ticketAbierto(id: number): boolean {
  if (ABIERTOS.has(id)) return true;
  try {
    const t = Number(localStorage.getItem(CLAVE_ABIERTO(id)));
    return Number.isFinite(t) && t > 0 && Date.now() - t < VIGENCIA_ABIERTO_MS;
  } catch {
    return false;
  }
}

/** Envía, de uno en uno, los cambios que quedaron pendientes (sin conexión o al cerrar la app). */
export async function sincronizarPendientes() {
  if (sincronizando || typeof navigator === "undefined" || !navigator.onLine) return;
  sincronizando = true;
  try {
    for (const [k, p] of Object.entries(leerPendientes())) {
      if (p.error) continue; // necesita que alguien lo revise en el ticket
      const id = Number(k);
      if (ticketAbierto(id)) continue; // su formulario está en pantalla y guarda solo
      const r = await enviarTicket(id, p.form, p.base);
      if (r === "sinRed") return;
      const ahora = leerPendientes()[k];
      if (!ahora || ahora.t !== p.t) continue; // mientras tanto hubo otro cambio: se envía en la próxima vuelta
      if (r === "ok") {
        quitarPendiente(id);
        window.dispatchEvent(new CustomEvent(EVENTO_TICKET_SINCRONIZADO, { detail: { id, form: p.form } }));
      } else guardarPendiente(id, p.form, p.base, r.error);
    }
  } finally {
    sincronizando = false;
  }
}
export const EVENTO_TICKET_SINCRONIZADO = "correctivos:ticket-sincronizado";

// ───────── "Crear ticket" desde la solicitud de materiales ─────────

/**
 * Un material lleva un N° de ticket que aún no existe: se anota aquí (2 horas) y el próximo ticket que
 * se cree desde una OC o cotización nace con ese N°, así la solicitud queda enlazada sola.
 */
const CLAVE_TICKET_POR_CREAR = "correctivos-ticket-por-crear";
export function marcarTicketPorCrear(codigo: string | null) {
  try {
    if (codigo) sessionStorage.setItem(CLAVE_TICKET_POR_CREAR, JSON.stringify({ codigo: codigo.slice(0, 40), t: Date.now() }));
    else sessionStorage.removeItem(CLAVE_TICKET_POR_CREAR);
  } catch {
    /* sin almacenamiento */
  }
}
export function ticketPorCrear(): string | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(CLAVE_TICKET_POR_CREAR) || "null") as { codigo?: string; t?: number } | null;
    if (!d?.codigo || Date.now() - (d.t ?? 0) > 2 * 60 * 60_000) return null;
    return d.codigo;
  } catch {
    return null;
  }
}
/** Agrega el N° pendiente al envío que crea un ticket. Devuelve una función para darlo por usado. */
export function conTicketPorCrear(fd: FormData): () => void {
  const codigo = ticketPorCrear();
  if (!codigo) return () => undefined;
  fd.append("ticket", codigo);
  return () => marcarTicketPorCrear(null);
}

/**
 * Cuerpo JSON comprimido en gzip (para enviar el inventario completo): el servidor lo descomprime al ver
 * «X-Cuerpo: gzip». Ahorra ~95 % de la transferencia de Vercel en cada carga. Si el navegador no puede
 * comprimir, se envía el JSON tal cual.
 */
export async function cuerpoJson(obj: unknown): Promise<{ body: BodyInit; headers: Record<string, string> }> {
  const texto = JSON.stringify(obj);
  if (typeof CompressionStream === "undefined" || texto.length < 20_000) return { body: texto, headers: { "Content-Type": "application/json" } };
  const comprimido = await new Response(new Blob([texto]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  return { body: comprimido, headers: { "Content-Type": "application/octet-stream", "X-Cuerpo": "gzip" } };
}

// ───────── Fotos con buena calidad ─────────
/**
 * Prepara una foto para subirla sin perder nitidez: respeta la orientación del celular, la deja en hasta
 * `lado` px (2560 por defecto, suficiente para leer placas y rótulos), la reduce por pasos con suavizado de
 * alta calidad y la guarda en JPG al 92 %. Si pesa más que `maxBytes`, baja la calidad (hasta 82 %) y luego
 * el tamaño. Una foto JPG, PNG o WEBP que ya cabe en el lado y el peso se envía tal cual, sin recomprimir.
 */
export async function prepararFoto(f: Blob, lado = 2560, maxBytes = 3.8 * 1024 * 1024): Promise<Blob> {
  try {
    const img = await createImageBitmap(f, { imageOrientation: "from-image" } as ImageBitmapOptions);
    const mayor = Math.max(img.width, img.height);
    if (mayor <= lado && f.size <= maxBytes && /^image\/(jpeg|png|webp)$/.test(f.type)) {
      img.close();
      return f;
    }
    let objetivo = Math.min(lado, mayor);
    for (let intento = 0; intento < 5; intento++) {
      const esc = objetivo / mayor;
      const w = Math.max(1, Math.round(img.width * esc));
      const h = Math.max(1, Math.round(img.height * esc));
      // Reducir a la mitad varias veces antes del tamaño final evita el serrucho y el borroso del escalado brusco.
      let origen: CanvasImageSource = img;
      let ow = img.width;
      let oh = img.height;
      while (ow / 2 >= w && oh / 2 >= h) {
        const m = document.createElement("canvas");
        m.width = Math.round(ow / 2);
        m.height = Math.round(oh / 2);
        const mx = m.getContext("2d");
        if (!mx) break;
        mx.imageSmoothingEnabled = true;
        mx.imageSmoothingQuality = "high";
        mx.drawImage(origen, 0, 0, m.width, m.height);
        origen = m;
        ow = m.width;
        oh = m.height;
      }
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) break;
      ctx.fillStyle = "#fff"; // fondo blanco para PNG con transparencia
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(origen, 0, 0, w, h);
      for (const q of [0.92, 0.87, 0.82]) {
        const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", q));
        if (b && b.size > 0 && b.size <= maxBytes) {
          img.close();
          return b;
        }
      }
      objetivo = Math.round(objetivo * 0.8);
    }
    img.close();
  } catch {
    // formato que el navegador no puede abrir (p. ej. HEIC): se intenta subir tal cual
  }
  return f;
}

// ───────── Archivos de más de 4 MB ─────────
/** Vercel no acepta más de 4,5 MB por envío: los archivos que pasan de 4 MB se envían en partes de 3 MB. */
export const LIMITE_ENVIO = 4 * 1024 * 1024;
/**
 * Envía un archivo en partes a una ruta que admite ?accion=iniciar|parte|terminar y devuelve el `data` de
 * «terminar» (el archivo guardado, o lo leído del documento). Cada parte se reintenta hasta 2 veces.
 */
export async function subirEnPartes<T>(url: string, archivo: File, alAvanzar?: (fraccion: number) => void): Promise<T> {
  const con = (q: string) => `${url}${url.includes("?") ? "&" : "?"}${q}`;
  const pedir = async (q: string, init: RequestInit) => {
    const r = await fetch(con(q), init);
    const j = (await r.json().catch(() => ({}))) as { data?: unknown; error?: string };
    if (!r.ok) throw new Error(j.error || "No se pudo enviar el archivo");
    return j.data;
  };
  const json = (b: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const ini = (await pedir("accion=iniciar", json({ nombre: archivo.name, tamano: archivo.size }))) as { id: number; parte: number; partes: number };
  for (let n = 0; n < ini.partes; n++) {
    const trozo = archivo.slice(n * ini.parte, Math.min(archivo.size, (n + 1) * ini.parte));
    for (let intento = 0; ; intento++) {
      try {
        await pedir(`accion=parte&subida=${ini.id}&n=${n}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: trozo });
        break;
      } catch (e) {
        if (intento >= 2) throw e;
        await new Promise((ok) => setTimeout(ok, 800 * (intento + 1)));
      }
    }
    alAvanzar?.((n + 1) / ini.partes);
  }
  return (await pedir("accion=terminar", json({ subida: ini.id }))) as T;
}
