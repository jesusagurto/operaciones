# Correctivos — Sistema de Gestión (Next.js + Vercel Postgres)

Aplicación web para reemplazar el archivo `Sistema_Correctivos_2025.xlsm`:
listado y CRUD de tickets correctivos, panel con gráficos, exportación a
Excel y acceso protegido con usuario y contraseña.

## 1. Requisitos

- Cuenta en [Vercel](https://vercel.com) (gratuita sirve).
- Cuenta en GitHub (o similar) para subir el código.
- Node.js 20+ instalado en tu computadora (para el paso local de migración).

## 2. Subir el código a GitHub

```bash
cd correctivos-app
git init
git add .
git commit -m "Sistema de Correctivos"
```

Crea un repositorio vacío en GitHub y sigue las instrucciones para
subir (`git remote add origin ...` y `git push`).

## 3. Crear el proyecto en Vercel

1. Entra a [vercel.com/new](https://vercel.com/new) e importa el repositorio.
2. Framework Preset: **Next.js** (se detecta solo). Deja el resto por defecto.
3. **Todavía no despliegues** — primero añade la base de datos (paso 4) y las
   variables de entorno (paso 5); si ya desplegaste, no hay problema, solo
   vuelve a desplegar ("Redeploy") al terminar.

**⚠️ Verifica la estructura del repositorio antes de continuar.** Si subiste
el proyecto arrastrando la carpeta descomprimida completa (en vez de solo
su contenido) a GitHub, puede quedar duplicada dentro de sí misma — por
ejemplo `tu-repo/correctivos-app/package.json` en vez de
`tu-repo/package.json`. Entra a la raíz del repo en GitHub: si ves
`package.json`, `src/`, `scripts/` directamente ahí, está bien. Si en
cambio solo ves una carpeta contenedora con todo adentro, en Vercel ve a
**Settings → Build and Development → Root Directory** y escribe el nombre
de esa carpeta (en vez de mover todos los archivos de nuevo). También
confirma en esa misma pantalla que **Framework Preset diga "Next.js"** y no
"Other" — si dice "Other", el build nunca corre `next build` de verdad y
el sitio da 404 en todo aunque el código esté completo.

**Librería de Excel.** `xlsx` se instala desde el sitio oficial de SheetJS
(`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), no desde el registro de npm: la versión
del registro (0.18.5) está abandonada y tiene vulnerabilidades sin corregir. Vercel la descarga
sola al desplegar; en tu computadora basta con `npm install`.

## 4. Conectar la base de datos (Vercel Postgres / Neon)

1. En el proyecto de Vercel, ve a la pestaña **Storage** → **Create Database**
   → elige **Postgres** (Neon).
2. Vercel crea automáticamente la variable de entorno `DATABASE_URL` y la
   conecta a tu proyecto. No necesitas copiarla a mano.

## 5. Variables de entorno

En el proyecto de Vercel → **Settings → Environment Variables**, agrega:

| Variable              | Valor                                                                 |
|------------------------|------------------------------------------------------------------------|
| `SESSION_SECRET`       | Cadena aleatoria de **al menos 32 caracteres** (genera una con `openssl rand -hex 32`). Con menos, la app no arranca en producción |
| `INITIAL_ADMIN_PASSWORD` | Contraseña inicial del usuario `admin` (mínimo 8 caracteres). **Obligatoria en producción** la primera vez: sin ella no se crea el administrador |
| `LIMITE_BASE_MB`       | Opcional. Tamaño del plan de la base de datos en MB, para el aviso de espacio del Panel (por defecto `512`, el plan gratuito de Neon) |

Los usuarios y contraseñas **ya no** van en variables de entorno: se guardan
en la tabla `usuarios` de la base de datos (ver sección 10).

`DATABASE_URL` ya la puso Vercel automáticamente en el paso 4.

## 6. Crear las tablas

Necesitas ejecutar esto **una sola vez**, apuntando a la base de datos real
de Vercel/Neon. En tu computadora:

1. En Vercel → Storage → tu base de datos → pestaña **.env.local** (o
   **Quickstart**), copia la cadena `DATABASE_URL`.
2. Crea el archivo `.env.local` en la raíz del proyecto (usa `.env.example`
   como plantilla) y pega ahí `DATABASE_URL` y `SESSION_SECRET` (los mismos valores que en Vercel).
3. Ejecuta (solo `DATABASE_URL` es obligatoria aquí):

```bash
npm run db:migrate   # crea la tabla "correctivos" y las demás
```

**Alternativa sin terminal:** abre el panel de Neon (Vercel → Storage → tu base
de datos → "Browse data" o el enlace a Neon) → **SQL Editor** → pega ahí todo el
contenido de `scripts/schema.sql` → Ejecutar.

## 7. Desplegar

Vuelve a Vercel y haz clic en **Deploy** (o **Redeploy** si ya existía el
proyecto). En unos minutos tendrás tu URL, por ejemplo
`https://correctivos-app.vercel.app`.

Entra con el usuario inicial `admin` (se crea solo en el primer ingreso, con la
contraseña de `INITIAL_ADMIN_PASSWORD` (en tu computadora, si no la definiste, es `admin`); cámbiala
de inmediato con el botón **Contraseña**).

## 8. Uso diario

- **Panel** (`/dashboard`): KPIs y gráficos (monto por estado, por tipo de
  trabajo, tendencia mensual, monto por área).
- **Correctivos** (`/correctivos`): tabla con filtros (estado, área, tipo,
  lugar, búsqueda de texto, rango de fechas), paginación, editar/eliminar
  tickets, y botón **Exportar Excel** que descarga exactamente lo que
  estás viendo (respeta los filtros aplicados).

**Los filtros no se pierden.** Lo que eliges (estado, proveedor, fechas, búsqueda, orden y página)
queda en la dirección de la página. Al entrar a un ticket y volver (con **Volver/Cancelar**, al
**Guardar**, con la flecha atrás del navegador o pasando por otras pestañas — Panel, Materiales — y
volviendo con la pestaña **Correctivos**) la lista aparece igual que la dejaste y **a la misma altura**
donde ibas. También puedes copiar la dirección y compartir esa vista filtrada. Para empezar de cero,
usa **Limpiar filtros**.

**Más filtros (plegable).** Tipo, sub tipo, lugar, área y documento pendiente están en un bloque compacto
(título a la izquierda, opciones en la misma fila) que se pliega con **▸ Más filtros**; muestra cuántos
filtros de ese bloque están activos y recuerda si lo dejaste abierto o cerrado. Las categorías con una
sola opción (p. ej. Área = Mantenimiento) no se muestran porque no filtran nada.

**Proveedores: un solo nombre por empresa** (menú **Proveedores**, solo administradores). El sistema
lleva un registro de proveedores. Cada vez que se crea o actualiza un ticket (desde una OC, una
cotización, la carga masiva de documentos o escribiendo el proveedor a mano), el nombre se compara con
el registro:
1. por **RUC** (identifica a la empresa sin dudas);
2. si no hay RUC, por el **nombre comparable**: sin tildes, mayúsculas, puntos ni la forma jurídica
   («MSG Perú S.A.C.», «M.S.G. PERU SAC» y «msg peru» son la misma empresa).

Si coincide, el ticket se guarda con el **nombre oficial**; si no, se registra como proveedor nuevo. Las
otras formas en que llegó escrito quedan como *variantes*. **La OC manda:** en **cada carga de una OC** (crear el
ticket desde la OC, vincularla, reemplazarla o la carga masiva) el proveedor toma la **razón social y
el RUC tal como vienen en la OC**, y todos sus tickets se actualizan a ese nombre (y reciben el RUC si
no lo tenían). Si el ticket tenía antes el proveedor escrito de otra forma («Mantenimiento y Proyectos
Ind.»), ese registro se une al de la OC. Los proveedores que ya existían se revisan solos en segundo
plano leyendo la OC guardada en sus tickets. Un administrador puede **fijar** un nombre (📌) para que
las OC no lo cambien. Los tickets que ya existían se ordenan solos
en segundo plano: la forma más usada de cada empresa queda como nombre oficial. En la página
**Proveedores** puedes:
- **Editar** el nombre oficial o el RUC: todos sus tickets se actualizan.
- **Unir** duplicados: marca dos o más, elige cuál queda y pulsa **Unir**. También aparecen sugerencias
  de **posibles duplicados** (nombres parecidos) para unir con un clic. El RUC del que se une se sigue
  reconociendo como la misma empresa en cargas futuras.

**Buscador de proveedores.** Escribe parte del nombre: no importan tildes, mayúsculas ni puntos
(«sac» encuentra «S.A.C.»), y las palabras pueden ir en cualquier orden («peru msg»). Lo que coincide
se resalta, cada proveedor muestra cuántos tickets y qué monto tiene con los filtros actuales, y
**Enter** elige el primero. Los elegidos aparecen arriba en la lista y, con el buscador cerrado, como
etiquetas que se quitan con la ✕. Se cierra con **Listo**, con Esc o haciendo clic fuera.

**Crear un ticket.** Ya no hay formulario manual: el botón **+ Nuevo Ticket desde OC**
pide el PDF de la orden de compra, lee de él el N° de OC, la fecha, el proveedor y su RUC,
el monto, la descripción, el contrato y la fecha de entrega, los muestra para revisarlos y, al
confirmar, crea el ticket con el PDF guardado como su documento de OC. Lo que la OC no trae (ticket, lugar, área, tipo de trabajo,
fechas del proceso) se completa después en la pantalla del ticket. Una OC no se puede usar en
dos tickets. Además de la OC, un ticket se puede crear desde su cotización (ver abajo); el
servidor rechaza cualquier otra vía. Si se carga
una OC que ya existe (p. ej. una OC reemitida con otro monto), la pantalla no bloquea: muestra los
datos del ticket existente junto a los del PDF nuevo, la persona marca cuáles actualizar (y si
reemplaza el PDF guardado) y el cambio queda en el historial
(`POST /api/correctivos/[id]/actualizar-oc`).

**Crear un ticket desde la cotización.** El botón **+ OC / Cotización / Informe** de la lista acepta
también cotizaciones en PDF (una o varias a la vez). Si el nombre del archivo no indica a qué ticket
pertenece (N° de ticket o Ref), la cotización **crea un ticket nuevo** en estado **enviado**, con:
la descripción (la línea "Solicitud:", "Asunto:" o "Servicio:" del PDF; si no la trae, el nombre del
archivo), el proveedor y su RUC, la fecha de cotización y el monto con IGV (si la cotización dice "no
incluye IGV", se calcula subtotal + 18 %). El PDF queda como su documento de cotización. En la
revisión se puede cambiar a "asignarla a un ticket existente". Una misma cotización (mismo N° y
proveedor) no crea dos tickets: si ya está registrada, aparece como "Ya registrada" y se omite
(`POST /api/correctivos/desde-cotizacion`).

**Cuando llega la OC de un ticket creado desde su cotización.** Al cargar la OC con el mismo botón,
la app busca los tickets que aún no tienen OC, siguen esperándola (cotizar, enviado, Ingresado a PS)
y son del **mismo proveedor**. Si uno coincide además en el **monto** (±S/ 1), la OC se **vincula** a
ese ticket en vez de crear otro: guarda el N° de OC, sus fechas, contrato y monto, el PDF como su
documento de OC, y el ticket pasa a **Por Ejecutar**. Si hay varios por el mismo monto, se elige a
mano; si ninguno coincide en monto, se crea un ticket nuevo, pero se pueden elegir los del mismo
proveedor en la lista. Funciona también si la cotización y su OC se cargan juntas en la misma
selección (`POST /api/correctivos/[id]/actualizar-oc` con `vincular=1`). También se puede hacer desde
el ticket: subir la OC en su línea de documentos y usar "Leer OC".

**Cotizaciones de cualquier proveedor.** El lector reconoce los formatos habituales: N° con o sin
"N°" (p. ej. `612-2026/HVC`, `CA0116-2026`), fechas en número o en palabras ("Lima, 14 de setiembre de
2026"), subtotal con distintas etiquetas (Sub Total, Costo directo, Valor de venta, Total sin IGV; se
elige el que con IGV da el total) y la descripción desde "Solicitud/Asunto/Servicio", "Referencia" en
tabla o el estilo carta ("…sobre su solicitud:"), sumando el Área/Ubicación si la trae. Los PDF hechos
en Word o Excel se leen con el ancho real de cada letra, así que ya no salen palabras partidas.

**Condiciones de la cotización.** Además se leen, si el PDF las trae: **plazo** (días hábiles o
calendario), **validez** de la oferta, **garantía** (meses), **forma de pago** y las **partidas** con su
monto. Se guardan en el ticket (columna `condiciones`) y se usan así:
- la ficha del ticket muestra un recuadro "Condiciones de la cotización" con plazo, hasta cuándo vale la
  oferta, hasta cuándo rige la garantía (desde la fecha de fin) y la tabla de partidas;
- al vincular la OC, si la OC no trae fecha de entrega, se calcula **F. OC + plazo** (saltando sábados y
  domingos si son días hábiles) y queda anotado en el historial;
- alerta **"Cotización por vencer"** en la lista: tickets sin OC cuya oferta vence en 3 días o menos (o ya venció);
- el Excel exportado suma las columnas Plazo cotización, Cotización válida hasta, Garantía hasta y Forma de pago.

**Informes técnicos.** El mismo botón (**+ OC / Cotización / Informe**) acepta informes técnicos o actas
de conformidad en PDF. Se reconocen por su título ("INFORME TÉCNICO", "Informe de servicio", "Acta de
conformidad"…) y se busca el N° de OC que citan (p. ej. "según la OC PER05-0000159613"). El PDF se guarda
en la línea **Informe** del ticket de esa OC y, como siempre al cargar el informe, el ticket pasa a
**Finalizado**. Si la OC está en varios tickets se elige a mano; si no hay ningún ticket con esa OC, se
avisa y no se guarda nada. Un informe nunca se confunde con una OC ni con una cotización aunque cite su
número (`POST /api/informes/leer`, que solo lee y no guarda).

**(Retirado en nov. 2026) Cargar muchos documentos a la vez (botón "+ Documentos").** Ya no está en la app; se deja la descripción como referencia. Elige (o arrastra) todos los PDF que
tengas —OC, cotizaciones, informes técnicos, actas de conformidad, certificados, guías— sueltos o en
carpetas (botón 📁: cada subcarpeta = un trabajo). La app lee cada uno (`POST /api/documentos/leer`,
que solo lee) y los **junta por trabajo** comparando:
- el **N° de OC** que cita el documento o su nombre de archivo ("OC 162764", "…SALAVERRY - 165160");
- el **N° de cotización** (el de la cotización y el que citan la OC o el informe: "CONFORME A COTIZACIÓN Nº
  421-2026/HVC"; "SM-0196-2025" = "SM-0196-25");
- el **RUC** del proveedor (proveedores distintos nunca se juntan), el **monto** (cotización = OC ± S/ 1),
  las **fechas** (la cotización es anterior a la OC; el informe, posterior);
- la **descripción** (palabras en común, códigos como A617 o HSVLAUREATE005, piso y pabellón) y la carpeta.
Y descarta (aunque se parezca) cuando hay una **contradicción**: el documento cita **otra OC** (p. ej. un
informe de la OC PER03-0000111502 nunca va a la OC 161308), la OC dice "conforme a cotización X" y el
documento es otra cotización, el **RUC** es de otro proveedor, o (si no hay RUC) firma **otra empresa**
(nombre o dominio del correo). Resta puntos si el **monto** de la cotización difiere más de 3 % de la OC
(más de 10 %: casi la descarta; se acepta el monto con o sin IGV), si el **piso, aula o pabellón** no
coinciden, o si las fechas no cuadran. Las fichas técnicas o de atención no cuentan como informe, y solo un
informe con título reconocido (no escaneado) finaliza el ticket; si no, queda como adicional. No se vuelve
a subir un archivo que el ticket ya tiene (mismo nombre).
Además: las palabras que solo aparecen en **un** trabajo ("cortafuego", "melamine", "SAF") pesan más que
las comunes ("agua", "puerta"); las palabras del tipo de documento ("certificado", "acta", "informe") no
cuentan; se reconocen abreviaturas (SOT = sótano, OF = oficina, SS.HH. = baño); el **N° de cotización** se
compara también "de fondo" ("2026-0031-SM" ≈ "2025-0031-SMV"); el **N° de ticket** o "Ref 123" en el nombre
del archivo ubica el ticket; un **RUC distinto** ya no se descarta del todo (una persona y su empresa pueden
tener dos RUC) pero resta mucho y siempre queda con ⚠; y la **carpeta** solo cuenta si es una subcarpeta con
una sola OC (la carpeta principal o una con varias OC no junta nada).
Compara contra los demás documentos de la carga y contra los tickets que ya existen. Cada trabajo queda en
**un solo ticket**: se crea con su OC (o con su cotización si no hay OC), se vincula al ticket que creó su
cotización, o se usa el que ya tiene esa OC. Se guardan **todas** sus cotizaciones (la principal completa los
datos; las demás quedan como archivos adicionales de la línea), el informe (el ticket pasa a **Finalizado**),
el certificado, y las guías u otros documentos como adicionales. Los archivos repetidos se omiten. En la
revisión, ⚠ marca lo que se juntó solo por descripción, y cada documento tiene un selector para moverlo a
otro trabajo o no cargarlo; lo que no se pudo ubicar aparece aparte para elegirlo a mano. Los PDF escaneados
(sin texto) solo se ubican por su nombre o su carpeta. La lógica está en `src/lib/agruparDocumentos.ts`.

**Un informe de dos trabajos.** Si un informe o certificado describe dos trabajos del mismo proveedor (p. ej.
"tablero de monóxido Y correctivo IIEE ITSE", de dos OC), se propone guardarlo en los dos tickets (marcado ⚠).
En la revisión, cualquier documento tiene "+ guardarlo también en otro trabajo".

**F. fin de trabajos antiguos.** Cuando el informe finaliza el ticket, la F. fin es la **fecha del informe**
si es creíble (no futura ni anterior a la OC o a la F. inicio); si no, hoy. El historial anota cuál se usó y,
si la fecha del informe se descartó, por qué (p. ej. un informe fechado en 2024 para una OC de 2025).

**Archivos adicionales por línea.** Cada línea de documentos del ticket (Cotización, OC, Informe…) guarda su
archivo principal y, debajo, archivos adicionales (otra cotización, la guía, el acta…), con "Ver" y "Quitar".
La carpeta local de cada ticket también los incluye.

**Si una OC no se lee bien.** Prueba el PDF sin guardar nada: copia el script del final de esta sección en
`scripts/probar-oc.ts` y ejecuta `npx tsx scripts/probar-oc.ts ruta/al/archivo.pdf`: muestra qué datos se leen y
por qué falla. (Ya no viene en el repositorio para respetar el límite de 100 archivos del zip.)
El lector está hecho para las OC que genera PeopleSoft (plantillas en inglés y en español). No
puede leer PDF escaneados (imágenes), protegidos con contraseña, incompletos, ni los guardados
con «Imprimir como PDF» (sus letras quedan incrustadas de forma ilegible): en esos casos avisa y
pide usar el PDF original. Una plantilla nueva con otras etiquetas se agrega en
`src/lib/server/parsearOC.ts` (listas `ET_*` y expresiones de totales).

**Rendimiento.** La primera página de la lista se consulta en el servidor y llega ya dentro del
HTML (`src/app/correctivos/page.tsx` + `src/lib/server/lista.ts`); `loading.tsx` muestra la
estructura mientras tanto. Al guardar, cada operación hace una sola ida y vuelta a la base: el
cambio y su anotación en el historial van en la misma instrucción (guardar ticket, documentos,
eliminar, crear desde OC). La sesión del usuario se guarda en memoria 60 segundos
(`TTL_USUARIO_MS` en `auth.ts`): un cambio de contraseña o la baja de un usuario puede tardar
hasta ese tiempo en reflejarse en otras instancias.

**Sesión.** La sesión dura 7 días y se renueva sola (como mucho una vez al día) mientras la persona
siga usando la app: quien entra al menos una vez por semana no tiene que volver a iniciar sesión.

**Dos personas editando el mismo ticket.** Al guardar, el formulario envía también cómo estaba el
ticket cuando se abrió, y el servidor guarda **solo los campos que esa persona cambió**: no se deshacen
los cambios que otra persona (u otra pestaña, o un paso automático como "Finalizado" al subir el
informe) hizo mientras tanto. Si las dos cambiaron el mismo campo con valores distintos, el guardado se
rechaza con un aviso para recargar. Si se intenta salir del ticket con cambios sin guardar, la app pregunta.

**Solicitud de materiales.** El menú **Materiales** (`/materiales`) arma una solicitud y la exporta en
PDF. Se busca en el catálogo por código o por parte del nombre (sin importar tildes ni mayúsculas) y se
agregan las cantidades; también se pueden agregar materiales **fuera del catálogo** (descripción +
cantidad, con precio de referencia opcional). La pantalla calcula subtotal sin IGV, IGV (18 %) y total, y
avisa si los precios del catálogo ya vencieron (el PDF lo advierte también). El PDF se genera en el
navegador (no pasa por el servidor, así que también lo puede usar un usuario de solo lectura) y lleva el
encabezado (N° y fecha) y la tabla de materiales (N°, **N° de ticket**, descripción, cantidad y, a la derecha, la foto del material cuando es fuera del catálogo y tiene foto), **sin código, precios ni
totales** (los precios se siguen viendo en la pantalla). Diseño: franja roja, ficha
con N° y fecha, tabla con filas alternadas, cantidad grande con su unidad debajo y la foto centrada en su
columna; si son varias páginas, la cabecera de la tabla se repite. El borrador se guarda en el navegador mientras se trabaja; no se guarda en la base de datos.

*Catálogo vigente y carga de uno nuevo.* Arriba de la búsqueda se ve qué catálogo se usa (título,
artículos, hasta cuándo valen sus precios, en rojo si ya vencieron, y quién lo cargó). Un administrador
pulsa **📥 Cargar catálogo nuevo (Excel)** y elige el Excel del proveedor (hoja «catalogo» o la primera;
mismas columnas que el original: Id Articulo, Descripción, Categoria, Nombre Categoria, Id Proveedor,
Nombre Proveedor, MONEDA, Precio (sin igv), Fecha de vencimiento, Cantidad minima, Tiempo de entrega). El
Excel se lee en el navegador, se muestra un resumen (artículos, proveedor, vigencia; avisa si ya está
vencido) y, al confirmar, pasa a ser el catálogo de todos los usuarios. Se guardan los 5 últimos
catálogos. Si nunca se cargó uno, se usa el archivo que trae la app (`public/catalogo-materiales.json`).

*N° de solicitud.* Cada solicitud recibe un número correlativo **SI-<año>-<n>** (SI-2026-1, SI-2026-2,
…), compartido por todos los usuarios y sin repetirse (lo da el servidor; empieza en 1 cada año). Se
asigna la primera vez que se genera la vista previa, el PDF o el Excel, y se mantiene para esa solicitud
(aparece junto a los botones) hasta que se pulsa **Vaciar solicitud** para empezar otra.

*Historial de solicitudes.* Cada solicitud queda registrada (con su N°, fecha, solicitante, tickets,
cantidad de materiales y total sin IGV) al **descargar su PDF o su Excel**; la vista previa no la registra.
En la sección **Historial de solicitudes** de la página de Materiales se puede buscar (por N°, ticket,
usuario o material), filtrar por estado y, por cada solicitud: **Ver** sus materiales, volver a generar el
**PDF** o el **Excel**, y **Editar** (la carga arriba para corregirla; conserva su N° y al descargar se
actualiza). Cada usuario ve las suyas; los administradores ven todas y cambian el **estado**: Enviada →
Aprobada → Atendida, o Anulada (queda quién y cuándo lo cambió).

*N° de ticket por material.* En la tabla de la solicitud cada material tiene su casilla **N° Ticket**:
al escribir aparecen **sugerencias de tickets reales** (por N° Ref, código de ticket, descripción o lugar)
y, debajo, la descripción del ticket encontrado o el aviso **«No existe ese ticket»**. Se reconoce el
código del ticket o su N° Ref escrito como «512», «Ref 512», «#512» o «Nro 512». Un material nuevo toma
el ticket de la línea anterior, y **a todas** copia el de la primera línea a todas. Sale como columna en
el PDF.

*Materiales en el ticket.* Cada ticket muestra la sección **Materiales solicitados**: qué se pidió para
él, en qué solicitud (SI-…), su estado, quién y cuándo, y el costo; el total sin IGV no cuenta las
solicitudes anuladas.

*Excel de los materiales del catálogo.* El botón **📊 Excel del catálogo** descarga un Excel solo con
los materiales del catálogo de la solicitud, con **las mismas columnas y el mismo encabezado gris (con
flechas de filtro) que el catálogo original del proveedor**, precedidas por una columna **N°**: Id Articulo, Descripción, Categoria, Nombre
Categoria, Id Proveedor, Nombre Proveedor, MONEDA y Precio (sin igv) (sin fecha de vencimiento, cantidad
mínima ni tiempo de entrega); al final se agregan la **Cantidad** pedida y el **Costo total**, y debajo
**subtotal, IGV (18 %) y total**. Arriba van los datos de la solicitud (N°, fecha y cantidad de
materiales). Todas las celdas con marco; los textos largos se parten y la fila toma el alto necesario.
Los importes son fórmulas (si se cambia una cantidad o un precio, todo se recalcula) y el archivo trae
también sus resultados. Los materiales fuera del catálogo no entran en este Excel. El .xlsx se escribe
sin librerías (la versión gratuita de SheetJS no guarda bordes ni colores).

*Vista previa del PDF.* Junto a **Exportar PDF** está **👁 Vista previa**: genera el mismo PDF de la
solicitud y lo muestra en un visor dentro de la página (como los documentos del ticket), para revisarlo
antes de descargarlo. Desde el visor se puede **Descargar PDF**, **Abrir en otra pestaña** o **Cerrar**
(Esc). Solo la descarga cuenta como solicitud hecha (suma los materiales a favoritos).

*Fotos de los materiales fuera del catálogo.* Cada material fuera del catálogo (los de la lista, los que
se escriben a mano y los favoritos) muestra una **miniatura** de su foto; al hacer clic se abre el
**visor** —igual que el de los documentos del ticket— con flechas (o ← →) para pasar de una foto a otra,
**Descargar** y **Cerrar** (o Esc). Los **administradores** ven el botón **📷 Foto** para agregar fotos
(hasta 8 por material; desde el celular abre la cámara) y, debajo, **🔎 Buscar**, que abre en otra pestaña la búsqueda de imágenes de ese producto para encontrar su foto real, guardarla y subirla y pueden **borrarlas** desde el visor. Las fotos
se reducen en el navegador antes de subir (máx. 1600 px) y se guardan en Vercel Blob si está conectado
(si no, en la base). La foto queda ligada al material por su descripción: aparece en todas las
solicitudes y para todos los usuarios.

*Materiales fuera del catálogo.* Debajo del buscador hay una lista (oculta hasta que se escribe una búsqueda, igual que el catálogo) de materiales que no están en el catálogo
(`public/materiales-fuera-catalogo.json`, sacados de órdenes de compra anteriores de ELECTRO COMERCIAL TECNICA EIRL,
con el precio sin IGV de la última orden). Se agregan a la solicitud igual que los del catálogo y el mismo buscador
los filtra. Entran a la solicitud como material "libre" (sin código), así que el PDF los trata como tales. Esa lista
también se suma una sola vez (por versión del archivo) a **Materiales favoritos** en cada navegador; si se borra un
favorito no vuelve a aparecer. Cada favorito tiene un botón **Agregar** que lo pasa a la solicitud (con precio si está en el catálogo o en la lista fuera de catálogo; si no, como material libre sin precio). Para ampliar la lista, agrega renglones al JSON y sube `version`.

*Actualizar el catálogo:* cuando llegue un Excel nuevo con el mismo formato (hoja `catalogo`; columnas Id
Articulo, Descripción, Nombre Categoria, Id/Nombre Proveedor, MONEDA, Precio (sin igv), Fecha de vencimiento,
Cantidad minima, Tiempo de entrega), ejecuta `node scripts/importar-catalogo.mjs ruta/al/excel.xlsx`: genera
`public/catalogo-materiales.json` y basta con volver a desplegar. El catálogo solo lo pueden abrir usuarios con
sesión iniciada, porque contiene precios.

**Velocidad.** La página está pensada para responder rápido:
- La **región** importa más que todo lo demás: en Vercel → Settings → Functions → *Function Region*, elige la
  MISMA región que tu base Neon (Neon → Project → Region; p. ej. AWS us-east-1 = Vercel *Washington, D.C.
  (iad1)*). Con regiones distintas cada consulta tarda decenas de milisegundos más.
- La lista trae solo las columnas que muestra (de las condiciones de la cotización, solo el N° y la validez);
  si se cambia de filtro rápido, la consulta anterior se cancela.
- Las cargas masivas ("+ OC / Cotización / Informe") se descargan aparte y solo para
  administradores.
- Las notificaciones (que revisan todos los tickets) se guardan 20 s en el servidor.
- El ticket y su historial se leen a la vez; los documentos ya abiertos se vuelven a ver al instante (en memoria
  de la pestaña, nunca en el disco).
- El **Panel General** llega ya calculado dentro de la página (antes: página → código → recién ahí los datos),
  y su consulta y la del espacio usado van a la vez.
- Al pasar el mouse por un ticket de la lista se adelanta su carga, y mientras una página se prepara se ve
  al instante una pantalla de "Cargando…" (antes la pantalla anterior se quedaba quieta).
- Las notificaciones solo se vuelven a pedir cuando cambian los datos (eliminar, restaurar, cargas masivas),
  no con cada filtro, y se dibujan de a 100.
- El usuario en sesión viene ya en la página (el menú y los botones de administrador salen en el primer
  dibujo, sin esperar otra consulta), y las notificaciones se piden apenas abre la lista.
- Cualquier cambio en un ticket borra la copia de las notificaciones (en esa instancia): al volver a la lista
  se ven al día.
- **Medir:** la lista, las notificaciones, el panel y los archivos responden con la cabecera `Server-Timing`.
  En el navegador: F12 → Red → clic en la petición (p. ej. `correctivos?…`) → Tiempos: se ve cuánto tardó la
  sesión y cuánto la base de datos. Si "base_datos" pasa de ~150 ms con pocos tickets, revisa la región.
- (Retirado) Al aplicar "+ Documentos", los trabajos se procesan de a 3 a la vez (cada uno en su ticket, en orden).
- Al cargar documentos, la lista de tickets se pide en paralelo y el emparejamiento descarta enseguida los
  tickets sin nada en común (200 documentos contra 3000 tickets: ~0,7 s).

**Adjuntos en Vercel Blob (recomendado).** Por defecto los PDF y archivos se guardan dentro de la base de
datos. Con un almacén **privado** de Vercel Blob abren más rápido (llegan tal cual, sin pasar por la base) y la
base no se llena. Para activarlo:
1. En Vercel → tu proyecto → **Storage** → **Create Storage** → **Blob** → **Continue**, acceso **Private**,
   y conéctalo al proyecto (Vercel agrega sola la variable `BLOB_READ_WRITE_TOKEN` / `BLOB_STORE_ID`).
2. Vuelve a desplegar (Deployments → … → Redeploy).
Desde ese momento los archivos nuevos van a Blob, y los que ya estaban en la base **se mueven solos**, de a 25
cada 5 minutos mientras se usa la lista, sin que nadie espere. Un archivo se lee de donde esté, así que la app
funciona igual durante el traslado; el Panel muestra cuántos quedan en la base. Si Blob falla en un momento, el
archivo se guarda en la base (no se pierde la subida). Los archivos nunca quedan públicos: el almacén es privado
y solo la app, con la sesión validada, los entrega. Al borrar un archivo o un ticket (papelera), también se
borra de Blob. Si quitas Blob después, los archivos que ya están allí dejan de abrir: no lo desconectes.

### Panel: proveedores y materiales

Debajo de los gráficos del **Panel** hay dos secciones nuevas:

- **Proveedores**: por empresa (con el nombre ya unificado), cuánto se le compró **este año** (tickets con OC
  de este año), el monto histórico, sus tickets **abiertos** (no finalizados) y el **plazo promedio y máximo**
  en días desde la fecha de la OC hasta el fin del trabajo. Se ordena por "Más comprado", "Más demora" o
  "Más abiertos", y un aviso nombra a los 3 que más demoran (con al menos 2 trabajos medidos). El nombre
  abre la lista de correctivos filtrada por ese proveedor.
- **Materiales** (de las solicitudes registradas, sin las anuladas; importes sin IGV): gasto y solicitudes del
  año, gasto **de catálogo vs fuera de catálogo**, gasto por mes (últimos 12), gasto por **lugar/pabellón**
  (según el ticket que se puso en cada material) y los 10 materiales más pedidos. Los materiales sin precio
  se cuentan pero no suman.

### Cambios de proveedor en el historial del ticket

Cuando el registro de proveedores cambia el nombre o completa el RUC de un ticket (al editar o unir en la
página Proveedores, al cargar una OC o en la unificación automática), queda una línea en el **historial**
de ese ticket: `Proveedor: «antes» → «después» (motivo)` o `RUC del proveedor: (vacío) → 20… (motivo)`, con
el usuario que lo hizo (o "sistema").

### Usar la app en el celular

Se puede **instalar como app** en la pantalla de inicio: en Android (Chrome) menú ⋮ → **Instalar app** (o
"Agregar a la pantalla principal"); en iPhone (Safari) **Compartir → Agregar a inicio**. Se abre a pantalla
completa, directo en Correctivos. En el celular, las pestañas (Panel, Correctivos, Materiales…) están en una
barra fija abajo, al alcance del pulgar, y los campos no hacen zoom al tocarlos.

**Sin internet** (`public/sw.js`): con conexión, el equipo va guardando una copia de lo que se ve (páginas,
lista con sus filtros, tickets, panel, catálogo de materiales y documentos de hasta 8 MB). Además, los tickets
que muestra la lista se guardan solos en segundo plano (hasta 30 a la vez), aunque no se abran. Sin conexión:

- se ve la última copia guardada;
- los **cambios en los datos del ticket** se guardan en el equipo y se envían **solos** al volver internet
  (sin ventanas ni avisos); la solicitud de materiales también se guarda sola en el equipo y se envía al
  volver la conexión. Subir o borrar documentos sí necesita internet;
- una página que nunca se abrió con conexión muestra un aviso con "Reintentar" e "Ir a la lista guardada".

**Guardado automático del ticket**: ya no hay botón "Guardar cambios" ni la pregunta "¿Salir sin guardar?".
Cada cambio queda al instante en el equipo y, un segundo después, se envía al servidor (solo los campos
cambiados, como antes). Junto a "Volver" una línea discreta dice "Guardando…", "✓ Guardado" o "Guardado en el
equipo · se envía solo al volver internet". Si otra persona cambió el mismo dato al mismo tiempo, el aviso
aparece arriba del formulario (no se pisa el cambio de nadie).

Al **cerrar o iniciar sesión**, o si la sesión vence, se borra todo lo guardado en el equipo. El modo sin
internet solo funciona en la versión publicada (Vercel), no con `npm run dev`. Se guardan como máximo 400
copias; las más antiguas se descartan solas.

### Inventario de equipos (página Inventario)

Lista única de los equipos de aire acondicionado, ventilación, extracción, presurización y cortinas de aire.
La primera versión es la consolidación de tres Excel (`public/inventario-equipos.json`): **INVENTARIO DE
EQUIPOS**, **análisis de aire acondicionado UPC San Isidro 2026** y **Depreciados con observaciones**. Un
equipo que aparece en varios archivos es una sola fila (se une por su código); los repetidos con la misma
serie, marca y modelo se omiten y se listan al final. El registro contable usa otros códigos: no se suma,
solo se enlaza por N° de serie o código de barra.

En la página:

- **KPI** (equipos, operativos, con observación, inoperativos, sin informe, recomienda reemplazo, vida útil
  superada) que siguen a los filtros; un toque filtra. **Tipo de equipo** (Aire acondicionado: Split, VRV/VRF,
  Fan coil de agua helada; Ventilación: Jetfan, Inyector, Ventilador centrífugo; Extracción: Extractor,
  Extractor de monóxido; Presurizador; Cortina de aire; Damper) y **buscador**.
- **Gráficos**: estado de mantenimiento por tipo de equipo y antigüedad (año de fabricación o ingreso).
- **Mapa por pabellón y piso**: equipos, inoperativos y con observación por casilla, con color según el
  problema; un toque filtra ese piso.
- **Prioridad de reemplazo**: inoperativos o con reemplazo recomendado, ordenados por puntaje (inoperativo
  100, recomienda reemplazo 60, con observación 10, y 0,3 por mes pasado de su vida útil, máx. 60). Con un
  precio de referencia por tipo (lo pone el usuario y se guarda en su equipo) se estima el costo total.
- **Datos por completar**: sin informe, sin año, sin serie, sin marca/modelo, sin código, sin pabellón/piso.
- **Ambientes con más correctivos** y, en la ficha de cada equipo, sus **correctivos del mismo ambiente**:
  cruce aproximado por ubicación (código de aula como A617/B406 o nombre del ambiente), porque los tickets
  no traen el código del equipo. Se carga solo al pedirlo.
- **Ficha** de cada equipo con su **QR**; **Etiquetas QR** imprime las etiquetas de los equipos filtrados
  (al escanear se abre `/inventario?equipo=CÓDIGO`, con la ficha abierta).
- **Actualizar estado tras el mantenimiento** (administradores): estado, informe, alerta y observaciones de
  un equipo; queda quién y cuándo.
- **Aforo** (pestaña): aforo total del campus, por pabellón (tarjetas que filtran), por piso (barra con el subtotal)
  y por ambiente (área m², índice de ocupación, aforo por área y por mobiliario, aforo elegido y norma). Los
  ambientes marcados (*) en el cuadro se muestran con «no suma» (no cuentan para el aforo total del local); el
  subtotal de cada piso es el del cuadro. Buscador de ambientes. El cuadro de San Isidro (07.2024: 5025 personas,
  Pab. A 3237 y Pab. B 1788) viene en `public/inventario-equipos.json` (clave `aforo`) para el campus principal.
  Los administradores cargan otro con **Cargar cuadro de aforos (Excel)** (una hoja por pabellón: «PABELLÓN A»,
  encabezado Ambiente | Área | Índice | aforo por | aforo elegido | parcial | subtotal | norma, filas «AFORO 1º PISO»
  y «AFORO TOTAL»); se ve una vista previa y se guarda por campus en `inventario_config` (clave `aforo`;
  reemplazar el cuadro guardado pide un segundo clic).
- **Descargar Excel**: **«Tipo de equipo»** es solo la categoría (Aire acondicionado, Ventilación, Extracción,
  Tableros eléctricos, Proyectores…) y **«Detalle del tipo»** lo que la precisa sin repetir (en aire acondicionado,
  ventilación y extracción empieza con el sistema: «Agua helada · FAN COIL», «Expansión directa · SPLIT · UE SPLIT
  PARED»; en los demás, «TABLERO DE CONTROL · ADOSADO»). Una hoja por tipo de equipo. Al final van **ocultas**
  Sistema, Tipo y Subtipo tal cual: al volver a cargar el Excel no cambia nada (probado con 1276 equipos). Sin ellas,
  «Tipo de equipo» + «Detalle del tipo» recuperan el sistema. De un libro descargado se carga solo la hoja «Todos».
- **Descargar Excel** de lo filtrado y, en la pestaña Datos, **Cargar equipos desde Excel** (administradores):
  - Al terminar de leer los archivos pregunta **«¿Qué quieres hacer con esta información?»**:
  - **Agregar al inventario**: suma solo los equipos nuevos (mismo código; sin código, misma serie+marca+modelo
    o mismo equipo y ubicación cuentan como repetidos). Los que ya están no cambian.
  - **Reemplazar el inventario**: pasa a ser solo los equipos de los archivos elegidos, sin repetidos. Pide un
    segundo clic de confirmación con cuántos se quitan y cuántos quedan.
  - **Descargar plantilla** (con una fila de ejemplo). También se reconocen otros Excel: columnas como
    Cód. Equipo, Nombre equipo, Ambiente, Estado en mantenimiento…; pabellón «A» o «PABELLÓN A»; piso «1»,
    «PISO1», «S3»; nombres de sistema y marca se unifican (AA. AGUA HELADA → Agua helada, S&P → SOLER & PALAU).
    Los códigos numéricos recuperan sus ceros (7674 → 00007674). Los repetidos dentro del Excel se omiten. Se guardan las 5 últimas versiones (tabla `inventario_equipos`,
  ruta `/api/inventario`). Mientras nunca se haya editado, se usa el archivo de `public/`.

**Control del inventario** (desde que el inventario está guardado en la app; la primera visita de un
administrador guarda la consolidación inicial):

- **Ticket ↔ equipo exacto**: en cada ticket, «Equipo del inventario» (se elige escribiendo código, equipo o
  ubicación, o con «Escanear QR» en los celulares que lo permiten, p. ej. Chrome en Android). Queda en el
  historial del ticket. En el inventario: **Gasto en correctivos por equipo** y % frente al precio de
  reemplazo (desde 50 % conviene evaluar reemplazarlo). Tabla `equipo_correctivos`.
- **Bitácora** por equipo: cambios de estado (antes → después), mantenimientos con su fecha e informe, y
  verificaciones en campo. Las **fallas** (pasar a inoperativo o con observación) suman a la prioridad de
  reemplazo (15 c/u, máx. 45). Tabla `inventario_bitacora`.
- **Evolución**: una foto de los KPI por mes (tabla `inventario_kpi_mensual`), con su gráfico.
- **Verificación en campo**: en la ficha, «✓ Verificado hoy» (con nota) y **fotos de la placa**; KPI
  «Verificados <año>» (un toque muestra los no verificados).
- **Plan de reemplazo por años**: presupuesto de cada uno de los 3 próximos años; los equipos se reparten
  en orden de prioridad según el precio de referencia de su tipo.
- **Mantenimiento preventivo**: último mantenimiento (el registrado en la app o, si no hay, el informe del
  Excel de nov-2025) + frecuencia por categoría (sugeridas: aire acondicionado 3 meses, ventilación,
  extracción, presurizador y cortina 6, damper 12; editables) → vencidos, próximos 30 días, al día, sin
  registro; KPI «Mantenimiento vencido».
- **Más sistemas**: un Excel subido puede traer otros sistemas (bombas, tableros, UPS, ascensores…): su
  «Sistema» es la categoría y su «Tipo», el subtipo.

Precios de referencia, presupuestos y frecuencias se guardan para todos (tabla `inventario_config`; los
editan los administradores).

La página Inventario se asigna a los usuarios como las demás (página Usuarios).

### Automatizaciones

1. **Estado por fechas**: un ticket "Por Ejecutar" cuya fecha de fin del trabajo (o, si no la tiene, la de
   entrega de la OC) ya pasó y aún no tiene informe pasa solo a **"Esperando Informe"**. Si sigue así más de
   15 días, se marca como atrasado. Queda en el historial ("automático: pasó la fecha de…").
2. **Ticket desde la solicitud de materiales**: si un material lleva un N° de ticket que no existe, aparece
   "Crear ticket" (administradores). Abre la lista con una franja que lo recuerda: el próximo ticket que se
   cree con su OC o cotización nace con ese N° y la solicitud queda enlazada sola (los tickets se siguen
   creando solo desde un PDF, como siempre).
3. **Proveedor sugerido**: en el ticket, según el tipo/sub tipo de trabajo, se muestran los proveedores que
   más lo han hecho (primero en ese lugar), con su precio y plazo promedio; un toque lo pone en el ticket.
4. **Revisión automática** dentro del ticket (sin ventanas), cuando algo no cuadra: RUC distinto al del
   registro, N° de OC distinto al del documento, monto distinto de la cotización (con o sin IGV),
   cotización vencida sin OC, fechas imposibles, Finalizado sin informe, informe sin fecha de fin, o más de
   15 días esperando el informe.
5. **Solicitud atendida sola**: una solicitud Enviada o Aprobada cuyos materiales tienen todos un ticket,
   y todos esos tickets están Finalizados, pasa a **"Atendida"** (autor "sistema").

Las automatizaciones 1 y 5 corren en segundo plano al usar la lista o el historial de solicitudes, como
mucho cada 30 minutos (sin costo extra apreciable).

### Consumo mínimo en Vercel y Neon

La app está ajustada para gastar lo menos posible del plan:

- El proxy (control de sesión) no se ejecuta para el logo, el ícono, el manifiesto ni el service worker.
- Las pestañas del menú no se precargan solas; un ticket de la lista solo se precarga si el mouse se queda
  sobre él un momento.
- El ticket y la solicitud de materiales se envían al servidor una vez por pausa al escribir (2,5 s).
- Los documentos ya abiertos se toman del equipo (no se vuelven a descargar de Vercel/Blob).
- Los tickets para usar sin internet solo se precargan en la app instalada (máx. 15, una vez al día).
- Los paneles de proveedores y materiales se reutilizan 3 minutos; las notificaciones, 20 s; la sesión, 1 min.
- Las tareas de fondo (papelera, traslado a Blob, unificación de proveedores) corren como mucho cada 5 min
  a 1 hora, después de responder.
- Las rutas que leen PDF se cortan al minuto si algo se traba (`maxDuration = 60`).

**Fluidez**: aunque las pestañas no se precargan solas, se piden apenas el dedo toca la pantalla o el mouse
se posa encima (antes de soltar), igual que un ticket al tocar su fila; así abren casi al instante sin gastar
de más. En el celular la barra superior no usa desenfoque (hace saltar el desplazamiento en equipos
sencillos), los toques no esperan el doble toque, y el Panel reserva el lugar de los gráficos mientras cargan
(la página no salta). La búsqueda en el catálogo (15 000 materiales) responde en menos de 10 ms.

Recomendado en los paneles (no se configura desde el código): en Vercel → Settings → Functions, la
**región** igual a la de la base Neon (menos espera = menos tiempo cobrado) y **Fluid Compute** activado;
en Neon, la suspensión automática por inactividad (5 min) activada.

### Panel ordenado en pestañas

El Panel muestra arriba solo lo esencial: monto total, atrasados, pendientes y finalizados, y una línea de
**"Requiere atención"** (atrasados, cotizados sin OC fuera del SLA, base de datos llena) que lleva a donde se
resuelve. El detalle va en pestañas: **Resumen** (tendencia mensual y monto por estado), **Gastos** (tipo de
trabajo, área y proveedor), **SLA cotización → OC**, **Proveedores** y **Materiales**. La pestaña elegida se
recuerda en cada equipo.

### Montos en dólares

La app lee las OC y cotizaciones en **dólares (US$)** y las guarda en dólares, con su equivalente en soles.

- **Al leer el PDF** (crear ticket desde OC o cotización, carga masiva, subir la OC o la cotización al ticket):
  se detecta la moneda; si es US$, el ticket guarda **moneda US$, monto en dólares y tipo de cambio**, y el
  **monto en soles** (= dólares × tipo de cambio).
- **Tipo de cambio**: el impreso en el documento ("Tipo de cambio", "Exchange rate", "T.C."), si lo trae; si
  no, el **último usado** en la app (queda anotado en el historial para revisarlo). Si todavía no hay ninguno,
  el ticket queda con el monto en dólares y "sin T.C." hasta que se escriba.
- **En el ticket**: junto a "Monto" se elige **S/ o US$**. En US$ se escribe el monto en dólares y el T.C.
  (entre 2 y 10), y se ve el equivalente en soles. El T.C. que se escribe pasa a ser la referencia.
- **Lista, ficha impresa y Excel**: se ve "US$ 56,422.72" con su equivalente en soles; el Excel trae las
  columnas Moneda, Monto US$ y Tipo de cambio. Los totales del panel, el presupuesto y los informes suman
  en soles (con el equivalente).
- La carga masiva empareja una OC en dólares con el ticket creado desde su cotización en dólares por el
  mismo monto en US$.

### SLA cotización → OC

Mide los **días hábiles** (lunes a viernes; los feriados no se descuentan) desde la **fecha de la cotización**
hasta la **fecha de emisión de la OC**. Meta: **5 días hábiles** (`SLA_COTI_OC_DIAS` en `src/lib/shared.ts`).

- **Ticket**: debajo de "F. OC" se ve el SLA ("3 días háb. ✓" o "en curso: 7 días háb. · meta 5"). Si la OC
  tiene fecha anterior a la cotización, avisa que hay un dato a revisar.
- **Notificaciones de la lista**: "SLA de OC vencido" para tickets cotizados que siguen sin OC más allá de la meta.
- **Panel**: promedio, % dentro de la meta, tickets esperando OC (y cuáles están fuera), promedio por mes y por
  proveedor (OC de los últimos 12 meses).
- **Excel** (exportar): columnas "SLA cotización → OC (días hábiles)" y su estado.
- **Informe mensual** (pantalla y PDF): SLA de las OC emitidas en el mes.

### Varios campus (datos separados)

La app maneja más de un campus con los datos **completamente separados**: tickets, adjuntos, historial,
solicitudes de materiales, inventario (con su bitácora, configuración e indicadores) y las 6 páginas de Gestión.
Hoy hay dos: **UPC San Isidro** (todo lo que ya existía) y **UPC Villa** (empieza vacío). La lista está en
`src/lib/shared.ts` (`CAMPUS`): para agregar otro se suma una línea; el nombre visible se puede corregir ahí.

- **Cada usuario tiene un campus** (página Usuarios → columna Campus). Ve y registra solo los datos de ese campus.
  Con **"Todos los campus"** aparece un selector en la barra superior para cambiar de campus (se recuerda en el
  equipo). Los administradores que ya existían quedaron con "Todos los campus"; los de solo lectura, con San Isidro.
- **Administrador de un campus** (por ejemplo, el de Villa): crea, edita y borra solo en su campus, y en Usuarios
  solo ve y crea usuarios de su campus. La página Proveedores (directorio común de empresas y RUC) es solo para
  quien administra todos los campus.
- **Numeración**: cada campus tiene su propio N° Refer. (Villa empieza en 1). El N° de OC y el de ticket siguen
  siendo únicos entre campus: una misma OC no se puede registrar dos veces, y el aviso dice en qué campus está.
- **Inventario**: Villa empieza vacío y se carga con su Excel (Inventario → Datos → modo Reemplazar o Agregar).
- **Reportes por QR**: los QR que se imprimen desde un campus llevan ese campus; el reporte llega a su bandeja.
- Un ticket de otro campus responde "no encontrado"; los PDF y Excel llevan el nombre del campus.

Al desplegar, la base se actualiza sola (columna `campus` en las tablas, todo lo existente queda en San Isidro).

### Gestión (6 páginas nuevas)

En la barra aparece **Gestión** (en el celular, 🗂). Adentro hay una pestaña por página; a cada usuario de solo
lectura se le asigna cada una por separado (Usuarios → páginas). Todo se guarda solo al escribir, sin botón
"Guardar" ni ventanas emergentes; borrar pide un segundo toque en el mismo botón.

- **Garantías** (`/gestion/garantias`): la garantía sale de la cotización del ticket (meses, contados desde la
  fecha de fin) o se agrega a mano. Muestra cuándo vence cada una, las que vencen en 30 días y los **posibles
  reclamos**: tickets abiertos durante la garantía en el mismo equipo del inventario, o en el mismo ambiente
  (A-301, B401…) y la misma especialidad. En la ficha de ese ticket nuevo aparece el aviso "podría estar en
  garantía". Se registra el estado del reclamo al proveedor. Excel.
- **Agenda y contratistas** (`/gestion/agenda`): calendario semanal con los trabajos en obra (de la fecha de
  inicio a la de fin o a la entrega de la OC), los "por programar" y, por trabajo, los riesgos (altura, caliente,
  eléctrico, espacio confinado: se sugieren por la descripción) y el estado del permiso de trabajo. En
  "Contratistas y documentos": SCTR salud y pensión (obligatorios), pólizas, enlaces y personal autorizado, con
  aviso 30 días antes del vencimiento.
- **Presupuesto** (`/gestion/presupuesto`): monto anual por cuenta frente al gasto de los tickets (por fecha de
  OC; comprometido = sin finalizar, ejecutado = finalizado), gasto por mes, proyección al ritmo actual y aviso
  desde el 80 %. Muestra aparte lo pedido en solicitudes de materiales.
- **Preventivos contratados** (`/gestion/preventivos`): servicios por frecuencia (puertas cortafuego, ascensores,
  pozos a tierra, cisternas, extintores…; "+ Servicios sugeridos" los carga con frecuencias de referencia que se
  ajustan al contrato). Último y próximo servicio, marca ITSE, enlace al informe o certificado, historial con
  "Registrar realizado" y calendario de 12 meses.
- **Reportes por QR** (`/gestion/reportes`): "Imprimir QR de ambientes" arma etiquetas (también con los
  ambientes del inventario). Quien escanea abre **/reportar** —página pública, sin usuario— y envía lugar, tipo,
  descripción y foto. Llegan a la bandeja con "✓ desde QR" (firma válida) o "sin QR válido". Se cambia el estado,
  se enlaza al N° Ref. del ticket que lo atiende y se copia el texto para el proveedor. Los tickets se siguen
  creando desde la OC o la cotización. Protección: 6 reportes cada 15 min por conexión, 80 en total, máximo 300
  sin revisar, campo trampa para robots, tiempo mínimo de llenado y foto de hasta 4 MB (el celular la reduce).
- **Informe mensual** (`/gestion/informe`): resumen del mes (tickets, gasto y presupuesto, preventivos,
  garantías, contratistas con faltantes, reportes e inventario) con comentarios para gerencia y **Descargar PDF**.

Todo se guarda en una sola tabla nueva, `gestion_registros` (se crea sola al desplegar).

## 9. Estructura del proyecto

```
src/
  app/                       páginas y rutas (lo que ve el navegador)
    login/  dashboard/  usuarios/
    correctivos/             lista y /[id] (ver y editar el ticket)
    materiales/              solicitud de materiales (PDF)
    inventario/              inventario de equipos
    gestion/[modulo]/        Gestión: garantías, agenda, presupuesto, preventivos, reportes, informe
    reportar/                formulario público de reporte por QR (sin sesión)
    api/                     auth/[accion] (login, logout, me, password), usuarios, correctivos (+ archivos,
                             documentos, desde-oc, actualizar-oc, aplicar-cotizacion, avisos; POST
                             /api/correctivos/[id] = restaurar de la papelera), gestion/[modulo], inventario,
                             ordenes-compra, cotizaciones, materiales, dashboard, export
  components/
    layout/                  barra superior, logo y cambio de contraseña (TopNav.tsx)
    gestion/                 las 6 páginas de Gestión (Modulos.tsx)
    ticket/                  formulario, documentos, historial, ficha imprimible,
                             guardado en carpeta, etiqueta de estado
    lista/                   tarjetas, filtros, notificaciones y carga de OC de la lista
    materiales/              buscador de materiales y solicitud
    dashboard/               gráficos (se cargan aparte) y tipos del panel
  lib/
    server/                  solo servidor: base de datos, sesión, filtros SQL,
                             historial, límite de intentos de login, lector de PDF
                             (OC y cotizaciones)
    client.ts                solo navegador: usuario en sesión, carpeta local
    shared.ts                común: tipos, listas desplegables, formatos,
                             reglas de archivos, acceso por página
    materiales.ts            catálogo, totales e IGV de la solicitud de materiales
    gestion.ts               Gestión: tipos y cálculos (garantías, riesgos, preventivos, contratistas)
    solicitudPdf.ts          PDF de la solicitud de materiales y del informe mensual
    importarExcel.ts         importar materiales desde Excel
  proxy.ts                   control de acceso (sesión y rol de solo lectura)
public/                      logo, catálogos de materiales (JSON) y tableros-circuitos.html
scripts/                     schema.sql y migrate.mjs (crean las tablas), importar-catalogo.mjs
```

## 10. Usuarios, roles y archivos adjuntos

**Usuarios y roles.** Entra como administrador y abre **Usuarios** en la barra
superior. Hay dos roles:

- **Administrador**: crea, edita y elimina tickets y archivos, y gestiona usuarios.
- **Solo lectura**: ve y filtra tickets, abre archivos y exporta a Excel, sin modificar nada
  (el servidor bloquea cualquier cambio aunque se intente por fuera de la pantalla).

Cualquier usuario puede cambiar su propia contraseña con el botón **Contraseña** de la barra superior (pide la actual). Desde la página Usuarios, el administrador también restablece la de cualquier otro, se desactivan o eliminan
usuarios. Al crear o editar un usuario de solo lectura se marcan las páginas a las que entra
(Panel, Correctivos, Materiales); si se marcan todas, también verá las páginas que se agreguen en el
futuro. Al eliminar un usuario se borra también su borrador de materiales, y si después se crea otro
con el mismo nombre, las sesiones antiguas no le sirven. No se puede eliminarse ni quitarse el rol a uno mismo, y siempre
queda al menos un administrador activo. Las tablas `usuarios` y `archivos` se
crean solas la primera vez que la app las necesita.

**Archivos adjuntos.** En la pantalla del ticket (`/correctivos/[id]`) hay una
sección "Archivos adjuntos": los administradores agregan PDF, imágenes, Word o
Excel (máx. 4 MB por archivo, 20 por ticket; se guardan tal cual, sin reducir) y
cualquier usuario puede abrirlos con el enlace. Se guardan en la misma base de
datos Postgres, así que no requieren conectar ningún servicio nuevo; si algún
día se necesitan archivos más pesados, el cambio natural es Vercel Blob. Como los adjuntos
ocupan espacio de la base, el **Panel** muestra a los administradores cuánto se usa del plan
(`LIMITE_BASE_MB`) y avisa desde el 70 %.

**Guardar en una carpeta del computador.** En la pantalla del ticket, el botón
**Guardar en carpeta** crea dentro de la carpeta elegida una carpeta por ticket
(`123_Descripción del ticket/`: N° de referencia, guion bajo y la descripción) con una subcarpeta por cada documento que tenga archivo
(`visita_tecnica/`, `cotizacion/`, `oc/`, `informe/`, `certificado/`), y dentro de cada una el
archivo adjunto. No se guarda nada más (ni fichas ni datos sueltos). Si cambias
el archivo de una línea, el anterior se quita de su subcarpeta. En la lista,
**Guardar vista en carpeta** hace lo mismo con todos los tickets que cumplen los
filtros. La carpeta se elige una sola vez
y queda recordada en ese navegador (al reabrirlo, Chrome puede pedir un clic
para permitir de nuevo el acceso). Solo funciona en Chrome o Edge en computador.

**Guardado automático.** Una vez elegida la carpeta, el ticket se guarda solo
cada vez que se guardan cambios, se crea un ticket o se agrega/quita un documento,
y de forma "mejor esfuerzo" al cerrar la pestaña/navegador. Se puede apagar con
la casilla junto al botón. Si Chrome quitó el permiso de la carpeta (al
reabrirlo), lo vuelve a pedir en el siguiente clic en "Guardar cambios".

## 11. Editar las listas desplegables

Las opciones de **Estado**, **Tipo de trabajo**, **Sub tipo**, **Área** y
**Lugar** están en `src/lib/shared.ts` (sección "opciones"). Edita ese archivo, sube el cambio
a GitHub y Vercel volverá a desplegar automáticamente.

## 12. Seguridad

Medidas que ya trae la app (no hay que configurar nada más que las variables de la sección 5):

- **Acceso:** toda página y toda ruta de la API exige sesión; el rol y el estado del usuario se leen de
  la base en cada petición (un usuario desactivado pierde el acceso en máx. 1 minuto). Cada ruta vuelve
  a comprobar el rol por su cuenta, además del control general (`src/proxy.ts`).
- **Contraseñas:** guardadas con bcrypt (8 a 72 caracteres). Límite de intentos: 5 fallos por usuario
  e IP y 30 por IP en 15 minutos, también al cambiar la contraseña. Cambiarla cierra las demás sesiones.
- **Sesión:** cookie `HttpOnly`, `Secure` y `SameSite=Lax`, firmada con `SESSION_SECRET` (mín. 32
  caracteres); dura 7 días desde el último uso. **Cerrar sesión la invalida también en el servidor**
  (tabla `sesiones_cerradas`): aunque alguien hubiera copiado la cookie, deja de servir. Solo cierra
  esa sesión; las de otros equipos del mismo usuario siguen abiertas.
- **Cotizaciones:** una misma cotización (proveedor + N°) no puede crear dos tickets, ni subiéndola
  dos veces al mismo tiempo: lo impide una clave única en la base (tabla `cotizaciones_tickets`). Al
  leer una cotización desde el ticket, los datos salen siempre del PDF guardado (si el navegador envía
  el archivo, solo se usa si su huella SHA-256 coincide con la del guardado).
- **Dos personas a la vez:** si dos personas (o dos pestañas, o la carga masiva) guardan el mismo
  ticket al mismo tiempo, ninguna pisa a la otra. Los documentos se combinan solos: se vuelve a leer
  el ticket y se aplica solo la línea que tocaste. En los datos del ticket, si hay choque se avisa
  para que recargues. Además, nunca puede quedar el sistema sin un administrador activo, aunque dos
  admins se quiten el rol al mismo tiempo.
- **Archivos enlazados:** un adjunto que el ticket todavía muestra en sus documentos no se puede
  borrar (evita enlaces rotos si una pestaña con datos viejos intenta limpiar). Al vaciar la papelera,
  solo se borran de Blob los archivos de los tickets que realmente se eliminaron.
- **N° Ref nunca se repite:** aunque se elimine para siempre el ticket con el número más alto, el
  siguiente ticket nuevo recibe un número mayor (la tabla `refer_tope` recuerda el más alto borrado;
  se crea sola al desplegar).
- **Peticiones desde otros sitios (CSRF):** toda escritura que no venga de la propia app se rechaza.
- **Redirección tras el login:** solo a páginas de este mismo sitio.
- **Datos:** consultas SQL siempre con parámetros; validación de todos los campos en el servidor.
- **Archivos:** solo PDF, imágenes, Word y Excel (sin SVG ni HTML), máx. 4 MB; se sirven con su tipo
  fijo, `nosniff` y sin quedar guardados en la caché del navegador. El lector de PDF tiene límites de
  tamaño contra archivos maliciosos.
- **Cabeceras:** CSP, HSTS, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`
  (ver `next.config.ts`).
- **Registro de actividad:** la página **Usuarios** muestra los inicios de sesión, intentos fallidos,
  bloqueos, cambios de contraseña y cambios de usuarios (con fecha, usuario e IP; se conservan 180 días).
- **Dependencias:** Next.js 16.4.5 (parche de seguridad de noviembre de 2026) y SheetJS 0.20.3.
  Revisa cada mes si hay versiones nuevas de Next.js con correcciones de seguridad.

Lo que depende de ti: usar contraseñas fuertes, dar el rol de administrador solo a quien lo necesita,
desactivar a quien deja de trabajar con la app y revisar de vez en cuando la actividad de seguridad.


## Vista uniforme

Todas las páginas usan el mismo encabezado (`EncabezadoPagina` en `TopNav.tsx`): campus o sección arriba en rojo,
título, una línea de descripción y las acciones a la derecha, con el mismo ancho (`CONTENEDOR`). En `globals.css`
hay un acabado común: foco suave en los campos, tablas con cifras alineadas y fila marcada al pasar el mouse, y
barras de desplazamiento finas. Las páginas con sesión llevan un pie con el sistema, el campus y el usuario.
En la página Panel hay una barra agrupada: datos (Exportar Excel de todos los tickets del campus, Guardar en carpeta,
Cargar Excel), administración (Papelera, Proveedores, Usuarios) y Cambiar contraseña. La lista de correctivos ya no
lleva esos botones ni «+ Documentos» (se quitó). Detalle de los botones: «Cargar Excel» (administradores: agrega equipos al inventario del
campus con el mismo cargador de la página Inventario, `src/components/inventario/CargaExcel.tsx`), «Proveedores» (administrador de todos los campus), «Usuarios»
(administradores) y «Cambiar contraseña». Ya no hay páginas /usuarios ni /proveedores: esas direcciones llevan al Panel
con la sección abierta (`/dashboard?vista=usuarios` o `?vista=proveedores`). La barra superior ya no muestra el usuario.
En Usuarios, el acceso a páginas se muestra resumido ("Todas las páginas" / "5 de 10") y se edita al abrirlo.

## Ordenar la lista por columna

En la lista de correctivos (y en la papelera) se ordena tocando el título de la columna; otro toque invierte el orden:
Ref, F. emisión (de la OC), Proveedor (A → Z), Monto (de mayor a menor), Estado (en el orden del flujo) y Docs
(primero los que tienen más documentos pendientes). Los órdenes están en `ORDENES` de `src/lib/server/utils.ts`.


## Búsqueda por texto

Se quitó la caja de búsqueda de la lista (no se usaba). La API sigue aceptando `?q=` (varias palabras, sin tildes) y,
si una vista guardada la trae, aparece como etiqueta «Búsqueda» y las coincidencias se resaltan.

## Colores

La paleta vive en `src/app/globals.css` (`:root`): rojo UPC (#d0112d) como acento, azul marino, verde (#127a56) para
lo cumplido, azul de apoyo (#2f6fb0) y grises neutros. Los estados del ticket usan una escala fija (`ACENTO_ESTADO` en
`filtrosLista.ts` y `ESTADO_COLORS` en `shared.ts`): gris → celeste → ámbar → naranja → violeta → verde.

## Lista: filtros aplicados, atajos, exportar y cambio de estado

- **Filtrando por:** sobre la tabla, una etiqueta por filtro aplicado (búsqueda, fechas, estado, proveedor, lugar…);
  la × lo quita y «Quitar todos» limpia todo.
- **Exportar lo que veo (N):** Excel solo con los tickets que cumplen los filtros y la búsqueda actuales.
- **Atajos de fecha** bajo Desde/Hasta (fecha de registro): Este mes, Mes pasado, Últimos 30 días, Últimos 3 meses,
  Este año. Otro clic en el mismo atajo lo quita.
- **Cambio de estado (administradores):** clic en la etiqueta de estado de una fila para cambiarlo sin abrir el ticket,
  o marcar varias filas y usar la barra «Cambiar estado a…». Usa el mismo PUT que la ficha (con control de cambios
  simultáneos); al pasar a «Finalizado» sin F. fin, se pone la fecha de hoy y se avisa.

## Inventario: Excel con una hoja por sistema

«Descargar Excel» en Inventario genera un solo archivo: la hoja «Todos» (los equipos visibles) y una hoja por cada
sistema (Aire acondicionado, Tableros eléctricos, Extracción…), ordenadas de la que tiene más equipos a la que tiene
menos, cada una con sus filtros de encabezado. `crearXlsx` en `src/lib/importarExcel.ts` acepta varias hojas.

## Velocidad

- **Panel → Velocidad** (administradores): muestra en qué región corre la app (Vercel), en cuál está la base
  (Neon, según `DATABASE_URL`, sin mostrar datos de acceso), cuánto tarda cada consulta y la región de Vercel
  recomendada (`GET /api/auth/velocidad`).
- **La base se despierta antes de hacer falta:** la pantalla de ingreso y la app al volver a la pestaña (tras 4 min
  o más) llaman a `GET /api/auth/despertar` (un `SELECT 1`, como mucho cada 20 s por instancia, sin datos).
- Lo que más pesa y no se arregla con código: que la **Function Region** de Vercel (Settings → Functions) no esté
  en la misma región que la base de Neon, y que Neon se apague tras 5 min sin uso (plan gratuito).
- **Arranque en frío (10/12/2026):** la comprobación rápida del esquema exigía el índice único `uq_correctivos_refer_campus`. Si la base tiene N° Ref repetidos en un campus, ese índice no se puede crear; entonces **cada arranque en frío de cada ruta** volvía a correr las ~40 sentencias de `crearTablasExtra`, una tras otra (varios segundos antes de responder). Ahora ese índice se revisa aparte (`referCampus`) y solo se reintenta esa sentencia (`crearIndiceReferCampus`).
- **Inventario, al escribir en el buscador:**
  - el texto de búsqueda de cada equipo se arma una sola vez (`textoFiltro`, con WeakMap); antes se normalizaba en cada tecla, tres veces por equipo, incluidas las observaciones;
  - los códigos de aula con equipos se calculan una vez por inventario (`codigosConEquipos`).
- **Buscar por sistema:** si una palabra buscada nombra un sistema del inventario («proyector», «proyectores», «acceso», «jetfan», «presurización»…), esa palabra se busca solo en lo que el equipo **es** (sistema, tipo, nombre, marca y modelo), no en sus observaciones ni en su ubicación (`esPalabraDeSistema`, `textoEs`). Antes «proyector» mostraba 111: los 110 proyectores y el fan coil 00008823 del aula A304, cuya observación dice «equipo encima de proyector».
- **Más velocidad (10/12/2026):**
  - **Campana: 2 consultas en paralelo en vez de 5 en fila.** Los avisos de preventivos, seguridad, contratos y presupuesto llegan juntos por `GET /api/gestion/campana?m=…&anio=…`. Esa ruta arma cada módulo igual que su propia ruta (`?avisos=1`) y solo si el usuario tiene acceso a esa página (`puedeVerRuta`). Los avisos de tickets se piden al mismo tiempo. Antes eran 5 peticiones, una después de otra: cada una con su arranque en frío y su validación de sesión.
  - **Inventario más liviano:** la pestaña **Aforo** (cuadro, ocupación por horarios y hojas de evacuación, ~650 líneas) está en `src/components/inventario/Aforo.tsx` y se descarga solo al abrir esa pestaña (`next/dynamic`). `claveAmbiente` y `codigosAmbiente` pasaron a `CargaExcel.tsx` para compartirlos. Para no sumar archivos, `src/components/lista/emparejarCarga.ts` se unió a `src/lib/agruparDocumentos.ts`.
  - **`/inventario-equipos.json` en la caché del navegador** (10 min y luego se revalida en segundo plano), como los catálogos y el visor de tableros. Lo usan Inventario, Aforo, el ticket y Gestión.
  - **Inventario guardado en la app:** si no hay un cuadro de aforos propio, el tipo y el aforo de los ambientes salen del cuadro del archivo base (antes quedaban vacíos).
  - El inventario completo ya se reutilizaba con ETag: el navegador lo guarda y el servidor responde «sin cambios» (304) si no cambió. Por eso no hizo falta guardarlo aparte en el navegador.
  - Lo que no depende del código: misma **región** en Vercel y Neon (Panel → Velocidad), **Fluid Compute** activado en Vercel (Settings → Functions) y la pausa de Neon tras 5 min sin uso (plan gratuito).

## Regla del informe

Un ticket sin informe no se cierra: se queda en **Por Ejecutar** hasta que se carga el informe (al cargarlo pasa
solo a Finalizado, como antes). Cuenta como informe el archivo cargado o el documento marcado «No aplica».
- «Esperando Informe» ya no existe: los tickets en ese estado pasan a Por Ejecutar.
- Los Finalizados sin informe vuelven a Por Ejecutar (con una línea en el historial, autor «sistema»).
  Lo hace `automatizar()` (lista y panel, como mucho cada 30 min por instancia), así que también corrige
  cualquier caso que aparezca después (p. ej. si se quita el informe de un ticket cerrado, vuelve al instante).
- No se puede elegir «Finalizado» sin informe: ni en la ficha, ni en la lista, ni en el cambio en grupo; la API
  lo rechaza con un mensaje (`MSG_FINALIZAR_SIN_INFORME`).

## Menú lateral

En computador y tablet la navegación está en un menú lateral (botón ☰ arriba a la izquierda) que se oculta solo
al elegir una sección, al cambiar de página, con Esc o con un clic fuera. La barra superior muestra el logo, la
sección actual, el campus y «Salir». En el celular se mantiene la barra de pestañas de abajo.

## Estilo «Institucional UPC»

Diseño elegido (propuesta 1 de 5): fondo gris claro plano, tarjetas blancas con borde fino y sombra mínima, rojo UPC
solo para la marca, la sección activa y lo urgente, y azul marino (`bg-slate-ink`, hover `bg-slate-hover`) para los
botones principales. El menú lateral es blanco con la sección activa en rojo. La ficha del ticket muestra arriba la
línea de tiempo de etapas (cotizar → enviado → PS → Por Ejecutar → Finalizado) con sus fechas y lo que falta para
cerrar. La pantalla de ingreso y el formulario público de reporte mantienen el botón rojo (son la «puerta» UPC).


## Mejoras de seguimiento (noviembre 2026)

- **Semáforo de entrega en la lista:** franja a la izquierda de la Ref en tickets *Por Ejecutar* / *Ingresado a PS* que aún esperan informe: verde a tiempo, ámbar vence en ≤ 3 días, rojo vencida.
- **Feriados del Perú en el SLA:** los días hábiles descuentan sábados, domingos y feriados nacionales (fijos + Jueves y Viernes Santo). Para un feriado nuevo o un día no laborable decretado, agréguelo a `FERIADOS_EXTRA` en `src/lib/shared.ts`.
- **Resumen semanal por correo:** cada lunes 8:00 (Lima) Vercel Cron llama a `/api/correctivos/avisos?resumen=semanal` (ver `vercel.json`) y envía por Resend: creados y finalizados de la semana, entregas vencidas, tickets sin informe y OC fuera de SLA. Variables en Vercel:
  - `RESEND_API_KEY` — clave de https://resend.com
  - `RESUMEN_PARA` — destinatarios separados por coma
  - `RESUMEN_DE` — remitente (dominio verificado en Resend; opcional)
  - `CRON_SECRET` — texto largo al azar (Vercel lo envía al cron)
  - `APP_URL` — dirección pública de la app para los enlaces (opcional)
  En el Panel, el botón **Resumen semanal** (admin) muestra la vista previa y permite enviar una prueba.
- **Evaluación de proveedores:** en Panel → Proveedores, columnas A tiempo, Vencidos, Sin informe y Nota (A/B/C).
- **Mini gráficos de tendencia** en las tarjetas del Panel (últimos 6 meses).
- **Modo presentación:** botón **Presentar** del Panel (pantalla completa; Esc para salir).
- **Frecuencia de mantenimiento por sistema:** valores sugeridos para tableros, bombas, UPS, grupo electrógeno, ascensores, extintores, detección de incendio y pozos a tierra; editable en Inventario.
- **QR para reportar fallas:** en Inventario (admin) se imprimen etiquetas por equipo; al escanearlas, cualquier persona reporta la falla sin usuario y llega a Gestión → Reportes con el código del equipo.
- **Tabla Cómoda / Compacta** en la lista (se recuerda en cada equipo).
- **Íconos de línea** en lugar de emojis en el menú, notificaciones y alertas.

## Seguimiento, presupuesto y preventivos (noviembre 2026, 2.ª tanda)

- **Historial y comentarios:** el ticket muestra una línea de tiempo (estado, documentos, OC/monto, comentarios). Los administradores agregan comentarios internos (Ctrl+Enter para enviar).
- **Recordar al proveedor:** botón en el ticket que abre un correo (Outlook) con el ticket, la OC, el lugar y la fecha de entrega; si la entrega venció, dice hace cuántos días.
- **Presupuesto anual:** en el Panel, el administrador define el presupuesto del año (total y, si quiere, por tipo de trabajo). Se compara con lo gastado (por fecha de OC o de registro) y avisa en «Requiere atención» desde el 80 %.
- **Comparar cotizaciones:** en la lista, selecciona de 2 a 4 tickets y toca «Comparar cotizaciones» (monto, plazo, garantía, validez, forma de pago, partidas).
- **Calendario de preventivos:** Inventario → Mantenimiento muestra los próximos 12 meses con los equipos que tocan mantenimiento y los vencidos.
- **Del reporte QR al ticket:** en Gestión → Reportes, «Pedir cotización por correo» arma el correo con los datos del reporte; al escribir el N° Ref. del ticket creado, el ticket queda enlazado al equipo del QR.
- **Fallas repetidas:** equipos con 3 o más correctivos en 6 meses se avisan en Inventario → Reemplazo y en el Panel.
- **Vistas:** vistas rápidas (Por Ejecutar sin informe, Ingresado a PS este mes, Cotizado sin OC, Registrados este mes) y vistas guardadas con nombre, sin ventanas emergentes.
- **Celular:** en pantallas chicas la lista se ve como tarjetas, con el semáforo de entrega.
- **Documentos PDF por equipo:** en la ficha de cada equipo del inventario, sección «Documentos (ficha técnica, manual, informes)». Los administradores suben PDF (hasta 8 por equipo, 4 MB cada uno) y cualquiera los ve en el visor dentro de la página, igual que las cotizaciones y OC.

## Montos: cotización, OC e informe deben coincidir

- Cada documento (cotización, OC e informe) guarda su **monto total con IGV**. Se lee solo del PDF al
  subirlo (la cotización y la OC siempre; el informe si trae su valorización, p. ej. «TOTAL S/ 1 180.00»).
  Si no se pudo leer, se escribe a mano en la fila del documento (S/ o US$), dentro del ticket.
- Encima de los documentos se ve la comparación: verde si coinciden (diferencia de S/ 1.00 o menos, por
  redondeos) y rojo si no, con la diferencia. Si la diferencia es justo el 18 %, avisa que parece ser el IGV.
- **Campana en la barra superior:** cuenta los tickets con montos que no coinciden y, al hacer clic, los
  lista para ir directo a cada uno. Se revisa al cambiar de página y cada 2 minutos. Solo la ven quienes
  tienen acceso a Correctivos. El mismo aviso («🔔 montos ≠») sale en la columna de alertas de la lista,
  en las notificaciones del Panel y en la revisión automática del ticket.
- Los tickets anteriores a este cambio no tienen montos por documento: se completan al volver a subir o
  leer la cotización y la OC («Leer cotización», «Leer OC»), o escribiéndolos a mano.

## Revisión de diseño (noviembre 2026)

- **Colores unificados** con la paleta institucional: rojo UPC (`danger`), verde (`teal`), ámbar de aviso
  (`aviso`, con su fondo `aviso-soft`) y grises (`page`, `concrete-dim`, `line`, `ink-soft`). Ya no se usan
  colores sueltos (#hex) ni la paleta genérica de Tailwind (slate, emerald, red, amber…).
- **Sin ventanas emergentes de confirmación:** quitar documentos, eliminar definitivamente un ticket,
  eliminar un usuario, borrar una foto, unir proveedores, vaciar o reemplazar la solicitud de materiales
  piden un **segundo clic** en el mismo botón (que cambia su texto por 5 segundos). La contraseña nueva de un
  usuario se escribe en la misma fila, no en una ventana.
- **Accesibilidad:** los campos con una etiqueta visible al lado la tienen también para lectores de
  pantalla, y todos los botones declaran su tipo.

## Presentación (noviembre 2026)

- **Barra de avance en cada ticket:** Cotización → Orden de compra → Ejecución → Informe → Certificado, con
  la fecha y el monto de cada paso, el paso actual resaltado y en rojo el documento cuyo monto no coincide.
  Se actualiza sola al cargar o quitar documentos.
- **Campana con todas las alertas:** agrupa por tipo (montos, atrasos, entregas, cotizaciones por vencer,
  SLA de OC, finalizados sin informe…), con su color y un enlace a cada ticket. Usa las mismas alertas
  elegidas en el Panel; «Montos que no coinciden» siempre aparece. Las alertas nuevas entran activas solas.
- **Lista en el celular:** cada tarjeta muestra lugar, monto, avance de documentos (con «S/ ≠» si los montos
  no coinciden) y fecha de OC; en la papelera, los botones Restaurar y Eliminar.
- **Mensajes uniformes** de «cargando» y «no hay datos», y la pantalla de carga igual a la barra real.
- **Ficha imprimible** (botón Imprimir del ticket): logo, campus, datos del trabajo, proveedor y OC, fechas,
  documentos con sus montos (y si coinciden), observaciones y firmas de mantenimiento, supervisión y
  proveedor, en A4.

## Inventario: búsqueda por ambiente

- Si lo escrito en el buscador del Inventario es un ambiente («aula 616», «a616», «616 a», «auditorio»,
  «sshh hombres», «aula 404 pabellón b»), aparece la **ficha del ambiente**: sus equipos con estado, marca y
  año (clic para abrir la ficha del equipo), cuántos están inoperativos o con observación, los correctivos
  del año que lo mencionan, el próximo mantenimiento (o cuántos equipos lo tienen vencido) y botones para
  **reportar una falla** en ese lugar o **imprimir su QR**.
- Si coinciden varios ambientes (p. ej. «aula 404» existe en los dos pabellones, o «laboratorio»), se
  muestran para elegir uno. «piso 4» o «sótano 1» dentro de lo escrito limita al piso.

## Inventario: cerraduras de los ambientes (San Isidro)

- **Ambientes con cerradura electrónica:** 49, según la lista entregada por Operaciones el 04/12/2026: laboratorios de cómputo, MAC, de negocios digitales y de diseño de software, aulas híbridas y aulas Capstone. Están en `AMBIENTES_CERRADURA_ELECTRONICA` (`src/components/inventario/CargaExcel.tsx`).
- **Todos los demás ambientes:** chapa tipo bola BL60.
- **Pestaña Aforo:**
  - Columna «Cerradura» («🔒 Electrónica» o «BL60»).
  - Línea con el conteo por tipo de cerradura y un botón «Ver los de cerradura electrónica».
  - El buscador también encuentra los ambientes escribiendo «electrónica» o «BL60».
- **Ficha del ambiente:** muestra su cerradura debajo del nombre.
- **Alcance:** solo en el campus principal.
- **Para cambiar la lista:** editar ese conjunto.

## Inventario: buscador con sugerencias, QR, voz y alimentación eléctrica

- **Sugerencias al escribir:** desde la 2.ª letra, un menú propone equipos (con su estado en color), ambientes,
  marcas y tipos, con lo escrito resaltado. Flechas ↑ ↓ y Enter: un equipo abre su ficha, un ambiente su
  ficha de ambiente, una marca busca por ella y un tipo filtra.
- **Sin resultados:** propone la corrección más probable («extrator» → extractor, «fancoyl» → fancoil) y
  entiende palabras de uso diario («baño» → SS.HH., «aire» → split, «soler» → Soler & Palau); ofrece
  quitar los otros filtros o buscar solo la primera palabra.
- **Celular:** botón **QR** para escanear la etiqueta de un equipo (abre su ficha) o de un ambiente (abre la
  ficha del ambiente), y **micrófono** para dictar la búsqueda. Aparecen solo si el navegador los permite
  (QR: Chrome/Edge en Android; voz: Chrome y Edge).
- **Alimentación eléctrica en la ficha del ambiente:** «Ver de qué tablero se alimenta» busca en los planos de
  tableros los circuitos que nombran ese ambiente (por número, como «AULA A-616», o por nombre, como «DATA
  CENTER» o «SS.HH. VARONES»), en el mismo pabellón; cada tablero enlaza a **Gestión → Tableros eléctricos**,
  que abre el árbol en ese tablero y resalta el circuito (`/gestion/tableros#t=TA-A-1&k=C-2`).

## Inventario: cargar una carpeta completa

- Botón **«Cargar inventario»** (arriba a la derecha, administradores): se elige una **carpeta** y la app entra
  **carpeta por carpeta** (subcarpetas y archivos .zip incluidos) y lee **línea por línea todos los archivos**:
  - Excel y similares, **todas las hojas** (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv, .dbf…) y HTML;
  - Word (.docx: tablas, párrafos, encabezados y pies), PowerPoint (.pptx), OpenDocument (.odt, .odp), RTF;
  - PDF con texto (los de más de 4 MB se parten por páginas en el navegador y se leen por partes);
  - texto (.txt, .json, .xml, .log…), correos (.eml) y formatos antiguos (.doc, .ppt, .msg…: lectura
    aproximada de los textos que guardan);
  - cualquier otro archivo: si es texto, línea por línea; si es binario, los textos que guarde.
- En cada archivo se buscan **tablas de equipos** (columna de código o de equipo, y ubicación, serie, modelo o
  marca) y **fichas escritas como texto** («Equipo: … Marca: … Serie: … Ubicación: …», también en tablas de
  dos columnas «Marca | YORK»).
- **Nada queda suelto:** el resumen muestra, carpeta por carpeta, cada archivo con lo que se encontró, las
  líneas leídas, o el motivo si no tiene texto (imágenes, planos de AutoCAD, videos, comprimidos .rar/.7z,
  temporales de Office) o si dio error (p. ej. un PDF escaneado).
- Los Excel modernos (.xlsx, .xlsm) también se leen directamente de su XML, por si la librería de Excel no ve
  el texto (archivos que guardan el texto dentro de cada celda); por cada hoja se usa la lectura con más datos.
- **«Elegir archivos de Excel…»** permite marcar uno o varios Excel a la vez (Ctrl o Shift) en cualquier formato de
  hoja de cálculo (.xlsx, .xlsm, .xlsb, .xls, .ods, .csv…); se leen todas sus hojas con las mismas reglas.
- Los .xlsx/.xlsm se leen con un lector propio, **fila por fila mientras se descomprimen** y dejando responder al
  navegador cada 40 ms: una hoja con formato hasta la fila 1 048 576 (140 MB sin comprimir) se lee en menos de
  1 s sin congelar la página. Se leen hasta 300 columnas y 50 000 filas con datos por hoja; las filas solo con
  formato se saltan; las fechas con formato de fecha se leen como AAAA-MM-DD. Los .xls, .ods, .csv… siguen con
  la librería de Excel (con los mismos límites). El encabezado se busca en las primeras 60 filas.
- Un libro con una **hoja de inventario completa** (8 columnas o más de la app) y hojas de apoyo (validación, resumen,
  cambios aplicados…) carga solo la hoja de inventario; las demás se listan como «hojas de apoyo no cargadas».
- En las hojas de cálculo **cada fila con datos se carga como equipo**:
  - las columnas que la app no tiene (horas de lámpara, potencia, cantidad…) se guardan en Observaciones como
    «[OTROS DATOS] Columna: valor»;
  - una hoja sin encabezados reconocidos se carga igual (solo con «Elegir archivos de Excel»; en una carpeta se
    lista y no se carga, para no meter actas o cronogramas como equipos): el nombre sale de la columna con más textos y cada fila
    queda marcada «[REVISAR]» (se puede desmarcar el archivo antes de guardar);
  - solo se saltan las filas vacías, los títulos o notas de una sola celda, los encabezados repetidos y los totales,
    y las filas idénticas en todo o con el mismo código o serie (el resumen dice cuántas de cada una);
  - equipos iguales sin código ni serie en el mismo ambiente (3 fan coils en un aula, con distinta potencia) son
    equipos distintos; frente al inventario se cuentan: si ya hay 2 y el archivo trae 3, entra 1.
- Los nombres de columna se reconocen aunque varíen («N° de inventario», «Descripción del bien», «Ubicación
  física», «EQUIPO (DESCRIPCIÓN)», «UBICACIÓN ACTUAL», «Fabricante»…). Si una hoja con datos no tiene una
  columna reconocible, el resumen muestra sus encabezados para corregirlos. También se lee un «detalle por equipo» sin columna de
  código ni de equipo (ubicación + serie, marca o modelo): el equipo se toma del tipo, se deduce de las columnas
  (horas de lámpara → PROYECTOR, tóner → IMPRESORA, BTU → AIRE ACONDICIONADO…) o queda «EQUIPO marca modelo». Una lista de personas («Nombre»,
  «Área») no se toma como inventario.
- Con «Agregar» entran **solo los equipos nuevos**: nunca uno que ya esté en el inventario (mismo código; o, sin código,
  misma serie+marca+modelo o mismo equipo y ubicación) ni uno repetido entre archivos. Los existentes no se
  modifican. Cada archivo con equipos tiene una casilla para dejarlo fuera antes de guardar.

## Campana y resumen semanal

- La campana suma las **cuentas del presupuesto** del año al 80 % o más (en rojo si se pasaron), para quien
  tiene acceso a Presupuesto.
- El **correo de los lunes** incluye ahora los tickets con **montos que no coinciden** y las **cotizaciones por
  vencer**, con las mismas reglas que la campana.

## Planos (Gestión → Planos)

- Biblioteca de planos del campus por disciplina (Arquitectura, Seguridad / ITSE, Eléctricas, Sanitarias, HVAC, Estructuras…), con código, revisión, fecha, estado (Vigente / En revisión / Reemplazado), sede o nivel, autor, etiquetas y notas.
- **Subir planos:** se eligen o arrastran varios archivos a la vez (DWG, DXF, PDF, PNG o JPG; hasta 80 MB cada uno). Se crea un plano por archivo y el código, título, disciplina, sede y fecha se completan desde el nombre. El DWG y el PDF con el mismo nombre quedan en el mismo plano.
- **Ver:** el PDF se abre en el visor de la app. El navegador no puede dibujar un DWG: se muestra la miniatura que AutoCAD guarda dentro del archivo y el DWG se descarga para abrirlo en AutoCAD. Para verlo completo, exporte el PDF (Trazar / Publicar) con el mismo nombre del DWG.
- Los archivos se suben en partes de 3 MB (límite de Vercel por envío) y se guardan en Vercel Blob si está conectado; si no, en la base de datos. Para muchos planos se recomienda conectar Vercel Blob (Storage → Blob) para no llenar la base.
- La página se puede asignar por usuario como «Gestión · Planos».
- **Tableros eléctricos (Gestión → Tableros eléctricos, página propia):** árbol de alimentación de los 208 tableros de la sede San Isidro (planos IE-0116, IE-17 e ITSE, abril 2026) con sus 2 081 circuitos (llave termomagnética, diferencial, carga y cable), 25 indicadores que funcionan como filtros (grupo electrógeno, ascensores, presurización, extractores, luces de emergencia, diferenciales, demanda, reservas, inspección de diciembre 2025, inventario) y descarga de cada filtro en PDF. Al tocar el indicador del grupo electrógeno se completan los datos del grupo (potencia, tanque, consumo, autonomía, estado, mantenimiento) y se descarga el «informe FEN»: grupo, cobertura, equipos críticos con y sin respaldo, y brechas y riesgos. Es la página `public/tableros-circuitos.html` (todo incluido, sin conexiones externas), protegida por el inicio de sesión; se asigna por usuario como «Gestión · Tableros eléctricos» (quien tiene «Planos» también puede abrir el archivo). Para actualizarla se reemplaza ese archivo.

## Anexo: script para probar la lectura de una OC

Guárdalo como `scripts/probar-oc.ts`:

```ts
// Prueba la lectura de una o varias órdenes de compra en PDF SIN guardar nada.
//   npx tsx scripts/probar-oc.ts ruta/a/0000168413_PER05.PDF [otra.pdf ...]
// Muestra qué datos se leen y los avisos, para saber por qué una OC no se lee bien.
import fs from "node:fs";
import path from "node:path";
import { leerPdfDeOC } from "../src/lib/server/leerOC";

const archivos = process.argv.slice(2);
if (archivos.length === 0) {
  console.log("Uso: npx tsx scripts/probar-oc.ts archivo.pdf [más.pdf ...]");
  process.exit(1);
}
for (const ruta of archivos) {
  console.log(`\n=== ${path.basename(ruta)}`);
  const r = leerPdfDeOC(fs.readFileSync(ruta), path.basename(ruta));
  if (!r.ok) {
    console.log("NO SE PUDO LEER:", r.error);
    continue;
  }
  const d = r.datos;
  console.log("N° OC:", d.n_oc, "| fecha:", d.f_oc, "| entrega:", d.f_entrega);
  console.log("Proveedor:", d.proveedor, "| RUC:", d.ruc_proveedor, "| contrato:", d.contrato);
  console.log("Moneda:", d.moneda, "| subtotal:", d.subtotal, "| IGV:", d.igv, "| total:", d.total);
  console.log("Líneas:", d.lineas.length, "| fecha ambigua:", d.fecha_ambigua);
  console.log("Descripción:", d.descripcion);
  console.log("Avisos:", d.avisos.length ? d.avisos : "ninguno");
}
```

## Seguridad, campo y mantenimiento (diciembre 2026)

- **Gestión → Seguridad e ITSE** (nueva página):
  - Observaciones de la ITSE con prioridad, responsable, plazo, estado y evidencia (enlace). Se descargan en Excel.
  - **«Detectar en los planos»** crea observaciones para los circuitos de tomacorrientes sin interruptor diferencial
    (según los cuadros de cargas).
  - Servicios que revisa la ITSE (los marcados en Preventivos) con su vencimiento.
  - **Plano de seguridad en DXF.** El DXF se lee en el navegador y solo se guardan los conteos. La página cuenta
    señales, extintores, luces de emergencia, detectores, gabinetes y otros elementos, nivel por nivel; cada
    elemento se asigna al título de planta más cercano. Puedes clasificar a mano los bloques que no se reconocen.
    La página compara extintores y luces de emergencia con el inventario.
  - Un DWG se convierte antes a DXF, por ejemplo con el convertidor web de LibreDWG.
- **Campana:** muestra los preventivos vencidos o que vencen en 15 días y las observaciones ITSE con el plazo vencido.
- **Preventivos:**
  - Cada servicio tiene una fecha de «próxima visita programada», que se ve en el calendario.
  - Cada servicio tiene una **orden de trabajo** que se puede imprimir o guardar como PDF.
  - Hay un cuadro de **cumplimiento por proveedor**: una visita está a tiempo si se hizo hasta 15 días después de la fecha que tocaba.
- **Tableros → «¿Qué se apaga si corto este tablero?»:**
  - Muestra los tableros aguas abajo (deducidos de los circuitos que nombran a otro tablero), los circuitos por tipo, los ambientes y los equipos del inventario.
  - Puedes imprimir un aviso de corte.
  - Puedes imprimir **etiquetas QR de tableros**, que abren su cuadro de cargas.
- **Inventario → Recorrido en campo** (pensado para el celular):
  - Se elige pabellón, piso y ambiente, y se ve el avance de verificación del año.
  - Puedes marcar cada equipo como verificado, corregir marca, modelo, serie y capacidad leyendo la placa, y tomar una foto de la placa.
  - Puedes imprimir **QR de ambientes**, que abren el recorrido de ese ambiente (`/inventario?recorrido=1&ambiente=…`).
- **Informe mensual:** incluye estos indicadores, también en el PDF:
  - tiempo promedio de atención (comparado con el mes anterior);
  - costo por sistema y por pabellón en el año;
  - los equipos con más correctivos en 12 meses, con una recomendación de reemplazo.
- **Aforo:**
  - Puedes cargar los horarios de clase (Excel) y ver la ocupación estimada por piso y hora frente al aforo, con las aulas que tienen más matriculados que su aforo. El archivo de horarios no se guarda.
  - Puedes imprimir **hojas de evacuación por piso**, con el aforo, los extintores y luces del inventario y la señalización del plano de seguridad.

## Ahorro de la cuota gratuita de Vercel (diciembre 2026)

La «Transferencia de origen rápida» (lo que pasa por las funciones: respuestas **y** archivos subidos) tiene 10 GB al mes en el plan gratuito.

- **ETag en las consultas** (`conEtag` en `src/lib/server/utils.ts`): inventario, Gestión, panel, tickets, avisos, usuarios, proveedores y materiales. Si nada cambió, la función responde «304 sin cambios» sin reenviar los datos.
- **Campana:** se actualiza al abrir la app, cada 10 minutos con la pestaña visible y al volver a la pestaña, no en cada cambio de página.
- **Precarga de páginas:** ya no se precargan al pasar el mouse, solo al tocar o enfocar.
- **Uso sin conexión:** se guardan 5 tickets por día en cada equipo (antes 15).
- **Inventario completo:** al «Reemplazar» se envía comprimido en gzip (encabezado `X-Cuerpo: gzip`), unas 25 veces menos datos.
- **Archivos:**
  - Los planos, fotos y fichas técnicas quedan 7 días en la caché del navegador.
  - Los PDF de OC y cotizaciones siguen sin guardarse en disco (equipos compartidos), pero se mantienen en memoria mientras la pestaña esté abierta.
- **Planos:**
  - Cada plano tiene un campo «Enlace en SharePoint u OneDrive», que es lo recomendado.
  - La subida dentro de la app baja a un máximo de 20 MB por archivo.
- **Lectura de documentos:** un mismo archivo se envía al lector una sola vez por sesión.

### Uso mínimo de Neon (diciembre 2026)
- **Sin «despertar» la base:** ya no se despierta al volver a la pestaña. Neon se suspende tras 5 minutos sin consultas, y despertarla sin uso la mantenía encendida.
- **Campana cada 30 minutos**, solo con la pestaña visible.
- **Inventario completo en la memoria del servidor por versión:** se lee de Neon solo cuando cambia, y el ETag por versión no lee los datos.
- **Panel en memoria 3 minutos por campus;** se borra al guardar tickets, OC, cotizaciones o el presupuesto.
- **Gestión:** lo leído se reutiliza 2 minutos al ir y volver entre páginas, y se vuelve a consultar al guardar.
- **Sesión en memoria 3 minutos** (antes 1): menos consultas del usuario en cada petición.
- **Almacenamiento:**
  - Se guardan 3 versiones del inventario (antes 5).
  - Las fotos y partes de planos que quedaban dentro de la base se trasladan a Blob, igual que los adjuntos.
  - Si no queda nada por trasladar, se revisa cada 6 horas (antes cada 5 minutos).
- **Campana liviana:** `?avisos=1` en Preventivos y Seguridad devuelve solo lo necesario para la campana, sin historial ni plano.
- **Datos de control del inventario** (`?extra=1`, 6 consultas): se reutilizan 2 minutos por campus y se borran al guardar cambios del inventario.
- **Sin precarga automática de enlaces:** todos los `<Link>` llevan `prefetch={false}`. Antes, por ejemplo, el Panel precargaba la página de cada ticket de su lista apenas aparecía en pantalla.
- **Uso sin conexión:** ya no se guardan tickets por adelantado. Quedan guardados los que se abren, y los PDF abiertos los guarda el service worker.

## Documentos en OneDrive (diciembre 2026)

Los documentos de los tickets pueden vivir en el OneDrive de la administradora en lugar de la app, sin
registrar ninguna aplicación en Azure:

1. En **Guardar en carpeta** (Chrome o Edge en computador) se elige como carpeta una carpeta de **OneDrive
   sincronizada** en el equipo (por ejemplo `OneDrive - UPC/Tickets Operaciones`).
2. En el menú aparece **OneDrive**: se abre esa misma carpeta en OneDrive web y se pega la dirección de la
   barra del navegador (vale la de `…/_layouts/15/onedrive.aspx?id=…` o la directa
   `https://…-my.sharepoint.com/personal/…/Documents/…`). Se recuerda en ese navegador.
3. **Mover documentos a OneDrive** (un ticket, o todos los de la lista filtrada; pide un segundo clic):
   - guarda los archivos en `<carpeta>/<ticket>/<documento>/` (la sincronización de OneDrive los sube);
   - solo si el archivo quedó completo (mismo tamaño), el documento del ticket pasa a ser el **enlace** de
     OneDrive y el archivo se **borra de la app** (deja de ocupar Vercel Blob / Neon y abrirlo no gasta
     la cuota de Vercel).
   - El servidor (`PUT /documentos` con `_traslado: true`) solo acepta cambiar archivos propios por enlaces
     https, sin tocar número, estado ni monto; no dispara cambios de estado y anota en el historial
     «Documentos trasladados a OneDrive».
- Quien abre los enlaces necesita permiso en esa carpeta de OneDrive: compártela con el equipo.
- «Leer OC / cotización» solo funciona con archivos de la app; los datos ya leídos se conservan.
- **La carpeta queda elegida por defecto**: se guarda en el navegador (IndexedDB, marcado como persistente)
  y no se vuelve a elegir. Chrome/Edge solo confirman el permiso de escritura: la app lo pide sola con el
  primer clic de cada visita; al elegir **«Permitir en cada visita»** ya no vuelve a preguntar y el guardado
  automático y el traslado a OneDrive funcionan sin abrir el selector. La dirección de OneDrive también queda
  guardada en ese navegador.

## Preventivos por equipo (diciembre 2026)

Pestaña **Preventivos** del menú (`/gestion/plan`): plan de mantenimiento preventivo de los equipos del inventario.

- **Planes** (`gestion_registros` tipo `plan_prev`): sistema y tipos del inventario (+ códigos agregados, − quitados),
  frecuencia, mes de la primera visita del año, responsable y checklist de tareas.
- **Visitas** (tipo `plan_ejec`): fecha, equipos, tareas hechas, resultado (Conforme / Con observación / Requiere
  correctivo), técnico, nota y enlace al informe. Borrar un plan borra sus visitas.
- Vistas: **Este mes** (pendientes y atrasados, registrar visita de varios equipos a la vez, orden de trabajo
  imprimible con checklist por equipo), **Calendario del año** (hechas/programadas por mes), **Planes**,
  **Equipos sin plan** (crear planes sugeridos con frecuencia y checklist de referencia) y **Visitas registradas**.
- Una visita programada se cumple si hay una ejecución entre su mes y el anterior a la siguiente visita.
- **OC y documentos** (pestaña de Preventivos): el mismo lector de Correctivos (`CargaOC` con `tipoTrab="Preventivo"`):
  OC, cotizaciones e informes crean o actualizan tickets con tipo de trabajo «Preventivo» (`tipo_trab` en el
  formulario de `desde-oc` y `desde-cotizacion`), y la pestaña lista esos tickets con su estado y documentos.

## Base normativa de las observaciones

- Cada indicador del visor de tableros muestra la norma en la que se basa («Base: …») y, al pulsarlo, la lista filtrada la repite.
- Al final de los indicadores, «Normas técnicas de referencia» lista todas las normas con las que se diagnostican las observaciones de tableros, con su dispositivo de aprobación, para qué se usa y su vigencia (revisada al 03/12/2026):
  - Obligatorias: CNE-Utilización (R.M. 037-2006-MEM/DM), RESESATE (R.M. 111-2013-MEM/DM; el proyecto RESESATE-2022 no está aprobado), EM.010 (R.M. 083-2019-VIVIENDA), A.130 (D.S. 011-2006-VIVIENDA y modificatorias; proyecto de modificación en consulta), Reglamento ITSE (D.S. 002-2018-PCM) y Ley 29783 / D.S. 005-2012-TR.
  - Normas técnicas peruanas de referencia: NTP-IEC 60364-4-41 y 60364-4-42 (revisadas 2024) y NTP 399.010-1:2016 (señalización).
  - Referencias internacionales (no obligatorias en Perú): IEC 61439-1/-2 (tableros) y NFPA 70B (mantenimiento y termografía).
  - Se suman NTP-IEC 60898-1 (ITM; reglamento técnico en proyecto, R.M. 00315-2026-PRODUCE), NTP-IEC 60947-2, IEC 61008-1 (diferenciales), NTP-IEC 60479-1 (revisada 2026) y NTP-IEC 61439-3; el CNE-U cita la Regla 030-036 (tierra verde o verde/amarillo).
- Las tablas con desplazamiento propio (clase `.scroll`) ahora recortan su contenido y desplazan dentro de su recuadro: antes, en «Inventario vs. planos» y otras secciones, las filas se salían y se encimaban sobre la tabla o la sección siguiente.
- Informe FEN, sección 4 «Lugares respaldados»: una fila por pabellón y piso con todos los lugares que el grupo respalda, leídos de la carga de cada uno de los 721 circuitos respaldados (`lugaresGE`: aulas resumidas por número, SS.HH., pasillos, oficinas, cuartos eléctricos, etc.) y del propio tablero cuando no tiene cuadro (ascensores, bombas, escaleras presurizadas). Los circuitos que solo alimentan otro tablero no se cuentan para no atribuir lugares al piso equivocado.
- Calidad de imágenes:
  - Fotos de materiales y del formulario Reportar: `prepararFoto` (src/lib/client.ts) las deja en hasta 2560 px (antes 1600), con la orientación del celular, reducción por pasos con suavizado de alta calidad y JPG al 92 % (antes 80–82 %). Si pasan de 3,8 MB baja la calidad hasta 82 % y luego el tamaño; las que ya cumplen se suben sin recomprimir.
  - Fotos en el PDF de la solicitud de materiales: 1000 px al 90 % (antes 500 px al 80 %).
  - Visor de planos en imagen: el zoom redibuja la imagen a su resolución real (antes estiraba la vista encajada y se veía borrosa); acerca hasta 300 % de la resolución real y tiene botón «1:1».
- Inventario → Aforo actualizado con «Ambientes_SI.xlsx» (03/12/2026): las 127 aulas y laboratorios del archivo tienen su tipo de ambiente (etiqueta junto al nombre) y su aforo. Cambios: Aula VIP 40 → 42, A-204 25 → 24, A-713 36 → 35, A-715 34 → 35, Set de fotografía B-FOT 20 → 8, B-402 3 → 4, B-604 21 → 20; aforo del campus 5 025 → 5 014 (Pab. A 3 238, Pab. B 1 776). El pie de la sección indica el archivo y los cambios.
- Inventario → los ambientes de «Ambientes_SI.xlsx» (07/12/2026) también están en la **búsqueda por ambiente** del inventario:
  - Se revisó el archivo contra el cuadro de aforos: las 127 aulas están ubicadas y sus aforos y tipos ya coinciden (sin cambios).
  - **Se agregan las 54 aulas que no tenían equipos** (A307, A412, A601, A607–A615, A617, A618, A701, A703, A704, A707, A710–A716, B301, B302, B306, B307, B401, B405, B407, B501–B503, B507–B511, B601, B602, B605, B607–B609, B701–B704, B706, B707, B709, B710). Buscarlas («a601», «aula 601», «teórica piso 6») abre su ficha con pabellón, piso, tipo, aforo, cerradura, correctivos, reporte de falla y QR; la ficha avisa que aún no tiene equipos registrados.
  - **La ficha de todo ambiente de la lista muestra su tipo y su aforo** (etiqueta junto a la cerradura), tomados del cuadro de aforos guardado en la app o, si no hay, del archivo base (`indiceCuadro` e `infoDe` en `src/app/inventario/page.tsx`).
- Inventario → **se usa toda la lista de ambientes** (pabellón, piso, aula, tipo de ambiente y aforo):
  - **Aforo → «Ambientes por tipo»:** los 20 tipos (66 teóricas, 27 aulas híbridas, laboratorios de cómputo, MAC…), cuántos hay por pabellón y su aforo. Tocar un tipo filtra el cuadro a esos ambientes (chip para quitarlo).
  - **Aforo → búsqueda por tipo** («laboratorio de cómputo», «aula híbrida») y columna **Equipos** (cuántos equipos del inventario tiene cada aula; 0 en gris = sin equipos registrados).
  - **Búsqueda del inventario por tipo:** escribir un tipo de ambiente lista todas las aulas de ese tipo, con o sin equipos.
  - **Descargar Excel:** el inventario trae las columnas «Tipo de ambiente» y «Aforo del ambiente» de cada equipo (no afectan a una nueva carga del Excel) y una hoja **«Ambientes»** con las 127 aulas: pabellón, piso, aula, tipo, aforo, cerradura, equipos, inoperativos, con observación y la lista de equipos.
  - Códigos: «Aula VIP C-101», «Auditorio» y «Set de fotografía B-FOT» se reconocen por nombre; «Laborat. 402/403» (sin letra) toman la del pabellón (B402, B403).
  - «Cargar cuadro o lista de ambientes…» también acepta este formato (Pabellón | Piso | Aula | Tipo de ambiente | Aforo): actualiza el cuadro actual (`actualizarAforoConAmbientes`), muestra los cambios y los ambientes no ubicados, y se guarda con «Guardar cuadro de aforos».
- Pabellón B: un solo ascensor (T-ASC-1, desde TG-E), sin respaldo del grupo (dato del campus). Los tableros TF-ELEV-1 a 4 del Sótano 3 van en una fila aparte del informe FEN.
- Pabellón A: 3 ascensores (dato del campus, coincide con el inventario): ascensor 1 y 2 de pregrado (TAF-ASC1 y TAF-ASC2, TE-1 C-9) y ascensor 3 de postgrado (TA-ASC1). TF-ASC 3 es el mismo ascensor 3 en el plano de TE-2 y T-SS-I es probable duplicado de TD-01: ninguno de los dos se cuenta en el informe FEN (75 tableros, 721 circuitos). La presurización del Pab. B (variador y control) cuenta como una sola escalera.
- Informe FEN: cada parámetro con descripción breve (título «Grupo electrógeno · Respaldo FEN», indicadores de potencia, carga, autonomía y demanda cubierta, tabla «Parámetro / Valor», sistemas críticos con nombres cortos y notas en dos líneas).
- Informe PDF del grupo electrógeno (FEN) más puntual: solo datos del grupo, cobertura, sistemas críticos y la lista de los 77 tableros respaldados (una fila por tablero, con su llave general y circuitos en uso). Se retiraron la columna «Observación», la sección de brechas con acciones preventivas, el campo «Observaciones del estado» y el anexo de circuitos (de 45 a 6 páginas); no se imprime nada sin datos: ni la línea de datos faltantes, ni la fila GAB-1/GAB-2 (sin cuadro de cargas), ni guiones; la tabla de tableros solo lista los 58 que tienen cuadro de circuitos y «Sin respaldo» vacío dice «Ninguno».
- Sección «Evaluación de las recomendaciones de la inspección» (visor de tableros): clasifica las 1268 observaciones de los 190 tableros inspeccionados en 29 tipos y a cada tipo le asigna la norma vigente, un veredicto (correcta según norma, correcta con ajuste, buena práctica, revisar antes de ejecutar), un comentario técnico y una prioridad. Las tarjetas filtran por veredicto, cada fila despliega los tableros con el texto original y «Descargar evaluación (Excel)» baja un CSV con una fila por observación.
- Sección «Cambio de llaves observadas: capacidad y efecto en la llave general» (visor de tableros, debajo de la evaluación). Cruza cada recomendación de cambio de llave con el diagrama unifilar del tablero (general, ITM y cable de cada circuito). Conclusión: ninguna llave general tiene que subir, porque solo suben diferenciales (ID ≥ ITM). La sección trae:
  - los diferenciales que hay que subir;
  - dos recomendaciones a corregir antes de comprar: TDE-501 C-8 (ITM 2X32A + ID 2X40A) y T-ABLANDADOR (ITM 2X16A; es el único cambio que toca la general 2X20A);
  - los cambios que no modifican la capacidad;
  - 12 circuitos que según los planos tienen el mismo problema y hay que verificar en campo;
  - las llaves generales y de origen con problemas previos (TD-301, TA-OF-3, TF-BACI, TB-TDE-P1);
  - la lista de compra.
  El veredicto del tipo «Diferencial de menor capacidad» pasó a «Correcta, con ajuste» por TA-OF-5-I C-5 (corresponde 4X63A, no 4X25A).
  - La misma tabla, con la columna «Se usa para», aparece en Seguridad e ITSE; la base de cada indicador cita también RESESATE art. 29, NTP-IEC 60364-4-41/-42 y NTP 399.010-1 donde corresponde.
- En Seguridad e ITSE cada observación tiene el campo «Base normativa» (con sugerencias), que sale en la lista y en el Excel. «Detectar en los planos» lo completa solo (CNE-U Regla 020-132; en baños, además Regla 150-700 (13)).
- Al cambiar una norma, actualizar `NORMAS_TECNICAS` y `VIGENCIA_NORMAS_REVISADA` en `src/lib/gestion.ts` y la tabla `NORMAS` del visor.

## Espacio para ver planos y diagramas

- Tableros: botón «Ver diagrama y planos ↓» arriba; el diagrama ocupa todo el alto de la ventana, con una sola barra de herramientas fija. «Ajustar» llena el ancho y el alto, el zoom llega a 300 % y Ctrl (⌘) + rueda acerca donde está el puntero. La ficha del tablero elegido flota sobre el diagrama; el cuadro resumen se muestra u oculta con su botón.
- Planos: la ficha abre a pantalla completa; «Ocultar datos» deja el plano a todo el ancho (se recuerda), «Pantalla completa» muestra solo el plano. Los PDF abren ajustados al ancho; las imágenes tienen zoom con la rueda o los botones, arrastre y doble clic para encajar.
- Diagrama unifilar: al pulsar un tablero, sus circuitos aparecen dibujados debajo de su caja (circuito, termomagnética, diferencial y carga; en rojo las tomas o SS.HH. sin diferencial, atenuadas las reservas). Lo que cuelga debajo baja para dejarles espacio; al pulsar otro tablero o «Cerrar» se recogen.
- Orden por piso: los tableros que alimenta cada tablero se muestran de abajo hacia arriba del edificio (sótano más profundo, …, sótano 1, piso 1, piso 2, … y azotea al final), en el diagrama y en el árbol. Debajo de cada caja del diagrama se ve su piso junto a la llave.
- «Diagrama por niveles»: el mismo estilo del diagrama unifilar, pero con una franja por piso (sótanos, piso 1, piso 2… azotea) y una columna por pabellón. Las líneas muestran de qué tablero viene cada uno (al elegir un tablero se resaltan las suyas) y debajo aparecen sus circuitos. «Azotea arriba» invierte el orden; zoom, arrastre, ficha y pantalla completa funcionan igual que en el unifilar.
- «Árbol con circuitos» ordenado por nivel (por defecto): un grupo por piso (sótanos, piso 1, piso 2… azotea) con sus tableros y circuitos. Los circuitos que alimentan a otro tablero muestran «→ tablero · piso» y al pulsarlo se salta a ese tablero. «Ordenar por: Alimentación» vuelve al árbol de quién alimenta a quién. El minimapa sigue el mismo orden.
- Circuitos en los diagramas: al pulsar otra vez el tablero elegido, o el propio cuadro de circuitos, el cuadro se oculta.
- Navegar el diagrama: buscador de tableros en la barra (abre la rama, lo elige y lo centra), ruta del tablero elegido arriba a la izquierda (cada paso se puede pulsar), «Una rama a la vez» (al abrir un tablero se pliegan los demás del mismo nivel; se puede desactivar), minimapa abajo a la izquierda (clic o arrastre para moverse), porcentaje de zoom y botón «100 %»; + y − acercan sin perder el centro. Teclado sobre el diagrama: flechas (Mayús = más rápido), + / −, 0 para ajustar y Esc para cerrar.
- Clics en un tablero del diagrama: 1.er clic muestra sus sub-tableros, 2.º clic sus circuitos y 3.er clic cierra todo (sub-tableros, circuitos y ficha). Si el tablero no tiene sub-tableros, el 1.er clic ya muestra los circuitos. En la ficha, «Ver / Ocultar circuitos» hace lo mismo con un botón. Al pulsar el cuadro de circuitos solo se ocultan los circuitos.
- Se quitó el grupo de indicadores «Seguridad y emergencias» del visor de tableros.
- También se quitaron los grupos «Estado físico de los tableros» y «Calidad de la información»; quedan los indicadores de «Energía y capacidad».

## Indicadores del visor de tableros

Seis tarjetas con el modelo de «Estado» de la lista de correctivos (borde superior de color, punto, casilla, número grande y detalle), en tres grupos:

- Riesgo para las personas: tomas y SS.HH. sin diferencial; tableros con riesgo de contacto (sin barra a tierra, mandil sin aterrar o puerta mal aterrada, sin contar dos veces el mismo tablero).
- Respaldo ante un corte: equipos de emergencia con grupo electrógeno (bombas contra incendio, presurización, ascensores y extractores de CO; filtra los que no tienen respaldo); carga del grupo electrógeno (en color de alerta desde 80 %; filtra los tableros con grupo).
- Gestión: observaciones levantadas (de Seguridad e ITSE) y preventivos de tableros al día (visitas hechas sobre las que ya tocaban, de los planes cuyo nombre, sistema o tipo dice «tablero»). Se leen de la app al abrir el visor; al pulsarlas se abre la página correspondiente.

Al pulsar una tarjeta de los dos primeros grupos se marca y muestra la lista de tableros afectados en el árbol; al pulsarla otra vez se quita el filtro.
- Se quitó el logo de UPC de la barra, del menú del celular, del inicio de sesión, de «Reportar una falla» y de la orden de trabajo impresa. `public/logo-upc.png` sigue solo como ícono de la pestaña del navegador y de la app instalada.

## Archivos de más de 4 MB

Vercel no acepta más de 4,5 MB por envío. Los documentos que pasan de 4 MB (p. ej. informes con fotos) se envían en partes de 3 MB:

- Lectura (`/api/documentos/leer?accion=iniciar|parte|terminar`): el servidor junta las partes, lee el documento (tipo, OC citada, monto…) y las borra; no se guarda nada.
- Adjuntos del ticket (`/api/correctivos/[id]/archivos?accion=iniciar|parte|terminar`): las partes quedan en `planos_partes` (cada una en Vercel Blob si está conectado) y el adjunto las enlaza con `archivos.partes_id`; al abrirlo se envían parte por parte.
- Tope por archivo: 40 MB (`MAX_SUBIDA_MB`). Las subidas a medias se limpian al día siguiente.
- En «Cargar documentos», un archivo de más de 4 MB se prueba primero como informe (las OC y cotizaciones de ese tamaño no se pueden leer). Los nombres que empiezan con «IT-» se reconocen como informe técnico.

## Correctivos y preventivos por separado

- **Correctivos** y **Preventivos** son pestañas del menú con el mismo formato de lista (encabezado, vistas, filtros, tarjetas de estado, tabla y «+ OC / Cotización / Informe»). Preventivos abre `/correctivos?ambito=pre` y tiene dos subpestañas: «Tickets de preventivos» y «Plan por equipo» (`/gestion/plan`). Cada una muestra solo sus tickets, con sus propios filtros, Excel y papelera, y el menú recuerda la última vista de cada una.
- «Cargar documentos» en la pestaña Preventivos crea los tickets con tipo «Preventivo» y empareja informes y OC solo con preventivos; en Correctivos, nunca crea un ticket «Preventivo» (si la descripción lo sugiere, queda «General») y empareja solo con correctivos.
- En la API, `ambito=pre` trae solo preventivos, `ambito=todos` todos y sin ámbito los correctivos; un filtro explícito de tipo de trabajo manda. El Panel, su Excel e Inventario usan todos.
- Desde Preventivos (plan por equipo), «Ver lista de preventivos» abre la pestaña Preventivos.

### Lectura de documentos (revisada con 214 PDF reales)

«Cargar documentos» funciona igual en Correctivos, en Preventivos y en la página del plan de preventivos. Con los PDF de prueba reconoce todas las OC (81), los informes (62) y los certificados (5), y 52 de 55 cotizaciones; los escaneados (sin texto), guías y fichas técnicas se suben desde el ticket.

- Los certificados se reconocen y se guardan en la línea «Certificado» de su ticket (no finalizan el ticket).
- Un PDF que cita una OC pero no trae su total ni su proveedor (p. ej. un certificado) ya no se toma por una OC.
- Una cotización con el nombre «Cot…/Proforma…/Presupuesto…», o con el título COTIZACIÓN, se acepta aunque solo se haya leído su total o su proveedor (lo que falta se completa en el ticket).
- Si una OC ya está en un ticket de la otra lista (correctivos / preventivos), se avisa antes de actualizarlo.

## Normas técnicas para la ITSE

La tabla «Normas técnicas de referencia» (Seguridad e ITSE) tiene 27 normas en dos grupos, con vigencia revisada al 04/12/2026:
- **Tableros eléctricos (11):** CNE-U, RESESATE, EM.010, NTP-IEC 60364-4-41/-42, NTP-IEC 60898-1, NTP-IEC 60947-2, IEC 61008-1, NTP-IEC 60479-1, IEC 61439 / NTP-IEC 61439-3, NFPA 70B.
- **Inspección ITSE (16):** Reglamento ITSE (D.S. 002-2018-PCM; nuevo reglamento en elaboración, R.M. 173-2026-VIVIENDA), Manual de Ejecución ITSE (R.J. 016-2018-CENEPRED/J), TUO de la Ley 28976 (D.S. 163-2020-PCM), G.010/G.020 (R.M. 278-2026-VIVIENDA), A.010 (R.M. 191-2021-VIVIENDA), A.040 (R.M. 068-2020-VIVIENDA), A.120 (R.M. 072-2019 y 075-2023-VIVIENDA), A.130, E.030 (R.M. 183-2026 y 217-2026-VIVIENDA), EM.030 (R.M. 232-2020-VIVIENDA), EM.070, IS.010 (R.M. 0107-2025-VIVIENDA), NTP 350.043-1 (extintores), NTP 399.010-1 (señalización), NFPA 10/13/20/25/72/101 y Ley 29783.
- «Base normativa» de las observaciones sugiere también los artículos que citan las actas ITSE (A.130 arts. 13, 39, 40, 163 y 165; A.010 art. 25; NTP 350.043-1, etc.).

## Seguridad e ITSE · Control de acceso

Sección «Control de acceso» en Seguridad e ITSE, debajo del certificado ITSE. Es un registro `acceso` (clave `checklist`) por campus, con el tipo `ChecklistAcceso` de `src/lib/gestion.ts`.

- **Datos iniciales:** San Isidro arranca con el checklist del 10/07/2026 (`CHECKLIST_ACCESO_SAN_ISIDRO`): 41 filas y 44 equipos.
  - Equipos: 27 lectoras HID iClass R40, 1 biométrico, 11 controladores de campo JCI, 1 controlador de red CK721-A y 4 tranqueras CAME, en 6 tableros.
  - Se siembra una sola vez (marca `acceso_semilla`).
- **Indicadores:** operativos, con falla u observados, controladores con alarmas activas («Sin alarmas: NO»), en reserva y última revisión. Esta sale en rojo después de 90 días (`AVISO_REVISION_ACCESO_DIAS`).
- **Lista:**
  - Por dispositivo: código, marca y modelo, ubicación, piso, pabellón, tablero y dirección, los 8 chequeos (✓, ✗, – o ?), estado, fecha y observaciones.
  - Filtros por indicador, por tablero y por texto. Descarga a Excel.
  - Los administradores editan un dispositivo con clic (estado, fecha, chequeos y observaciones).
- **Datos que no cuadran** (`inconsistenciasAcceso`):
  - códigos repetidos en lugares distintos;
  - observación que indica la falla de un componente que el chequeo da como «OK»;
  - controladores con chequeos de lector o cerradura;
  - equipos sin número de parte;
  - equipos retirados que siguen «en reserva».
- **«Cargar Excel de la revisión»** (administradores): lee la primera hoja con `leerChecklistAcceso`, que toma las columnas por su título. Reemplaza el checklist, con confirmación de un segundo clic.
- **Panel → Observaciones:** nuevo origen «Control de acceso», con los dispositivos observados, intermitentes, en mantenimiento o fuera de servicio, y una fila con los controladores que tienen alarmas.

## Revisión de botones (05/12/2026)

Se revisaron los 350 botones de las páginas y los 508 del visor de tableros:
- Cada llamada a la API (113) apunta a una ruta y un método que existen.
- Los módulos y tipos de registro de Gestión son válidos.
- No hay botones sin acción, ni botones sin `type` dentro de formularios, ni confirmaciones con ventanas del navegador.
- El visor de tableros se probó en el navegador con clic en cada botón, sin errores.

Se corrigieron tres botones que fallaban para usuarios que no son administradores:
- **Inventario · «Reportar falla», QR del ambiente y etiquetas QR de equipos:** pedían la firma a `/api/gestion/reportes`, así que quien solo veía el Inventario recibía «No autorizado». Ahora usan `POST /api/inventario?accion=qr`. La firma es la misma (`firmaReporte` en `src/lib/server/utils.ts`, compartida con Reportes).
- **Seguridad e ITSE · PDF del certificado:** se abrían por la API de Planos. Ahora se abren por `/api/gestion/seguridad?archivo=N`, como los contratos.
- **Inventario · cruzar con correctivos:** sin acceso a Correctivos ahora se explica qué acceso falta, en vez de mostrar un error genérico.

## Correctivos · Guardado automático sin falsos conflictos

- **El problema:** mientras se escribía en un ticket (sobre todo textos largos como el Impacto), la cola de segundo plano (cada 60 s) podía enviar el mismo ticket con su versión de «antes». Entonces el guardado del formulario se rechazaba con «Otra persona cambió … mientras editabas».
- **La solución:**
  - La cola ya no envía los tickets que están abiertos en pantalla (`marcarTicketAbierto` en `src/lib/client.ts`). Vale para esa pestaña y para otras del mismo navegador, con una marca que se renueva cada 30 s y vence a los 90 s.
  - Al reabrir un ticket con cambios guardados en el equipo, solo se reaplican los campos que la persona cambió, sobre lo que el servidor tiene ahora. Un rechazo por ese falso conflicto se destraba solo.

## Correctivos · Reporte de aprobación (Excel)

Botón «Reporte de aprobación» a la izquierda de «+ OC / Cotización / Informe», en Correctivos y Preventivos. Descarga un Excel con los filtros que tenga la lista (`GET /api/export?reporte=aprobacion&…`).

- **Hoja «Aprobación»:** Ticket, Solicitud (descripción), Impacto, Proveedor, Costo (S/), F. ingreso, F. aprobación, F. OC, SLA aprobación (días) y Aprobación.
  - **Impacto:** campo nuevo del ticket (columna `impacto`, texto libre de hasta 500 caracteres) que dice a qué afecta el trabajo mientras no se resuelva.
    - Se edita en la ficha del ticket, debajo de la descripción; queda en el historial.
    - Sale en el ticket imprimible y en el Excel general («Exportar Excel» del Panel).
  - **F. ingreso:** la fecha de registro del ticket.
  - **F. aprobación:** el día en que el ticket pasó a «Ingresado a PS» (o directo a un estado posterior), según su historial. Si está en «Ingresado a PS» sin historial, se usa desde cuándo tiene ese estado.
  - **SLA aprobación:** días calendario de F. ingreso a F. aprobación. Mientras siga pendiente («cotizar» o «enviado», sin OC), cuenta hasta hoy: los días que lleva pendiente.
  - **Aprobación:** solo «Pendiente» o «Aprobado».
  - Primero van los pendientes, de más a menos días, con autofiltro.
- **Hoja «Resumen»:** tickets, pendientes de aprobación, días promedio pendientes y el pendiente más antiguo.

## Panel · Reportes de falla

Pestaña «Reportes de falla» en el Panel general, justo después de Resumen. Muestra los reportes que llegan por el QR de los ambientes y equipos, o por el formulario público.
- **Quién los ve:** cualquiera con acceso al Panel, aunque no tenga la página Gestión → Reportes, que es donde se gestionan.
  - Datos: `GET /api/dashboard?reportes=1`.
  - Foto: `GET /api/dashboard?reporteFoto=N`, que solo entrega fotos de reportes.
- **Indicadores:** nuevos, en atención (con cuántos tienen ticket), pendiente más antiguo (en rojo pasados 7 días) y resueltos en los últimos 30 días.
- **Lista:**
  - Primero los nuevos y en atención.
  - De cada uno: estado, lugar o equipo, categoría, descripción, fecha y días abiertos, contacto, nota y el ticket enlazado (con enlace si se tiene acceso a Correctivos).
  - La foto se ve en miniatura y se amplía con un clic.
  - Filtros por estado, categoría y texto.
  - Botón «Gestionar en Reportes» para quien tiene esa página.
- **En Observaciones:** los reportes de falla ahora se ven para todos los usuarios del Panel.

## Panel · Observaciones

Pestaña «Observaciones» en el Panel general: todas las observaciones de la app en una sola lista (`GET /api/dashboard?observaciones=1`, tipo `ObservacionPanel` en `src/lib/gestion.ts`).

- **De dónde salen** (cada usuario ve solo las de las páginas a las que tiene acceso):
  - **Contratos:** incidencias del seguimiento (con plazo de 48 h y estado; ahora pueden llevar el código del equipo).
  - **Preventivos del contrato:** las notas de cada sede y trimestre (abiertas hasta la conformidad).
  - **Seguridad e ITSE:** observaciones con prioridad, responsable y fecha límite.
  - **Reportes por QR:** los nuevos y en atención; los cerrados, solo de los últimos 3 meses.
  - **Equipos del inventario:** los «operativos con observación» y los «inoperativos» (prioridad alta), con sus observaciones del mantenimiento.
  - **Verificación en campo:** las notas de los últimos 90 días.
- **Qué muestra:**
  - Una tarjeta por origen con las abiertas y las de plazo vencido; al hacer clic, filtra.
  - Filtros por estado (abiertas, con plazo vencido o todas), por lugar y por texto.
  - Arriba van las de plazo vencido y las de prioridad alta.
  - Cada observación lleva a la página donde se resuelve.
  - Descarga a Excel de lo filtrado.

## Aforo total del campus: 5,024

- El aforo oficial de San Isidro es **5,024** personas (Pabellón A 3,236; Pabellón B 1,788).
- La app mostraba 5,014: con «Ambientes_SI.xlsx» habían cambiado el **Aula VIP C-101 (40 → 42)** y el **Set de fotografía B-FOT (20 → 8)**. Esos dos vuelven al aforo del cuadro 07.2024 (40 y 20). Los otros 5 cambios de la lista se mantienen (A204, A713, A715, B402, B604).
- Al volver a cargar una lista de ambientes en la pestaña Aforo, del Aula VIP y del Set de fotografía solo se toma el tipo de ambiente, no el aforo (`actualizarAforoConAmbientes`).

## Control de acceso en el inventario

- El **Checklist de Control de Acceso de San Isidro** (10/07/2026) ya estaba en Seguridad e ITSE. Ahora también está en el **inventario de equipos**, como sistema **«Control de acceso»**: **44 equipos** en el archivo base.
  - 1 controlador de red JCI CK721-A (IP 10.20.25.10);
  - 11 controladores de campo JCI S300-DIN (RDR8SA/RDR2SA);
  - 27 lectoras HID iClass R40;
  - 1 lector biométrico HID BEW2-OAP;
  - 4 tranqueras vehiculares CAME 001G4000 (la fila con «Cant. 4» se separa en 4 equipos).
- Datos que se cargan:
  - **tipo** = nombre del equipo; **subtipo** = tablero (ACC-00-SI, ACC-01-SI, ACC-P1-01…) y dirección del controlador;
  - **nombre** con el identificador del panel (LPS101, LPP601…);
  - ubicación con «Ing» → INGRESO y «Sal» → SALIDA; pabellón y piso (PISO 2 → Piso 2, SOTANO 1 → Sótano 1);
  - IP del controlador de red.
- Estado: OPERATIVO → Operativo y OBSERVADO → Con observación (7). RESERVA → sin estado, con alerta «En reserva» (2: LPP703 del piso 7 y la salida de Dirección de Campus).
- Observaciones = las del checklist más los chequeos en «NO» (por ejemplo, «Sin alarmas» en los controladores) y el N° de parte. «Informe» = el checklist, y la fecha del checklist queda como último mantenimiento.
- Las tranqueras no indican pabellón (el checklist dice «A / B»): quedan sin pabellón y con la nota.
- Sin códigos de activo ni series: la revisión de repetidos no encuentra duplicados (587 equipos).
- Para el inventario ya guardado en la app: «Cargar inventario» → **«♻️ Agregar y actualizar»** con `Control_acceso_San_Isidro_para_inventario.xlsx`.

## Listado de proyectores actualizado (10/12/2026)

- La nueva versión del listado de TI cambia solo las 5 filas de Operaciones:
  - fecha de compra de las salas de reuniones 9, 10 y 11 y del Directorio;
  - códigos 200770 (sala 10) y 200769 (sala 11);
  - el Auditorio ahora con código 201317.
- **El Auditorio tiene el mismo código (201317) y la misma serie (XA3A2400055) que el proyector de ALBB.** Es un solo proyector anotado dos veces (TI en ALBB con IP 10.21.4.10; Operaciones en el Auditorio como EB-PU1007W). Queda **una sola vez**, con la ubicación de TI y la nota «confirmar dónde está instalado». Proyectores: **109**; inventario base: **543** equipos.
- En las salas 10 y 11 la columna MAC trae la serie bien escrita (X8BB…, el formato de las series Epson; el listado dice X88B…). Se usa la corregida y queda anotado.
- Los modelos «119» y «108» quedan como PowerLite 119W y PowerLite 108.
- **«Agregar y actualizar»** reconoce también un equipo del inventario **sin código**, del mismo sistema y en el mismo lugar, cuando es el único ahí. Le pone el código y los datos del archivo en vez de agregarlo otra vez (por ejemplo, las salas 10 y 11 si ya se había cargado el listado anterior).
- En «Equipos repetidos», los grupos «para revisar» tienen **«Son el mismo: unir»** (con confirmación), para unirlos después de verificar la placa. Por ejemplo, el Auditorio que quedó de la carga anterior junto al proyector de ALBB.

- **Actualización (10/12/2026, a pedido):** el proyector del Auditorio se cuenta como **equipo independiente** del de ALBB. Proyectores: **110**; inventario base: **588** equipos. El código 201317 queda en ALBB (un código no puede repetirse); el del Auditorio queda sin código, con la nota de verificar su placa. Por compartir la serie XA3A2400055, ambos siguen en «Equipos repetidos → para revisar».

## Equipos repetidos en el inventario

- **Revisión del archivo base** (557 equipos): no había códigos repetidos, pero **13 equipos estaban dos veces**. En cada caso el mismo equipo venía del Inventario sin código y del Análisis AA con código (0002152x–0002154x):
  - las 5 fan coils VRF de las oficinas y salas itinerantes del piso 6 (A);
  - los 4 splits de los cuartos de servidores de los pisos 2 y 5 (B);
  - la UC VRF del cuarto de condensadores del piso 4 (B);
  - las 3 UE VRF del cuarto de control y de las aulas 402 y 403 del piso 4 (B).
- Se unieron: queda **un solo equipo con el código del Análisis AA y los datos del Inventario** (nombre, modelo, capacidad, año, vida útil). Las fuentes se suman. Se anotan en «repetidos» con el código que se conserva. El inventario queda en **544 equipos**.
- El código 000021528 (9 dígitos) quedó como 00021528.
- **Quedan 7 casos «para revisar»** (misma serie en equipos distintos: placa mal leída o mal digitada). No se unen:
  - 00007614 / 00007615 (aulas A502 y A503);
  - 00009602 / 00007645 (Sistema Data, S1);
  - 00007677 / 00007662 (cuartos eléctricos de los pisos 4 y 6, B);
  - 00007784 / 00007785 (piso 6, B);
  - 00007779 / 00007657 (UC Daikin y UE McQuay del aula B708);
  - jetfans 00007462 / 00007463 (S2);
  - proyectores del Laboratorio 102 y del Auditorio (serie XA3A2400055).
- «ILEGIBLE 2», «ILEGIBLE 56» y similares ya no cuentan como N° de serie (`serieMala`), ni para comparar ni en «datos por completar».
- **En la app (pestaña Datos → «Equipos repetidos»)**: `gruposRepetidos` compara el inventario guardado.
  - Se marcan **para unir**:
    - el mismo código;
    - la misma serie en el mismo pabellón, piso y lugar (o un lugar que contiene al otro), sin marcas distintas y con un código como máximo;
    - sin serie, uno con código y otro sin código, en el mismo lugar, sistema y tipo, de archivos distintos, cuando es el único par en ese lugar.
  - También **para unir** (10/12/2026): mismo lugar, sistema y marca, uno sin código, y series que difieren en un solo carácter. Es el mismo equipo cargado antes y después de corregir la serie (salas de reuniones 10 y 11: X88B… → X8BB…).
  - Se marcan **para revisar**: la misma serie en otro lugar o con dos códigos.
  - El administrador puede usar «Unir en uno» en cada grupo o «Unir los N repetidos» (con confirmación en línea). `unirEquipos` toma como base el registro con más datos (una capacidad sin número, como «BTU/H», no cuenta) y completa los vacíos con los demás.
- **El servidor rechaza** guardar un inventario con un código repetido («El código X está en dos equipos…»). La carga de Excel ya omitía los repetidos.

## Inventario de proyectores (San Isidro)

- Se agregaron **110 proyectores** (109 con la versión del 10/12, ver abajo) del listado de TI (A&L y Operaciones) al archivo base `public/inventario-equipos.json`, como sistema **«Proyectores»**. Tienen dos tipos según la tecnología: **Láser** (86: EB-L210W y PU1007) y **Lámpara** (24: PowerLite 119W y 108).
  - Ubicación por el código del ambiente: «A101» → AULA 101 del Pabellón A, piso 1; «AVIP» → AULA VIP; «ALBB» → LABORATORIO 102; «BFOT» → SET DE FOTOGRAFIA. Ocho están en el ALMACEN del piso 5, y hay salas de reuniones 9, 10 y 11, el Auditorio y el Directorio.
  - El código de activo queda con 8 dígitos (213661 → 00213661), como el resto del inventario. Año y fecha de ingreso salen de la fecha de compra.
  - Datos nuevos por equipo: **host, IP, MAC** y **área responsable**. Se ven en el detalle del equipo («Red» y «Área responsable»), sirven para buscar (por ejemplo «10.21.4.36») y salen en el Excel descargado.
  - Datos para verificar, anotados en Observaciones (el estado de estos proyectores no cambia):
    - A101 figura en el piso 4 y A407 en el piso 1; se usó el piso que indica el código del aula.
    - El código 223792 aparece en B601 y en B709. B709 queda sin código hasta confirmar cuál es el correcto.
    - La serie XA3A2400055 aparece en ALBB y en el Auditorio.
    - En B303, B304, B404 y B406 la serie tiene forma de MAC.
    - La serie de B603 (XCBG430057) está incompleta.
    - La IP de B201 (192.168.88.1) está fuera de la red 10.21.4.x.
- El archivo base solo se usa si el inventario todavía no se guardó en la app. Si ya está guardado, se carga con **«Cargar inventario» → «♻️ Agregar y actualizar»** usando `Proyectores_San_Isidro.xlsx`, que tiene las mismas columnas que la plantilla.
- **Nuevo modo de carga «Agregar y actualizar»** (en `SubirExcel`):
  - agrega los equipos nuevos;
  - en los que ya existen (mismo código o misma serie, marca y modelo), cada dato que trae el archivo reemplaza al guardado; los datos que el archivo deja vacíos se conservan;
  - antes de guardar muestra la lista de equipos que cambian y qué cambia en cada uno.
- La plantilla y el Excel descargado incluyen ahora las columnas Fecha de ingreso, Host, IP, MAC Address y Área responsable. La carga las reconoce, igual que «Código activo» y «Fecha de compra».

## Lectura de PDF: cotizaciones de Excel e informes editados (16/12/2026)

Dos tipos de PDF no se leían:

- **Cotizaciones exportadas desde Excel** (p. ej. TPS, «COTIZACION N°357.12.2026»): sus fuentes tienen una tabla de letras propia de 1 byte por carácter (ToUnicode de 1 byte). Antes solo se usaban las tablas de 2 bytes y el texto salía en símbolos. Ahora se leen ambas, y la cotización da su N°, fecha, RUC, subtotal y total.
- **«PRECIO VENTA TOTAL»** ahora se reconoce como etiqueta del total, igual que «TOTAL VENTA».
- **Informes editados y vueltos a guardar** (actualización incremental, p. ej. «IT … OC 166583 Rev04»): el PDF conserva el contenido viejo de las páginas. Ahora solo se lee el contenido que citan las páginas en su versión vigente, en el orden de las páginas.
- **Fuentes por página:** cada página se lee con sus propias fuentes, porque «F2» puede ser una fuente en la portada y otra en las demás páginas. Antes la portada salía ilegible.
- **Fecha del documento (informes, certificados, actas):** se toma de la portada (p. ej. la tabla de revisiones «04 PARA ENTREGA 20/11/2026»), no de una «Fecha:» de un anexo. Además, «Fecha 25/11/2025» ya no se lee como 05/11/2025.

## Barra superior

- Se quitó el nombre de la sección que aparecía junto a «CORRECTIVOS» («/ Correctivos», «/ Inventario»…). La barra muestra solo la marca y el campus; cada página ya tiene su título.

## Estado automático del ticket (cotización, OC e informe)

El estado avanza solo según los documentos que se cargan:

| Se carga | Pasa a | Desde |
|---|---|---|
| **Cotización** (PDF en la línea Cotización, o la F. cotización escrita en el ticket) | **enviado** | «cotizar» o sin estado |
| **OC** (PDF en la línea OC, «+ OC», ticket creado desde la OC, o el N° OC / F. OC escritos en el ticket) | **Por Ejecutar** | «cotizar», «enviado», «Ingresado a PS» o sin estado |
| **Informe** (PDF en la línea Informe, también desde la carga masiva) | **Finalizado** | cualquier estado; la F. fin se completa con la fecha del informe o con hoy |

Reglas comunes:
- Nunca retrocede: una cotización no saca a un ticket de «Ingresado a PS», ni una OC a uno que ya está en Por Ejecutar o Finalizado.
- Si se cargan a la vez, gana el paso más avanzado (informe > OC > cotización).
- Si la persona cambia el estado a mano en el mismo guardado, se respeta lo que eligió.
- Quitar el informe de un ticket Finalizado lo devuelve a Por Ejecutar (regla del informe).
- Cada cambio queda en el historial («Estado: … → …»), así que el Reporte de aprobación toma la fecha de paso a Por Ejecutar.
- El formulario abierto muestra el nuevo estado al instante (el aviso lleva el id del ticket para que la cola de segundo plano no cambie otro ticket en pantalla).

## Gestión · Contratos

Página nueva en Gestión (`/gestion/contratos`). Se puede asignar por usuario como «Gestión · Contratos».

- **Datos:**
  - Cada contrato es un registro `contrato` en `gestion_registros`, con este tipo `Contrato` (`src/lib/gestion.ts`):
    - proveedor y RUC;
    - servicio y categoría;
    - firma, inicio, fin y plazo;
    - monto referencial y la parte de la UPC;
    - pago, sedes, garantías y condiciones clave;
    - contactos;
    - penalidades y valor agregado;
    - tarifas preventivas (equipo, cantidad, precio por visita, visitas al año);
    - tarifas correctivas (sistema, actividad, detalle, marca, procedencia, precio).
  - Los PDF se guardan como archivos del registro, con la misma subida por partes que los planos. Se abren por `/api/gestion/contratos?archivo=N`, así que quien ve Contratos no necesita acceso a Planos.
- **Contrato inicial:**
  - En San Isidro se registra solo el contrato **ID 23264 con HV Comercial S.A.C.** (`CONTRATO_HV_COMERCIAL`), de mantenimiento preventivo y correctivo de climatización.
  - Datos: firmado el 07/04/2026; 24 meses, del 06/04/2026 al 05/04/2028 según PeopleSoft. S/ 1,178,048 referencial (UPC: S/ 852,268 por 2712 equipos).
  - Trae 29 tarifas preventivas, 78 tarifas correctivas, 6 penalidades, las garantías y pólizas, 6 sedes y el valor agregado. Las 78 tarifas son 77 de los 7 sistemas (incluye «Cambio de variadores» repetido en el contrato) y el artículo «fuera de alcance».
  - **Registro en PeopleSoft**, según la «Hoja de Ruta - HVC - UPC - Correctivos 01»:
    - contrato 1785, unidad UPC, subcategoría S030708;
    - comprador y administrador del contrato;
    - monto registrado.
  - **Artículos `CNTRT0000000070196` a `…70273`:** uno por tarifa correctiva, con el mismo precio (en PeopleSoft van sin IGV). El último, de S/ 1 sin IGV, sirve para los correctivos fuera de alcance: el monto se pide como cantidad.
  - La ficha avisa si la hoja de ruta registra «sin IGV» el monto que en el contrato incluye IGV.
  - Si el contrato ya estaba guardado sin estos datos, al abrir la página se le agregan los artículos y las fechas de PeopleSoft (solo si aún no los tiene).
  - Se siembra una sola vez (marca `contrato_semilla`): si se borra, no vuelve.
- **Página:**
  - Indicadores: vigentes, por vencer en 90 días, vencidos y monto UPC.
  - Lista de contratos; con uno solo, se muestra abierto.
  - Ficha con pestañas: Resumen (con el registro en PeopleSoft), Tarifas preventivas, Tarifas correctivas, Penalidades y garantías, y Documentos.
  - Tarifas correctivas: búsqueda por actividad, marca o artículo `CNTRT…`; filtro por sistema; artículo que se copia con un clic; precio sin y con IGV; descarga a Excel.
  - Los administradores pueden agregar, editar y borrar contratos (borrar pide confirmar con un segundo clic) y subir o quitar PDF.
- **Pestaña «Seguimiento»** (registros `ct_obligacion`, `ct_periodo`, `ct_incidencia` y `ct_consumo`, ligados por `contrato_id`; se borran con el contrato). Cualquier usuario con acceso a Contratos puede registrar.
  - **Indicadores:** garantías y documentos al día, entregables cumplidos, sedes con el preventivo del trimestre ejecutado, incidencias abiertas (y con plazo vencido) con el total de penalidades, y consumo con IGV frente al monto registrado en PeopleSoft.
  - **1. Garantías, documentos y entregables.** Cada uno tiene fecha de entrega y fecha de vencimiento (o fecha límite, en los entregables); se edita en la misma fila.
    - El contrato HVC trae una lista base de 18, que se carga una sola vez (marca `ct_semilla`):
      - garantías: carta fianza, pólizas de responsabilidad civil y de deshonestidad, recibos de pago, SCTR;
      - documentos: poderes, antecedentes, evaluación psicológica, SST, inventario del PAM, cronograma, subcontratistas;
      - entregables: el valor agregado, decidir renovación o licitación (180 días antes del fin) y plan de transferencia (30 días antes).
    - Los demás contratos tienen el botón «Cargar lista base» (lista general).
    - Estados: vigente, por vencer (30 días, `AVISO_OBLIGACION_DIAS`), vencida, pendiente, cumplido y atrasado.
  - **2. Preventivos (PAM) por sede y trimestre:**
    - Matriz con las sedes del contrato y los 8 trimestres desde el inicio.
    - Cada celda guarda las fechas de ejecución, informe y conformidad.
    - Un trimestre pasado sin registro sale en rojo.
  - **3. Incidencias y penalidades:**
    - Registro con fecha, sede, trabajador y tipo (observación con plazo de 48 h, `PLAZO_SUBSANAR_HORAS`, o cualquiera de las penalidades del contrato con su porcentaje).
    - La penalidad se calcula sobre la base facturada de la sede.
    - Estados: abierta, plazo vencido, subsanada, penalizada y descartada; botón «Subsanada hoy».
  - **4. Consumo:**
    - Cada OC o factura con tipo, sede, artículo de PeopleSoft, monto con IGV, conformidad y pago.
    - Avisa si el monto supera la tarifa del artículo.
    - El pago vence 60 días después de la conformidad (`DIAS_PAGO_CONTRATO`); marca las que faltan conformidad y los pagos vencidos.
    - Barra de saldo, desglose por tipo y descarga a Excel.
  - **Campana:** también avisa de las garantías y documentos por vencer o vencidos, de los entregables atrasados y de las incidencias sin subsanar con plazo vencido.
- **Campana:** avisa de los contratos que vencen en 90 días (`AVISO_CONTRATO_DIAS`) y de los vencidos hace menos de 2 meses. El aviso sale en rojo a 30 días o menos.

### Contrato de técnicos in house (Sodexo, SD)

- San Isidro arranca también con el **Contrato de Prestación de Servicios Técnicos In House (SD)** con Sodexo Perú S.A.C. (`CONTRATO_SODEXO_SD` en `src/lib/gestion.ts`). Se siembra una sola vez con su propia marca (`contrato_semilla`, clave `id-sd-sodexo`): si se borra, no vuelve.
- Datos del PDF (Anexos 1, 2, 4 y 6):
  - firma de la UPC el 13/03/2024; 24 meses desde la firma (hasta el 13/03/2026), prorrogables 12 meses solo por escrito;
  - valor referencial de S/ 2,459,088.96 con IGV (unos S/ 102,462 al mes), pagado según la preliquidación mensual, a 60 días de ingresada la factura en la ORD;
  - 20 técnicos multitask (12 h, 6 días a la semana, S/ 4,625.31 al mes cada uno) y un coordinador (S/ 9,955.92);
  - emergencias en 1 hora, averías tipo A, B y C, tramos de aprobación de materiales no tarifados (S/ 1,000 / 2,000 / 4,000), garantías de los trabajos, reubicación y cambios de personal;
  - carta fianza del 10 % anual, pólizas de responsabilidad civil (US$ 1 M) y de deshonestidad (US$ 500 mil), SCTR;
  - penalidades de la carta de adjudicación y los 8 KPIs del Anexo 6 (inspecciones, atención a tiempo, continuidad, informe mensual, uniformes, herramientas, documentación, ausentismo);
  - valor agregado: 2 % de ahorro desde el mes 13, software de gestión, gestión de proveedores e indicadores, backoffice.
- No se guardan los DNI de los representantes.
- El contrato tiene un campo nuevo, **«Personal destacado»** (`personal`: puesto, cantidad, tarifa mensual y detalle), que el Resumen muestra como tabla con el total mensual. Se conserva al editar el contrato desde el formulario.
- Las pestañas «Tarifas preventivas» y «Tarifas correctivas» se ocultan en los contratos que no tienen tarifario.
- Seguimiento: lista base propia de 22 puntos (5 garantías, 10 documentos del personal y del servicio —asistencia, informe de KPIs en 5 días hábiles, capacitaciones trimestrales, calibraciones INACAL…—, los valores agregados, la adenda de prórroga y el plan de transferencia).
- La categoría «Técnicos in house (facility management)» se agregó a la lista de categorías.

## Certificado ITSE en Seguridad e ITSE

Arriba de la página Seguridad e ITSE está la tarjeta del **certificado ITSE vigente** (registro `cert_itse`, uno por campus):
- San Isidro arranca con el certificado N° 0302-2026-SLAC-GDUE/MSI (riesgo muy alto; resolución D003046-2026-12.3.0-SLAC-GDUE/MSI; expediente 2026-0019033; expedición 12/06/2026, renovación desde 28/04/2028, caducidad 12/06/2028; aforo 5 024; área ocupada 38 110,18 m² y techada 33 221,35 m²; licencia 000454-2017-12.1.0-SLA-GACU/MSI del 13/07/2017; DJ de 4 cajeros automáticos, Exp. 363652). Se crea solo la primera vez que se abre la página (`CERT_ITSE_SAN_ISIDRO` en `src/lib/gestion.ts`).
- Estado con semáforo: «Vigente», «Renovación en N días» (desde 120 días antes, `AVISO_RENOVACION_ITSE_DIAS`), «Renovar ya» y «Vencido». La campana avisa en esas mismas fechas.
- «Editar» (administradores) cambia todos los datos; «Subir PDF» guarda el certificado, la resolución y las declaraciones juradas (en partes, como los planos) con «Descargar» y «Quitar».

## Línea «AC» (acta de conformidad) en el ticket

Debajo de Certificado está la línea **AC · Acta de conformidad**: se sube, ve, cambia de estado («Pendiente», «Listo», «No aplica»…) y quita igual que las demás líneas, sin monto. Cuenta en el avance del ticket (6 pasos), en los puntos de documentos de la lista, en el filtro «Sin documento», en la impresión del ticket y en la carpeta del ticket (subcarpeta `acta`). Al cargar documentos en la lista, un archivo cuyo título empieza con «Acta» o cuyo nombre dice «acta de conformidad» o empieza con «AC-» se guarda en la línea AC (no en Informe) y no cambia el estado del ticket.

## «Otros archivos» en el ticket

Debajo de AC hay una línea «Otros archivos» para fotos, actas, planos u otros: se eligen o arrastran varios a la vez (hasta 15, cada uno hasta 40 MB) y se listan con «Ver» y «Quitar». Es opcional: no cuenta como documento pendiente ni cambia el estado del ticket. Se guarda en la carpeta del ticket (subcarpeta `otros`) y se traslada a OneDrive como las demás líneas; el historial anota cuántos archivos se agregaron o quitaron.

## Revisión de botones (03/12/2026)

- 309 botones: todos tienen su acción (los 8 sin `onClick` son el botón «Imprimir» de ventanas de impresión, con `onclick="print()"`); los 5 formularios con botón de envío tienen su `onSubmit`.
- 96 llamadas del navegador a la API: todas van a una ruta que existe y con el método que esa ruta acepta.
- Todos los enlaces internos llevan a páginas que existen (incluidas las 10 de Gestión).
- Visor de tableros: se pulsaron sus botones visibles (vistas, zoom, indicadores, árbol, filtros) sin errores.
- Permisos: «Preventivos» se ve con acceso a Correctivos o al plan por equipo; sus subpestañas muestran solo lo permitido.
