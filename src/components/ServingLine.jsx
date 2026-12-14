import { UtensilsCrossed } from 'lucide-react';
import { servingOf } from '../shared/catalog';

/** "Cómo se sirve" de un pedido: la vajilla elegida o solo la comida. */
export default function ServingLine({ order, forAdmin = false }) {
  const s = servingOf(order);
  return (
    <p className="text-sm flex items-start gap-2 mb-3" aria-label="Cómo se sirve">
      <UtensilsCrossed className="w-4 h-4 mt-0.5 text-primary-ink shrink-0" aria-hidden="true" />
      <span>
        <strong>Cómo se sirve:</strong>{' '}
        {s
          ? `${s.name} para ${s.quantity} personas`
          : forAdmin
            ? 'solo la comida (el cliente pone platos, cubiertos y vasos)'
            : 'solo la comida (tú pones platos, cubiertos y vasos)'}
      </span>
    </p>
  );
}
