import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { getPaymentSettings, savePaymentSettings } from '../api/backend';

const FIELDS = [
  ['bankName', 'Banco', 'Ej: Banco de Chile'],
  ['accountType', 'Tipo de cuenta', 'Ej: Cuenta corriente'],
  ['accountNumber', 'Número de cuenta', ''],
  ['holderName', 'Titular', 'Nombre o razón social'],
  ['holderRut', 'RUT del titular', 'Ej: 76.123.456-7'],
  ['transferEmail', 'Correo para comprobantes', 'Ej: pagos@tuempresa.cl'],
];

/** Admin: datos para transferencias y activación de Mercado Pago. */
export default function PaymentSettingsAdmin() {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getPaymentSettings().then(setForm, (e) => toast.error('No se pudieron cargar los datos de pago: ' + e.message));
  }, []);

  if (!form) return <p className="text-center text-muted animate-pulse">Cargando datos de pago…</p>;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      setForm(await savePaymentSettings(form));
      toast.success('Datos de pago guardados');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} aria-label="Datos de pago" className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <section className="rounded-lg shadow-md p-6 space-y-3">
        <h2 className="text-xl font-headline font-bold">Mercado Pago</h2>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={form.mercadopagoEnabled} onChange={set('mercadopagoEnabled')} className="mt-1" />
          <span>
            Aceptar pagos con Mercado Pago
            <span className="block text-sm text-muted">
              El cliente paga el abono o el total desde “Mis pedidos” y el pago se registra solo. Requiere el Access Token
              de Mercado Pago guardado en Supabase (secreto MP_ACCESS_TOKEN de la función “payments”).
            </span>
          </span>
        </label>
      </section>

      <section className="rounded-lg shadow-md p-6 space-y-3">
        <h2 className="text-xl font-headline font-bold">Transferencia bancaria</h2>
        <p className="text-sm text-muted">
          Estos datos los ven los clientes en sus pedidos. Cuando un cliente avise que transfirió te llegará un correo;
          revisa tu cuenta y registra el pago en Pedidos. Deja en blanco el banco para no ofrecer transferencia.
        </p>
        <div className="grid sm:grid-cols-2 gap-3">
          {FIELDS.map(([k, label, ph]) => (
            <label key={k} className="text-sm">
              {label}
              <input
                value={form[k]}
                onChange={set(k)}
                placeholder={ph}
                className="mt-1 w-full p-2 border border-secondary rounded-lg bg-background"
              />
            </label>
          ))}
        </div>
      </section>

      <div className="text-center">
        <button type="submit" disabled={saving} className="px-6 py-3 rounded-lg bg-primary font-semibold shadow-md disabled:opacity-60">
          {saving ? 'Guardando…' : 'Guardar datos de pago'}
        </button>
      </div>
    </form>
  );
}
