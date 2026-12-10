// Dónde se guardan los ADJUNTOS de los tickets.
//  - Con Vercel Blob conectado al proyecto (almacén PRIVADO): el archivo va a Blob y la base solo guarda
//    su ubicación. Abrir un PDF es mucho más rápido (llega tal cual, sin pasar por la base codificado en
//    base64) y la base de datos ya no se llena con los adjuntos.
//  - Sin Blob (o si Blob falla en ese momento): el archivo se guarda dentro de la base, como siempre.
// Los archivos nunca quedan públicos: el almacén es privado y solo esta app (con la sesión validada) los lee.
import { sql } from "./db";
import { MAX_SUBIDA_MB } from "@/lib/shared";

/** ¿Hay un almacén de Vercel Blob conectado? (Vercel pone estas variables al conectarlo al proyecto). */
export function usaBlob(): boolean {
  return !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

const sdk = () => import("@vercel/blob");

/** Nombre seguro para la ruta dentro del almacén (el nombre real se guarda en la base). */
function rutaPara(nombre: string): string {
  const limpio = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .slice(-80) || "archivo";
  return `adjuntos/${globalThis.crypto.randomUUID()}/${limpio}`;
}

export type EnBlob = { path: string; url: string };

/**
 * Sube el archivo a Blob. Devuelve su ubicación, o null si no hay Blob o falló (entonces el que llama lo
 * guarda en la base: el usuario nunca pierde la subida).
 */
export async function guardarEnBlob(nombre: string, tipo: string, buf: Buffer): Promise<EnBlob | null> {
  if (!usaBlob()) return null;
  try {
    const { put } = await sdk();
    const r = (await put(rutaPara(nombre), buf, { access: "private", contentType: tipo, addRandomSuffix: true })) as unknown as {
      pathname?: string; url?: string;
    };
    if (!r?.pathname || !r.url) throw new Error("respuesta inesperada de Blob");
    return { path: r.pathname, url: r.url };
  } catch (e) {
    console.error("[blob] no se pudo subir; se guarda en la base", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Borra archivos de Blob (mejor esfuerzo: si falla, solo queda un archivo huérfano en el almacén). */
export async function borrarDeBlob(urls: (string | null | undefined)[]): Promise<void> {
  const lista = urls.filter((u): u is string => typeof u === "string" && u.length > 0);
  if (lista.length === 0 || !usaBlob()) return;
  try {
    const { del } = await sdk();
    await del(lista);
  } catch (e) {
    console.warn("[blob] no se pudo borrar", lista.length, "archivo(s)", e instanceof Error ? e.message : e);
  }
}

/** Abre un archivo guardado en Blob como flujo (para enviarlo al navegador sin cargarlo entero). */
export async function abrirDeBlob(path: string): Promise<ReadableStream<Uint8Array> | null> {
  try {
    const { get } = await sdk();
    // (se lee la respuesta con una forma propia para no depender de los tipos exactos del SDK)
    const r = (await get(path, { access: "private" })) as unknown as {
      statusCode?: number; stream?: ReadableStream<Uint8Array> | null;
    } | null;
    if (!r || (r.statusCode !== undefined && r.statusCode !== 200) || !r.stream) return null;
    return r.stream;
  } catch (e) {
    console.error("[blob] no se pudo leer", path, e instanceof Error ? e.message : e);
    return null;
  }
}

/** El contenido completo de un adjunto (esté en Blob o en la base). */
export async function bytesDeArchivo(idArchivo: number, correctivoId: number): Promise<{ nombre: string; tipo: string; buf: Buffer } | null> {
  const filas = (await sql`
    SELECT nombre, tipo, blob_path, partes_id, CASE WHEN blob_path IS NULL AND partes_id IS NULL THEN encode(data, 'base64') END AS b64
    FROM archivos WHERE id = ${idArchivo} AND correctivo_id = ${correctivoId}
  `) as { nombre: string; tipo: string; blob_path: string | null; partes_id: number | null; b64: string | null }[];
  const f = filas[0];
  if (!f) return null;
  if (f.partes_id) {
    const buf = await bytesDeSubida(f.partes_id);
    return buf ? { nombre: f.nombre, tipo: f.tipo, buf } : null;
  }
  if (f.blob_path) {
    const flujo = await abrirDeBlob(f.blob_path);
    if (!flujo) return null;
    return { nombre: f.nombre, tipo: f.tipo, buf: Buffer.from(await new Response(flujo).arrayBuffer()) };
  }
  return f.b64 === null ? null : { nombre: f.nombre, tipo: f.tipo, buf: Buffer.from(f.b64, "base64") };
}

// ───────── Traslado automático de los adjuntos antiguos (de la base a Blob) ─────────
// Al conectar Blob, los archivos que ya estaban en la base se mueven solos, de a poco y en segundo plano
// (al abrir la lista, como mucho cada 5 minutos por instancia, LOTE archivos por vez): nadie espera y la
// app funciona igual mientras tanto (un archivo se lee de donde esté).
const LOTE = 25;
const CADA_MS = 5 * 60 * 1000;
const gMig = globalThis as typeof globalThis & { __correctivosMigracionBlob?: number };

export async function trasladarABlob(): Promise<void> {
  if (!usaBlob()) return;
  const ahora = Date.now();
  if (gMig.__correctivosMigracionBlob && ahora - gMig.__correctivosMigracionBlob < CADA_MS) return;
  gMig.__correctivosMigracionBlob = ahora;
  try {
    // Primero solo cuáles (sin el contenido: 25 archivos de 4 MB juntos serían más de 100 MB en una
    // respuesta); después cada uno por separado.
    const pendientes = (await sql`
      SELECT id FROM archivos WHERE blob_path IS NULL AND data IS NOT NULL
      ORDER BY id LIMIT ${LOTE}
    `) as { id: number }[];
    let movidos = 0;
    for (const { id } of pendientes) {
      const filas = (await sql`
        SELECT nombre, tipo, encode(data, 'base64') AS b64 FROM archivos
        WHERE id = ${id} AND blob_path IS NULL AND data IS NOT NULL
      `) as { nombre: string; tipo: string; b64: string }[];
      const p = filas[0];
      if (!p) continue; // se borró o ya se movió mientras tanto
      const enBlob = await guardarEnBlob(p.nombre, p.tipo, Buffer.from(p.b64, "base64"));
      if (!enBlob) break; // Blob no responde: se reintenta en la próxima vuelta
      const r = await sql`
        UPDATE archivos SET blob_path = ${enBlob.path}, blob_url = ${enBlob.url}, data = NULL
        WHERE id = ${id} AND blob_path IS NULL
        RETURNING id
      `;
      if (r.length === 0) await borrarDeBlob([enBlob.url]); // alguien lo cambió o borró mientras tanto
      else movidos++;
    }
    // Fotos y fichas de equipos/materiales y partes de planos que quedaron dentro de la base.
    const fotos = (await sql`SELECT id FROM materiales_fotos WHERE blob_path IS NULL AND data IS NOT NULL ORDER BY id LIMIT ${LOTE}`) as { id: number }[];
    for (const { id } of fotos) {
      const p = ((await sql`SELECT nombre, tipo, encode(data, 'base64') AS b64 FROM materiales_fotos WHERE id = ${id} AND blob_path IS NULL AND data IS NOT NULL`) as { nombre: string; tipo: string; b64: string }[])[0];
      if (!p) continue;
      const enBlob = await guardarEnBlob(p.nombre, p.tipo, Buffer.from(p.b64, "base64"));
      if (!enBlob) break;
      const r = await sql`UPDATE materiales_fotos SET blob_path = ${enBlob.path}, blob_url = ${enBlob.url}, data = NULL WHERE id = ${id} AND blob_path IS NULL RETURNING id`;
      if (r.length === 0) await borrarDeBlob([enBlob.url]);
      else movidos++;
    }
    const partes = (await sql`SELECT archivo_id, n FROM planos_partes WHERE blob_path IS NULL AND data IS NOT NULL ORDER BY archivo_id, n LIMIT ${LOTE}`) as { archivo_id: number; n: number }[];
    for (const { archivo_id, n } of partes) {
      const p = ((await sql`SELECT encode(data, 'base64') AS b64 FROM planos_partes WHERE archivo_id = ${archivo_id} AND n = ${n} AND blob_path IS NULL AND data IS NOT NULL`) as { b64: string }[])[0];
      if (!p) continue;
      const enBlob = await guardarEnBlob(`plano-${archivo_id}-${n}.bin`, "application/octet-stream", Buffer.from(p.b64, "base64"));
      if (!enBlob) break;
      const r = await sql`UPDATE planos_partes SET blob_path = ${enBlob.path}, blob_url = ${enBlob.url}, data = NULL WHERE archivo_id = ${archivo_id} AND n = ${n} AND blob_path IS NULL RETURNING n`;
      if (r.length === 0) await borrarDeBlob([enBlob.url]);
      else movidos++;
    }
    if (movidos > 0) console.log(`[blob] ${movidos} archivo(s) trasladados de la base a Blob`);
    // Nada pendiente: la próxima revisión en 6 horas (no consultar Neon cada 5 minutos para nada).
    if (pendientes.length + fotos.length + partes.length === 0) gMig.__correctivosMigracionBlob = ahora + 6 * 60 * 60 * 1000 - CADA_MS;
  } catch (e) {
    gMig.__correctivosMigracionBlob = 0;
    console.warn("[blob] traslado pausado:", e instanceof Error ? e.message : e);
  }
}

// ───────── Subidas por partes (archivos de más de 4 MB) ─────────
// Vercel no acepta más de 4,5 MB por envío: un archivo grande (p. ej. un informe con fotos) se envía en
// partes de 3 MB. Las partes se guardan en planos_partes (como los planos), cada una en Blob si está
// conectado, y el archivo queda enlazado por su id (archivos.partes_id). Para leerlo se juntan las partes.
export const PARTE_SUBIDA = 3 * 1024 * 1024;
/** Tope de un archivo subido por partes. */
export const MAX_SUBIDA = MAX_SUBIDA_MB * 1024 * 1024;

/** Abre una subida por partes y limpia las que quedaron a medias hace más de un día. */
export async function iniciarSubida(campus: string, clase: string, ref: number, nombre: string, tamano: number, usuario: string) {
  const partes = Math.ceil(tamano / PARTE_SUBIDA);
  const f = (await sql`
    INSERT INTO planos_archivos (plano_id, campus, clase, nombre, tamano, partes, subido_por)
    VALUES (${ref}, ${campus}, ${clase}, ${nombre}, ${tamano}, ${partes}, ${usuario}) RETURNING id
  `) as { id: number }[];
  const viejas = (await sql`
    SELECT id FROM planos_archivos WHERE NOT completo AND clase IN ('ticket', 'lectura') AND creado_en < now() - INTERVAL '1 day'
  `) as { id: number }[];
  await borrarSubidas(viejas.map((v) => v.id));
  return { id: f[0].id, parte: PARTE_SUBIDA, partes };
}

/** Guarda una parte. Devuelve un mensaje de error o null si quedó guardada. */
export async function guardarParteSubida(id: number, campus: string, clase: string, ref: number, n: number, buf: Buffer): Promise<string | null> {
  const a = (await sql`
    SELECT tamano, partes, nombre FROM planos_archivos
    WHERE id = ${id} AND campus = ${campus} AND clase = ${clase} AND plano_id = ${ref} AND NOT completo
  `) as { tamano: number; partes: number; nombre: string }[];
  if (!a[0] || n < 0 || n >= a[0].partes) return "Esa subida ya no existe";
  const esperado = n < a[0].partes - 1 ? PARTE_SUBIDA : a[0].tamano - PARTE_SUBIDA * (a[0].partes - 1);
  if (buf.length !== esperado) return "La parte llegó incompleta: vuelve a intentar";
  const enBlob = await guardarEnBlob(`${a[0].nombre}.parte${n}`, "application/octet-stream", buf);
  await sql`
    INSERT INTO planos_partes (archivo_id, n, tamano, data, blob_path, blob_url)
    VALUES (${id}, ${n}, ${buf.length},
            CASE WHEN ${!!enBlob}::boolean THEN NULL ELSE decode(${enBlob ? "" : buf.toString("base64")}::text, 'base64') END,
            ${enBlob?.path ?? null}, ${enBlob?.url ?? null})
    ON CONFLICT (archivo_id, n) DO UPDATE SET tamano = EXCLUDED.tamano, data = EXCLUDED.data, blob_path = EXCLUDED.blob_path, blob_url = EXCLUDED.blob_url
  `;
  return null;
}

/** Cierra la subida si llegaron todas las partes. */
export async function cerrarSubida(id: number, campus: string, clase: string, ref: number): Promise<{ nombre: string; tamano: number } | { error: string }> {
  const a = (await sql`
    SELECT nombre, tamano, partes FROM planos_archivos
    WHERE id = ${id} AND campus = ${campus} AND clase = ${clase} AND plano_id = ${ref} AND NOT completo
  `) as { nombre: string; tamano: number; partes: number }[];
  if (!a[0]) return { error: "Esa subida ya no existe" };
  const p = (await sql`SELECT COUNT(*)::int AS n, COALESCE(SUM(tamano), 0)::int AS bytes FROM planos_partes WHERE archivo_id = ${id}`) as { n: number; bytes: number }[];
  if (p[0].n !== a[0].partes || p[0].bytes !== a[0].tamano) return { error: "No llegó el archivo completo: vuelve a subirlo" };
  await sql`UPDATE planos_archivos SET completo = true WHERE id = ${id}`;
  return { nombre: a[0].nombre, tamano: a[0].tamano };
}

/** Las partes de una subida, en orden, como un flujo (sin cargar el archivo entero en memoria). */
export function flujoDeSubida(id: number): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(c) {
      try {
        const a = (await sql`SELECT partes FROM planos_archivos WHERE id = ${id}`) as { partes: number }[];
        if (!a[0]) throw new Error("subida inexistente");
        for (let n = 0; n < a[0].partes; n++) {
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
        console.error("[subida] no se pudo leer", id, e);
        c.error(e);
      }
    },
  });
}

/** El archivo completo de una subida por partes. */
export async function bytesDeSubida(id: number): Promise<Buffer | null> {
  try {
    return Buffer.from(await new Response(flujoDeSubida(id)).arrayBuffer());
  } catch {
    return null;
  }
}

/** Borra subidas por partes (y sus partes en Blob). */
export async function borrarSubidas(ids: (number | null | undefined)[]): Promise<void> {
  const lista = ids.filter((x): x is number => typeof x === "number" && x > 0);
  if (!lista.length) return;
  const urls = (await sql`SELECT blob_url FROM planos_partes WHERE archivo_id = ANY(${lista}::int[]) AND blob_url IS NOT NULL`) as { blob_url: string }[];
  await sql`DELETE FROM planos_archivos WHERE id = ANY(${lista}::int[])`;
  await borrarDeBlob(urls.map((u) => u.blob_url));
}
