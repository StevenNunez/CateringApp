import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Printer, Users, UserCheck, ClipboardList } from 'lucide-react';
import { getDaySheet } from '../api/backend';
import { formatLongDate, toLocalDateString, orderCode } from '../utils/format';
import { getStatusText } from '../constants/orderStatus';
import { serviceLabel } from '../shared/pricing';

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toLocalDateString(d);
};

const fmtQty = (n) => Number(n).toLocaleString('es-CL', { maximumFractionDigits: 2 });

/** Admin: lo que hay que preparar, llevar y comprar para un día. */
export default function DaySheet() {
  const [date, setDate] = useState(tomorrow);
  const [sheet, setSheet] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getDaySheet(date)
      .then((s) => alive && setSheet(s))
      .catch((e) => alive && toast.error('No se pudo cargar la hoja del día: ' + e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [date]);

  const t = sheet?.totals;
  const l = sheet?.limits;
  const missing = sheet?.dishes.filter((d) => d.missing > 0) || [];
  const noRecipe = sheet?.dishes.filter((d) => !d.hasRecipe) || [];
  const busySlots = sheet?.slots.filter((s) => s.orders > 0) || [];

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in print:max-w-none">
      <div className="flex flex-wrap items-end gap-4 justify-between print:hidden">
        <label className="text-sm">
          Día del evento
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="mt-1 block p-2 border border-secondary rounded-lg bg-background"
            aria-label="Día del evento"
          />
        </label>
        <button
          type="button"
          onClick={() => window.print()}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-secondary shadow-md"
          aria-label="Imprimir hoja del día"
        >
          <Printer className="w-4 h-4" /> Imprimir
        </button>
      </div>

      <h2 className="text-2xl font-headline font-bold">Hoja del día · {formatLongDate(date)}</h2>

      {loading && !sheet && <p className="text-muted animate-pulse">Cargando…</p>}

      {sheet && (
        <>
          <section className="grid grid-cols-3 gap-4" aria-label="Resumen del día">
            <div className="rounded-lg shadow-md p-4">
              <ClipboardList className="w-5 h-5 mb-1" />
              <p className="text-2xl font-bold">{t.orders}</p>
              <p className="text-sm text-muted">pedidos</p>
            </div>
            <div className="rounded-lg shadow-md p-4">
              <Users className="w-5 h-5 mb-1" />
              <p className="text-2xl font-bold">
                {t.people} <span className="text-base font-normal text-muted">de {l.maxPeoplePerDay}</span>
              </p>
              <p className="text-sm text-muted">personas</p>
            </div>
            <div className="rounded-lg shadow-md p-4">
              <UserCheck className="w-5 h-5 mb-1" />
              <p className="text-2xl font-bold">
                {t.waiters} <span className="text-base font-normal text-muted">de {l.waitersAvailable}</span>
              </p>
              <p className="text-sm text-muted">garzones</p>
            </div>
          </section>

          {t.orders === 0 ? (
            <p className="text-muted">No hay pedidos para este día.</p>
          ) : (
            <>
              <section className="rounded-lg shadow-md p-6 space-y-3">
                <h3 className="text-xl font-headline font-bold">Platos a preparar</h3>
                {missing.length > 0 && (
                  <p className="text-sm text-red-600 dark:text-red-400">
                    Falta stock de {missing.map((d) => `${d.name} (${d.missing})`).join(', ')}. El stock es el de hoy.
                  </p>
                )}
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted">
                      <th className="py-1">Plato</th>
                      <th className="py-1 text-right">Menú</th>
                      <th className="py-1 text-right">Extras</th>
                      <th className="py-1 text-right">Total</th>
                      <th className="py-1 text-right">Stock</th>
                      <th className="py-1 text-right">Falta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.dishes.map((d) => (
                      <tr key={d.productId} className="border-t border-secondary">
                        <td className="py-1">{d.name}</td>
                        <td className="py-1 text-right">{d.menuPortions}</td>
                        <td className="py-1 text-right">{d.extraUnits}</td>
                        <td className="py-1 text-right font-semibold">{d.total}</td>
                        <td className="py-1 text-right">{d.stock ?? '—'}</td>
                        <td className={`py-1 text-right ${d.missing > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`}>
                          {d.missing ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="rounded-lg shadow-md p-6 space-y-3">
                <h3 className="text-xl font-headline font-bold">Lista de compras</h3>
                {sheet.ingredients.length === 0 ? (
                  <p className="text-sm text-muted">
                    Ningún plato del día tiene receta todavía. Agrega los ingredientes por porción en Productos → Editar y
                    aquí verás cuánto comprar.
                  </p>
                ) : (
                  <>
                    <ul className="grid sm:grid-cols-2 gap-x-6 text-sm">
                      {sheet.ingredients.map((i) => (
                        <li key={`${i.ingredient}-${i.unit}`} className="flex justify-between border-b border-secondary py-1">
                          <span>{i.ingredient}</span>
                          <span className="font-semibold">
                            {fmtQty(i.quantity)} {i.unit}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {noRecipe.length > 0 && (
                      <p className="text-xs text-muted">Sin receta, no incluidos: {noRecipe.map((d) => d.name).join(', ')}.</p>
                    )}
                  </>
                )}
              </section>

              <section className="rounded-lg shadow-md p-6 space-y-4">
                <h3 className="text-xl font-headline font-bold">Entregas por horario</h3>
                {busySlots.map((s) => (
                  <div key={s.deliveryTime} className="space-y-1">
                    <p className="font-semibold">
                      {s.deliveryTime} · {s.people} de {l.maxPeoplePerSlot} personas · {s.orders} de {l.maxOrdersPerSlot}{' '}
                      pedidos{s.waiters > 0 ? ` · ${s.waiters} ${s.waiters === 1 ? 'garzón' : 'garzones'}` : ''}
                    </p>
                    <ul className="text-sm space-y-1">
                      {sheet.orders
                        .filter((o) => o.deliveryTime === s.deliveryTime)
                        .map((o) => (
                          <li key={o.id} className="pl-3 border-l-2 border-primary">
                            {orderCode(o.id)} · {o.userName || o.userEmail} · {o.menuName} · {o.peopleCount} personas ·{' '}
                            {serviceLabel(o.serviceType)}
                            {o.waiters > 0 ? ` · ${o.waiters} ${o.waiters === 1 ? 'garzón' : 'garzones'}` : ''} ·{' '}
                            {getStatusText(o.status)}
                            {o.address && <span className="block text-muted">{o.address}</span>}
                            {o.extras?.length > 0 && (
                              <span className="block text-muted">
                                Extras: {o.extras.map((e) => `${e.name} × ${e.quantity}`).join(', ')}
                              </span>
                            )}
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
