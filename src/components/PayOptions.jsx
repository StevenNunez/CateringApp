import { useState } from 'react';
import { toast } from 'react-toastify';
import { CreditCard, Landmark, Copy } from 'lucide-react';
import { payWithMercadoPago, reportTransfer } from '../api/backend';
import { amountDue, DEPOSIT_PERCENT } from '../shared/pricing';
import { formatPrice } from '../utils/format';

import { hasBankData } from '../shared/payments';

/**
 * Formas de pago de un pedido para el cliente: Mercado Pago (si está activo) y
 * transferencia bancaria (si el admin cargó los datos).
 */
export default function PayOptions({ order, settings, onPaid }) {
  const [busy, setBusy] = useState(null);
  const [openBank, setShowBank] = useState(null); // null: abierto si es la única opción
  const due = amountDue(order, 'due');
  const all = amountDue(order, 'all');
  if (!settings || all <= 0 || order.status === 'Cancelled') return null;
  const mpOn = settings.mercadopagoEnabled;
  const bankOn = hasBankData(settings);
  if (!mpOn && !bankOn) return null;
  const isDeposit = due < all;
  const showBank = openBank ?? !mpOn;

  const payMp = async (mode) => {
    setBusy(mode);
    try {
      const res = await payWithMercadoPago(order.id, mode);
      if (res?.url) {
        window.location.assign(res.url);
        return;
      }
      toast.success(`Pago de ${formatPrice(res.amount)} aprobado (simulado en el demo).`);
      onPaid?.();
    } catch (e) {
      toast.error(e.message);
    }
    setBusy(null);
  };

  const report = async () => {
    setBusy('transfer');
    try {
      await reportTransfer(order.id);
      toast.success('¡Gracias! Avisamos que transferiste; lo confirmaremos al revisar la cuenta.');
      onPaid?.();
    } catch (e) {
      toast.error(e.message);
    }
    setBusy(null);
  };

  const copy = (text) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.info('Copiado'),
      () => {}
    );
  };

  const bankRows = [
    ['Banco', settings.bankName],
    ['Tipo de cuenta', settings.accountType],
    ['Número de cuenta', settings.accountNumber],
    ['Titular', settings.holderName],
    ['RUT', settings.holderRut],
    ['Correo', settings.transferEmail],
  ].filter(([, v]) => v);

  return (
    <div className="mt-3 space-y-2" aria-label="Formas de pago">
      <p className="text-xs font-semibold text-foreground">
        {isDeposit ? `Paga el abono del ${DEPOSIT_PERCENT}%: ${formatPrice(due)}` : `Por pagar: ${formatPrice(all)}`}
      </p>
      {mpOn && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => payMp('due')}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-sky-600 text-white font-semibold hover:bg-sky-700 disabled:opacity-60"
          >
            <CreditCard className="w-4 h-4" />
            {busy === 'due' ? 'Abriendo…' : `Pagar ${formatPrice(due)} con Mercado Pago`}
          </button>
          {isDeposit && (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => payMp('all')}
              className="px-3 py-2 rounded-lg border border-sky-600 text-sky-800 font-semibold hover:bg-sky-50 disabled:opacity-60"
            >
              {busy === 'all' ? 'Abriendo…' : `Pagar todo (${formatPrice(all)})`}
            </button>
          )}
        </div>
      )}
      {bankOn && (
        <div>
          <button
            type="button"
            onClick={() => setShowBank(!showBank)}
            aria-expanded={showBank}
            className="inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-2"
          >
            <Landmark className="w-4 h-4" /> Pagar por transferencia
          </button>
          {showBank && (
            <div className="mt-2 rounded-lg bg-white/70 border border-secondary p-3 text-foreground" aria-label="Datos para transferir">
              <dl className="grid grid-cols-[auto_1fr_auto] gap-x-2 gap-y-1 text-sm">
                {bankRows.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted">{k}</dt>
                    <dd className="font-medium break-all">{v}</dd>
                    <button type="button" onClick={() => copy(v)} aria-label={`Copiar ${k}`} className="text-muted hover:text-foreground">
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs">
                Transfiere {formatPrice(due)}
                {isDeposit ? ` (abono) o ${formatPrice(all)} (todo)` : ''} e indica el pedido en el comentario.
              </p>
              {order.transferReportedAt ? (
                <p className="mt-2 text-xs font-semibold" role="status">
                  Avisaste tu transferencia. La confirmaremos al revisar la cuenta.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={report}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-primary text-foreground font-semibold disabled:opacity-60"
                >
                  {busy === 'transfer' ? 'Enviando…' : 'Ya transferí'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
