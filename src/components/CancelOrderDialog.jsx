import { useEffect, useRef, useState } from 'react';
import { formatPrice, orderCode } from '../utils/format';
import { refundFor } from '../shared/cancellation';

/**
 * Admin: confirmar la cancelación de un pedido. Pregunta quién cancela y propone
 * la devolución según la política (si cancelamos nosotros, todo lo pagado).
 */
export default function CancelOrderDialog({ order, policy, onClose, onConfirm }) {
  const [by, setBy] = useState('customer');
  const r = refundFor(order, policy, new Date());
  const [amount, setAmount] = useState(String(r.refund));
  const [saving, setSaving] = useState(false);
  const first = useRef(null);

  const choose = (who) => {
    setBy(who);
    setAmount(String(who === 'business' ? r.paid : r.refund));
  };
  useEffect(() => {
    first.current?.focus();
    const onKey = (e) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const value = Math.round(Number(amount));
  const invalid = !(amount.trim() !== '' && value >= 0 && value <= r.paid);
  const daysText = r.days > 0 ? `faltan ${r.days} ${r.days === 1 ? 'día' : 'días'}` : r.days === 0 ? 'es hoy' : 'la fecha ya pasó';

  const submit = async (e) => {
    e.preventDefault();
    if (invalid) return;
    setSaving(true);
    try {
      await onConfirm({ cancelledBy: by, refundAmount: r.paid > 0 ? value : 0 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-foreground/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
      <form onSubmit={submit} className="card p-6 max-w-md w-full shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
        <h3 id="cancel-title" className="title-card">
          ¿Cancelar el pedido {orderCode(order.id)}?
        </h3>
        <p className="text-sm text-muted">
          Se libera el horario y vuelve el stock de los extras. Un pedido cancelado no se puede reabrir.
        </p>

        <fieldset className="space-y-2 min-w-0">
          <legend className="text-sm font-semibold mb-1">¿Quién cancela?</legend>
          <label className="flex items-start gap-2 text-sm">
            <input ref={first} type="radio" name="cancel-by" checked={by === 'customer'} onChange={() => choose('customer')} className="mt-1" />
            <span>El cliente</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="cancel-by" checked={by === 'business'} onChange={() => choose('business')} className="mt-1" />
            <span>Nosotros (se devuelve todo lo pagado)</span>
          </label>
        </fieldset>

        {r.paid > 0 ? (
          <div className="rounded-lg bg-secondary p-3 text-sm space-y-2">
            <p>
              Pagó {formatPrice(r.paid)}.{' '}
              {by === 'business'
                ? 'Como cancelan ustedes, devuelves todo.'
                : `Para el evento ${daysText}: según tu política devuelves el ${r.percent}%.`}
            </p>
            <label className="block">
              <span className="font-semibold">A devolver</span>
              <input
                type="number"
                min="0"
                max={r.paid}
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={invalid}
                className={`input mt-1 w-40 ${invalid ? 'border-danger/60' : ''}`}
              />
              {invalid && <span className="block text-xs text-danger mt-1">Entre $0 y {formatPrice(r.paid)}.</span>}
            </label>
          </div>
        ) : (
          <p className="text-sm">No ha pagado nada, así que no hay devolución.</p>
        )}

        <div className="flex gap-3">
          <button type="submit" disabled={saving || invalid} className="btn-danger flex-1">
            {saving ? 'Cancelando…' : 'Cancelar pedido'}
          </button>
          <button type="button" onClick={onClose} disabled={saving} className="btn-secondary flex-1">
            Volver
          </button>
        </div>
      </form>
    </div>
  );
}
