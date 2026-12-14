import { Info } from 'lucide-react';

/** Aviso fijo del modo demostración (solo existe en `--mode mock`). */
function DemoBanner() {
  if (import.meta.env.MODE !== 'mock') return null;
  return (
    <div className="print:hidden bg-foreground text-background text-xs sm:text-sm px-4 py-2 flex items-center justify-center gap-2 text-center" role="note">
      <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>
        <strong>Versión de demostración:</strong> los pedidos no son reales y los datos se guardan solo en tu navegador.
      </span>
    </div>
  );
}

export default DemoBanner;
