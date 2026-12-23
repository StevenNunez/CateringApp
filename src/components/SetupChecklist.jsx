import { useEffect, useState } from 'react';
import { CheckCircle2, Circle, ChevronRight } from 'lucide-react';
import { getCostSettings, listRecipes, listStaff } from '../api/backend';
import { setupChecklist } from '../shared/setup';

const TAB_LABEL = {
  payments: 'Pagos',
  products: 'Productos',
  costs: 'Recetas y costos',
  agenda: 'Agenda',
  staff: 'Personal',
};
const OPEN_KEY = 'setupChecklistOpen';

/**
 * "Deja tu app lista para operar": lo que falta configurar, con un botón a cada
 * sección. Se recarga al cambiar de sección y desaparece cuando todo está listo.
 */
export default function SetupChecklist({ products, paySettings, activeTab, onGo }) {
  const [extra, setExtra] = useState({});
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== '0');

  useEffect(() => {
    let alive = true;
    Promise.allSettled([getCostSettings(), listRecipes(), listStaff()]).then(([c, r, s]) => {
      if (!alive) return;
      setExtra({
        costSettings: c.status === 'fulfilled' ? c.value : null,
        recipes: r.status === 'fulfilled' ? r.value : null,
        staff: s.status === 'fulfilled' ? s.value : null,
      });
    });
    return () => {
      alive = false;
    };
  }, [activeTab]);

  const items = setupChecklist({ paySettings, products, ...extra });
  const pending = items.filter((i) => !i.done);
  if (!items.length || !pending.length || !('staff' in extra)) return null;
  const done = items.length - pending.length;

  return (
    <details
      open={open}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        localStorage.setItem(OPEN_KEY, e.currentTarget.open ? '1' : '0');
      }}
      className="card print:hidden max-w-3xl mx-auto mb-6 p-4 sm:p-5"
      aria-label="Deja tu app lista para operar"
    >
      <summary className="cursor-pointer list-none flex flex-wrap items-center gap-3">
        <span className="font-semibold flex-1 min-w-0">Deja tu app lista para operar</span>
        <span className="text-sm text-muted">
          {done} de {items.length} listos
        </span>
        <span
          className="w-full h-2 rounded-full bg-secondary overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={items.length}
          aria-valuenow={done}
          aria-label="Avance de la configuración"
        >
          <span className="block h-full bg-success transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
        </span>
      </summary>

      <ul className="mt-4 divide-y divide-line">
        {pending.map((i) => (
          <li key={i.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <Circle className="hidden sm:block w-5 h-5 text-muted shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm">{i.title}</p>
              <p className="text-sm text-muted">{i.detail}</p>
            </div>
            <button type="button" onClick={() => {
                onGo(i.tab);
                document.getElementById('admin-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }} className="btn-secondary btn-sm self-start sm:self-center whitespace-nowrap">
              Ir a {TAB_LABEL[i.tab]} <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {done > 0 && (
        <p className="mt-3 text-sm text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="sr-only">Ya listo:</span>
          {items
            .filter((i) => i.done)
            .map((i) => (
              <span key={i.id} className="inline-flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" /> {i.title}
              </span>
            ))}
        </p>
      )}
    </details>
  );
}
