import { Check } from 'lucide-react';
import { getStatusText } from '../constants/orderStatus';

const STEPS = ['Pending', 'Confirmed', 'InProgress', 'Shipped', 'Delivered'];

/** Línea de avance del pedido: Pendiente → Confirmado → En preparación → En camino → Entregado. */
function OrderProgress({ status }) {
  if (status === 'Cancelled') {
    return <p className="rounded-md bg-danger-soft px-3 py-2 text-sm font-medium text-danger">Pedido cancelado</p>;
  }
  const current = Math.max(0, STEPS.indexOf(status));
  return (
    <ol className="flex items-start" aria-label={`Estado: ${getStatusText(status)}`}>
      {STEPS.map((step, i) => {
        const done = i <= current;
        return (
          <li key={step} className="flex-1 flex flex-col items-center text-center relative">
            {i > 0 && (
              <span
                className={`absolute top-3 right-1/2 w-full h-0.5 ${i <= current ? 'bg-accent-ink' : 'bg-secondary'}`}
                aria-hidden="true"
              />
            )}
            <span
              className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                done ? 'bg-accent-ink text-white' : 'bg-secondary text-muted'
              } ${i === current ? 'ring-4 ring-accent/25' : ''}`}
              aria-current={i === current ? 'step' : undefined}
            >
              {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className={`mt-1 text-[11px] leading-tight ${i === current ? 'font-semibold text-foreground' : 'text-muted'}`}>
              {getStatusText(step)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default OrderProgress;
