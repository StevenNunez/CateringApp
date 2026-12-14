import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Printer, Copy, AlertTriangle } from 'lucide-react';
import { listIngredients, listRecipes } from '../api/backend';
import { formatPrice, formatDate } from '../utils/format';
import { shoppingList, formatQuantity, quickRanges } from '../shared/operations';
import DateRangePicker from './DateRangePicker';
import { servingOf } from '../shared/catalog';

/** Panel → Compras: qué preparar y qué comprar para los pedidos de unas fechas. */
export default function ShoppingList({ orders, onGoToCosts }) {
  const [range, setRange] = useState(() => {
    const r = quickRanges().find((x) => x.id === 'next7');
    return { from: r.from, to: r.to };
  });
  const [ingredients, setIngredients] = useState(null);
  const [recipes, setRecipes] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([listIngredients(), listRecipes()])
      .then(([i, r]) => {
        setIngredients(i);
        setRecipes(r);
      })
      .catch((e) => setError(e.message));
  }, []);

  const list = useMemo(
    () => (ingredients ? shoppingList({ orders, ingredients, recipes, ...range }) : null),
    [orders, ingredients, recipes, range]
  );

  if (error) return <p className="text-center text-red-600">No se pudo armar la lista: {error}</p>;
  if (!list) return <p className="text-center text-muted animate-pulse">Armando la lista de compras…</p>;

  const title = range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} al ${formatDate(range.to)}`;

  const copy = async () => {
    const lines = [
      `Lista de compras · ${title}`,
      `${list.orders.length} pedidos · ${list.people} personas${list.waiters ? ` · ${list.waiters} garzones` : ''}`,
      '',
      ...list.items.map((i) => `- ${i.name}: ${formatQuantity(i.quantity, i.unit)}`),
      '',
      ...(list.equipment.length || list.waiters
        ? ['Llevar al servicio:', ...list.equipment.map((e) => `- ${e.name}: ${e.quantity}`), ...(list.waiters ? [`- Garzones: ${list.waiters}`] : []), '']
        : []),
      `Costo estimado: ${formatPrice(list.total)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success('Lista copiada: pégala en WhatsApp o en tus notas');
    } catch {
      toast.error('No se pudo copiar. Usa Imprimir.');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in" aria-label="Lista de compras">
      <DateRangePicker value={range} onChange={setRange} />

      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-headline font-bold flex-1">Para el {title}</h2>
        <button type="button" onClick={copy} disabled={!list.items.length} className="px-3 py-2 rounded-lg border border-secondary flex items-center gap-1 disabled:opacity-50 print:hidden">
          <Copy className="w-4 h-4" /> Copiar lista
        </button>
        <button type="button" onClick={() => window.print()} className="px-3 py-2 rounded-lg border border-secondary flex items-center gap-1 print:hidden">
          <Printer className="w-4 h-4" /> Imprimir
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3 text-center">
        {[
          ['Pedidos', list.orders.length],
          ['Personas', list.people],
          ['Garzones', list.waiters],
        ].map(([label, n]) => (
          <div key={label} className="rounded-lg shadow-md p-3">
            <p className="text-2xl font-bold">{n}</p>
            <p className="text-sm text-muted">{label}</p>
          </div>
        ))}
      </div>

      {list.orders.length === 0 ? (
        <p className="text-center italic py-8">No hay pedidos en estas fechas (los cancelados no cuentan). Prueba con otro rango.</p>
      ) : (
        <>
          {list.withoutRecipe.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 text-sm flex flex-wrap items-center gap-2" role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="flex-1">
                Sin receta, no están en la lista: <strong>{list.withoutRecipe.join(', ')}</strong>.
              </span>
              {onGoToCosts && (
                <button type="button" onClick={onGoToCosts} className="underline font-semibold print:hidden">Agregar recetas</button>
              )}
            </div>
          )}

          <section className="rounded-lg shadow-md p-6" aria-labelledby="buy-title">
            <h3 id="buy-title" className="text-lg font-headline font-bold mb-3">Qué comprar</h3>
            {list.items.length === 0 ? (
              <p className="text-sm italic">Agrega las recetas de los platos para ver qué comprar.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted">
                      <th className="py-1 pr-2 font-medium">Ingrediente</th>
                      <th className="py-1 pr-2 font-medium text-right">Cantidad</th>
                      <th className="py-1 pr-2 font-medium text-right">Costo aprox.</th>
                      <th className="py-1 font-medium hidden sm:table-cell">Para</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.items.map((i) => (
                      <tr key={i.ingredientId} className="border-t border-secondary/50">
                        <td className="py-2 pr-2 font-medium">{i.name}</td>
                        <td className="py-2 pr-2 text-right whitespace-nowrap">{formatQuantity(i.quantity, i.unit)}</td>
                        <td className="py-2 pr-2 text-right">{formatPrice(i.cost)}</td>
                        <td className="py-2 text-xs text-muted hidden sm:table-cell">{i.usedIn.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-secondary font-bold">
                      <td className="py-2 pr-2" colSpan={2}>Total estimado</td>
                      <td className="py-2 pr-2 text-right">{formatPrice(list.total)}</td>
                      <td className="hidden sm:table-cell" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-lg shadow-md p-6" aria-labelledby="prep-title">
            <h3 id="prep-title" className="text-lg font-headline font-bold mb-3">Qué preparar</h3>
            <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {list.dishes.map((d) => (
                <li key={d.productId} className="flex justify-between border-b border-secondary/40 py-1">
                  <span>{d.name}</span>
                  <strong>{d.portions.toLocaleString('es-CL')} porciones</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg shadow-md p-6" aria-labelledby="take-title">
            <h3 id="take-title" className="text-lg font-headline font-bold mb-1">Qué llevar al servicio</h3>
            <p className="text-xs text-muted mb-3">Vajilla, manteles y garzones que pidieron los clientes.</p>
            {list.equipment.length === 0 && !list.waiters ? (
              <p className="text-sm italic">Ningún pedido pidió vajilla, manteles ni garzones: solo llevas la comida.</p>
            ) : (
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                {list.equipment.map((e) => (
                  <li key={e.productId} className="flex justify-between border-b border-secondary/40 py-1">
                    <span>{e.name}</span>
                    <strong>{e.quantity.toLocaleString('es-CL')}</strong>
                  </li>
                ))}
                {list.waiters > 0 && (
                  <li className="flex justify-between border-b border-secondary/40 py-1">
                    <span>Garzones</span>
                    <strong>{list.waiters}</strong>
                  </li>
                )}
              </ul>
            )}
          </section>

          <section className="rounded-lg shadow-md p-6" aria-labelledby="ord-title">
            <h3 id="ord-title" className="text-lg font-headline font-bold mb-3">Pedidos incluidos</h3>
            <ul className="text-sm space-y-1">
              {[...list.orders]
                .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.deliveryTime.localeCompare(b.deliveryTime))
                .map((o) => (
                  <li key={o.id}>
                    {formatDate(o.eventDate)} {o.deliveryTime} · {o.menuName} · {o.peopleCount} personas ·{' '}
                    {servingOf(o)?.name || 'solo la comida'} · {o.userName || o.userEmail}
                  </li>
                ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
