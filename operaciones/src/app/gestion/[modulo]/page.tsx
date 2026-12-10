"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import TopNav, { CONTENEDOR, EncabezadoPagina, SubpestanasPreventivos } from "@/components/layout/TopNav";
import { useMe } from "@/lib/client";
import { MODULOS, MODULOS_GESTION } from "@/lib/gestion";
import { Agenda, Contratos, Garantias, Informe, Planos, PlanPreventivoEquipos, Presupuesto, Preventivos, Reportes, Seguridad, TablerosElectricos } from "@/components/gestion/Modulos";

/** Páginas de Gestión: una sola página que muestra el módulo de la dirección (/gestion/garantias, …). */
export default function GestionPage() {
  const { modulo } = useParams<{ modulo: string }>();
  const me = useMe();
  const actual = MODULOS.find((m) => m.clave === modulo);
  const propia = !!actual && "propia" in actual;
  const permitidos = MODULOS_GESTION.filter((m) => me?.rol === "admin" || !me?.paginas || me.paginas.includes(m.href));
  return (
    <div className="min-h-screen bg-page">
      <TopNav />
      <main className={modulo === "tableros" ? "px-2 sm:px-4 py-3" : CONTENEDOR}>
        {!propia && <nav className={`flex gap-1 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 ${modulo === "tableros" ? "mb-3" : "mb-6"} border-b border-line` } aria-label="Gestión">
          {permitidos.map((m) => (
            <Link key={m.clave} href={m.href}
              className={`whitespace-nowrap px-3 py-2 text-sm font-medium border-b-2 -mb-px ${
                m.clave === modulo ? "border-amber text-amber-hover" : "border-transparent text-ink-soft hover:text-ink"
              }`}>
              <span aria-hidden="true">{m.icono}</span> {m.label}
            </Link>
          ))}
        </nav>}
        {!actual ? (
          <p className="text-sm text-ink-soft bg-white border border-line p-4 rounded-lg">Esta sección no existe.</p>
        ) : (
          <>
            {modulo === "garantias" && <Garantias />}
            {modulo === "agenda" && <Agenda />}
            {modulo === "presupuesto" && <Presupuesto />}
            {modulo === "preventivos" && <Preventivos />}
            {modulo === "reportes" && <Reportes />}
            {modulo === "informe" && <Informe />}
            {modulo === "planos" && <Planos />}
            {modulo === "tableros" && <TablerosElectricos />}
            {modulo === "seguridad" && <Seguridad />}
            {modulo === "contratos" && (
              <>
                <EncabezadoPagina titulo="Contratos" descripcion="Contratos de servicio: vigencia, tarifas, penalidades, garantías y documentos." />
                <Contratos />
              </>
            )}
            {modulo === "plan" && (
              <>
                {/* Mismo formato que Correctivos: encabezado y pestañas (tickets de preventivos | plan por equipo). */}
                <EncabezadoPagina titulo="Preventivos" descripcion="Plan de mantenimiento preventivo por equipo: visitas del año, ejecución y documentos." />
                <SubpestanasPreventivos actual="plan" />
                <PlanPreventivoEquipos />
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
