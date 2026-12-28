import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Trash2, AlertTriangle } from 'lucide-react';
import { listIngredients, listRecipes, getCostSettings, listExpenses, createExpense, deleteExpense } from '../api/backend';
import { formatPrice, formatDate, orderCode, toLocalDateString } from '../utils/format';
import { getStatusText } from '../constants/orderStatus';
import { finances, quickRanges } from '../shared/operations';
import DateRangePicker from './DateRangePicker';

const field = 'input';
const pct = (x) => `${Math.round(x * 100)}%`;

/** Panel → Finanzas: lo vendido, lo que costó y lo que queda realmente. */
export default function FinanceAdmin({ orders, onGoToCosts }) {
  const [range, setRange] = useState(() => {
    const r = quickRanges().find((x) => x.id === 'month');
    return { from: r.from, to: r.to };
  });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [newExp, setNewExp] = useState({ spentOn: toLocalDateString(), description: '', amount: '' });

  useEffect(() => {
    Promise.all([listIngredients(), listRecipes(), getCostSettings(), listExpenses()])
      .then(([ingredients, recipes, c, expenses]) => setData({ ingredients, recipes, waiterCost: c.waiterCost, expenses }))
      .catch((e) => setError(e.message));
  }, []);

  const f = useMemo(() => (data ? finances({ orders, ...data, ...range }) : null), [orders, data, range]);

  if (error) return <p className="text-center text-danger">No se pudieron calcular las finanzas: {error}</p>;
  if (!f) return <p className="text-center text-muted animate-pulse">Calculando…</p>;

  const addExpense = async (e) => {
    e.preventDefault();
    if (!newExp.description.trim()) return toast.error('Describe el gasto');
    if (!(Number(newExp.amount) > 0)) return toast.error('Escribe el monto');
    try {
      const exp = await createExpense({ ...newExp, amount: Number(newExp.amount) });
      setData({ ...data, expenses: [exp, ...data.expenses] });
      setNewExp({ ...newExp, description: '', amount: '' });
      toast.success('Gasto registrado');
    } catch (err) {
      toast.error(err.message);
    }
  };
  const removeExpense = async (exp) => {
    if (!window.confirm(`¿Eliminar el gasto "${exp.description}"?`)) return;
    try {
      await deleteExpense(exp.id);
      setData({ ...data, expenses: data.expenses.filter((x) => x.id !== exp.id) });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const cards = [
    ['Vendido', f.revenue, `${f.rows.length} pedidos`],
    ['Cobrado', f.collected, f.revenue ? `falta cobrar ${formatPrice(f.revenue - f.collected)}` : ''],
    ['Ingredientes', -f.ingredientCost, f.revenue ? pct(f.ingredientCost / f.revenue) + ' de lo vendido' : ''],
    ['Garzones', -f.waitersCost, data.waiterCost ? `${formatPrice(data.waiterCost)} c/u` : 'Configura cuánto les pagas'],
    ['Otros gastos', -f.otherCost, `${f.expenses.length} registrados`],
    ...(f.lossCharges ? [['Cobros por pérdidas', f.lossCharges, 'vajilla o manteles que no volvieron']] : []),
    ...(f.cancellationsKept ? [['Retenido por cancelaciones', f.cancellationsKept, 'lo pagado que no se devuelve']] : []),
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in" aria-label="Finanzas">
      <DateRangePicker value={range} onChange={setRange} />

      <section
        className={`rounded-lg p-6 text-center border-2 ${f.profit >= 0 ? 'border-success/30 bg-success-soft text-success' : 'border-danger/30 bg-danger-soft text-danger'}`}
        aria-label="Te queda"
      >
        <p className="text-sm font-semibold uppercase tracking-wide">Te queda realmente</p>
        <p className="text-4xl font-bold my-1">{formatPrice(f.profit)}</p>
        <p className="text-sm">
          {f.revenue ? `${pct(f.margin)} de lo vendido` : 'Sin ventas en estas fechas'} · ventas menos ingredientes, garzones y otros gastos
        </p>
      </section>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {cards.map(([label, amount, hint]) => (
          <div key={label} className="card p-3">
            <p className="text-sm text-muted">{label}</p>
            <p className={`text-lg font-bold ${amount < 0 ? 'text-danger' : ''}`}>
              {amount < 0 ? '−' : ''}
              {formatPrice(Math.abs(amount))}
            </p>
            <p className="text-xs text-muted">{hint}</p>
          </div>
        ))}
      </div>

      {f.refundsPending > 0 && (
        <p className="notice-warning text-sm" role="status">
          Tienes devoluciones pendientes por {formatPrice(f.refundsPending)} de pedidos cancelados. Cuando las hagas, márcalas
          en Pedidos.
        </p>
      )}

      {(f.missingRecipes.length > 0 || !data.waiterCost) && (
        <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-warning text-sm space-y-1" role="alert">
          <p className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Para que el cálculo sea exacto:</p>
          <ul className="list-disc ml-6">
            {f.missingRecipes.length > 0 && <li>Agrega la receta de: {f.missingRecipes.join(', ')} (hoy cuentan como costo $0).</li>}
            {!data.waiterCost && <li>Anota cuánto le pagas a cada garzón.</li>}
          </ul>
          {onGoToCosts && <button type="button" onClick={onGoToCosts} className="underline font-semibold">Ir a Recetas y costos</button>}
        </div>
      )}

      <section className="card p-6" aria-labelledby="per-order">
        <h2 id="per-order" className="title-card mb-1">Ganancia por pedido</h2>
        <p className="text-xs text-muted mb-3">Costos estimados con los precios actuales de tus ingredientes. Los pedidos cancelados no cuentan (lo que retienes de ellos va arriba).</p>
        {f.rows.length === 0 ? (
          <p className="text-sm italic">No hay pedidos en estas fechas.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-2 font-medium">Pedido</th>
                  <th className="py-1 pr-2 font-medium text-right">Vendido</th>
                  <th className="py-1 pr-2 font-medium text-right">Ingredientes</th>
                  <th className="py-1 pr-2 font-medium text-right">Garzones</th>
                  <th className="py-1 pr-2 font-medium text-right">Queda</th>
                </tr>
              </thead>
              <tbody>
                {f.rows.map(({ order: o, cost, profit, margin }) => (
                  <tr key={o.id} className="border-t border-line/50 align-top">
                    <td className="py-2 pr-2">
                      <span className="font-medium">{o.menuName}</span> · {o.peopleCount} pers.
                      <span className="block text-xs text-muted">
                        {orderCode(o.id)} · {formatDate(o.eventDate)} · {o.userName || o.userEmail} · {getStatusText(o.status)}
                      </span>
                      {cost.withoutRecipe.length > 0 && <span className="block text-xs text-warning">Sin receta: {cost.withoutRecipe.join(', ')}</span>}
                    </td>
                    <td className="py-2 pr-2 text-right">{formatPrice(o.total)}</td>
                    <td className="py-2 pr-2 text-right">{formatPrice(cost.ingredients)}</td>
                    <td className="py-2 pr-2 text-right">{formatPrice(cost.waiters)}</td>
                    <td className={`py-2 pr-2 text-right font-semibold ${profit < 0 ? 'text-danger' : 'text-success'}`}>
                      {formatPrice(profit)}
                      <span className="block text-xs font-normal">{pct(margin)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card p-6 space-y-3" aria-labelledby="exp-title">
        <div>
          <h2 id="exp-title" className="title-card">Otros gastos</h2>
          <p className="text-xs text-muted">Gas, transporte, envases, arriendo… Se restan en las fechas en que los anotes.</p>
        </div>
        <form onSubmit={addExpense} className="grid sm:grid-cols-[auto_2fr_1fr_auto] gap-2 items-end" aria-label="Nuevo gasto">
          <label className="text-sm">
            Fecha
            <input type="date" value={newExp.spentOn} onChange={(e) => setNewExp({ ...newExp, spentOn: e.target.value })} className={field} required />
          </label>
          <label className="text-sm">
            Descripción
            <input value={newExp.description} onChange={(e) => setNewExp({ ...newExp, description: e.target.value })} placeholder="Ej: Gas licuado" className={field} maxLength={120} />
          </label>
          <label className="text-sm">
            Monto
            <input type="number" min="1" inputMode="numeric" value={newExp.amount} onChange={(e) => setNewExp({ ...newExp, amount: e.target.value })} placeholder="25000" className={field} />
          </label>
          <button type="submit" className="btn-primary">
            <Plus className="w-4 h-4" /> Agregar gasto
          </button>
        </form>
        {f.expenses.length === 0 ? (
          <p className="text-sm italic">Sin gastos en estas fechas.</p>
        ) : (
          <ul className="text-sm divide-y divide-secondary/50">
            {f.expenses.map((e) => (
              <li key={e.id} className="flex items-center gap-2 py-2">
                <span className="w-24 text-muted">{formatDate(e.spentOn)}</span>
                <span className="flex-1">{e.description}</span>
                <span className="font-semibold">{formatPrice(e.amount)}</span>
                <button type="button" onClick={() => removeExpense(e)} className="p-1.5 rounded hover:bg-danger-soft text-danger" aria-label={`Eliminar gasto ${e.description}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
