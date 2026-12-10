import { NextRequest, NextResponse } from "next/server";
import { exigirAdmin } from "@/lib/server/utils";
import { leerDocumento } from "@/lib/server/leerDocumento";
import { extraerPaginasPdf } from "@/lib/server/pdfTexto";
import { MAX_BYTES } from "@/lib/shared";
import { ensureSchema } from "@/lib/server/db";
import { iniciarSubida, guardarParteSubida, cerrarSubida, bytesDeSubida, borrarSubidas, MAX_SUBIDA } from "@/lib/server/almacen";

// Usa zlib de Node: no puede correr en el runtime "edge".
export const runtime = "nodejs";
// Tope de tiempo: si un PDF raro se traba, la función se corta al minuto en vez de seguir cobrando.
export const maxDuration = 60;

/**
 * Lee CUALQUIER documento de un trabajo (OC, cotización, informe, certificado, guía…) y devuelve qué es
 * y sus pistas (OC y cotización que cita, RUC, fecha, resumen) para juntarlo con los demás documentos.
 * NO guarda nada. Body (multipart): file.
 */
export async function POST(req: NextRequest) {
  try {
    const acceso = await exigirAdmin();
    if (acceso.error) return acceso.error;
    // PDF de más de 4 MB (p. ej. un informe con fotos): llega en partes y se lee al terminar; no se guarda.
    const accion = req.nextUrl.searchParams.get("accion");
    if (accion) {
      await ensureSchema();
      const campus = acceso.user.campus ?? "";
      const sp = req.nextUrl.searchParams;
      if (accion === "iniciar") {
        const b = (await req.json().catch(() => ({}))) as { nombre?: unknown; tamano?: unknown };
        const nombre = String(b.nombre ?? "documento.pdf").slice(0, 200);
        const tamano = Number(b.tamano);
        if (!Number.isInteger(tamano) || tamano <= 0 || tamano > MAX_SUBIDA) {
          return NextResponse.json({ error: `El archivo supera el máximo de ${MAX_SUBIDA / 1024 / 1024} MB` }, { status: 413 });
        }
        return NextResponse.json({ data: await iniciarSubida(campus, "lectura", 0, nombre, tamano, acceso.user.username) });
      }
      const subida = Number(sp.get("subida"));
      if (!Number.isInteger(subida) || subida <= 0) return NextResponse.json({ error: "Subida inválida" }, { status: 400 });
      if (accion === "parte") {
        const n = Number(sp.get("n"));
        const e = await guardarParteSubida(subida, campus, "lectura", 0, Number.isInteger(n) ? n : -1, Buffer.from(await req.arrayBuffer()));
        return e ? NextResponse.json({ error: e }, { status: 400 }) : NextResponse.json({ ok: true });
      }
      if (accion === "terminar") {
        const c = await cerrarSubida(subida, campus, "lectura", 0);
        if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
        const buf = await bytesDeSubida(subida);
        await borrarSubidas([subida]);
        if (!buf) return NextResponse.json({ error: "No se pudo leer el documento" }, { status: 500 });
        const r = leerDocumento(buf, c.nombre);
        if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.noEsPdf ? 400 : 422 });
        return NextResponse.json({ data: r.datos });
      }
      return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
    }
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No se recibió ningún archivo" }, { status: 400 });
    }
    if (file.size === 0) return NextResponse.json({ error: "El archivo está vacío" }, { status: 400 });
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "El archivo supera el máximo de 4 MB" }, { status: 413 });
    }
    // ?filas=1: el texto del PDF línea por línea, con la posición de cada trozo (para leer tablas, p. ej. un
    // inventario en PDF al cargar una carpeta en Inventario).
    if (req.nextUrl.searchParams.get("filas") === "1") {
      const p = extraerPaginasPdf(Buffer.from(await file.arrayBuffer()));
      if (!p.ok) return NextResponse.json({ error: p.error }, { status: 422 });
      const paginas = p.paginas.slice(0, 300).map((pg) =>
        pg.lineas.map((l) => l.corridas.map((c) => ({ x: Math.round(c.x), t: c.texto.trim() })).filter((c) => c.t))
      );
      return NextResponse.json({ data: { paginas, fuentesCID: p.usaFuentesCID } });
    }
    const r = leerDocumento(Buffer.from(await file.arrayBuffer()), file.name.slice(0, 200));
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.noEsPdf ? 400 : 422 });
    return NextResponse.json({ data: r.datos });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "No se pudo leer el documento" }, { status: 500 });
  }
}
