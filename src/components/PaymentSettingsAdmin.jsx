import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getPaymentSettings, savePaymentSettings } from '../api/backend';
import { ACCOUNT_TYPES, hasBankData, paymentSetupIssues } from '../shared/payments';

const field = 'mt-1 w-full p-2 border rounded-lg bg-background';
const looksLikeNumber = (v) => /^[\d\s.-]{5,}$/.test(String(v || '').trim());
/** RUT chileno: 12.345.678-9 o 12345678-K (se valida el dígito verificador). */
export function validRut(rut) {
  const clean = String(rut || '').replace(/[.\s]/g, '').toUpperCase();
  const m = clean.match(/^(\d{7,8})-?([\dK])$/);
  if (!m) return false;
  let sum = 0;
  let mul = 2;
  for (const d of m[1].split('').reverse()) {
    sum += Number(d) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const dv = 11 - (sum % 11);
  return m[2] === (dv === 11 ? '0' : dv === 10 ? 'K' : String(dv));
}

/** Errores del formulario: si hay algún dato bancario, se piden los esenciales. */
function validate(f) {
  const e = {};
  if (!hasBankData(f)) return e;
  if (!f.bankName.trim()) e.bankName = 'Indica el banco.';
  if (!f.accountType.trim()) e.accountType = 'Elige el tipo de cuenta.';
  if (!f.accountNumber.trim()) e.accountNumber = 'Falta el número de cuenta.';
  else if (!/^[\d\s.-]{4,25}$/.test(f.accountNumber.trim())) e.accountNumber = 'Solo números (y guiones).';
  if (!f.holderName.trim()) e.holderName = 'Indica el titular.';
  if (!f.holderRut.trim()) e.holderRut = 'Falta el RUT del titular.';
  else if (!validRut(f.holderRut)) e.holderRut = 'RUT inválido. Ejemplo: 76.123.456-7';
  if (f.transferEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.transferEmail.trim())) e.transferEmail = 'Correo inválido.';
  return e;
}

/** Admin: datos para transferencias y activación de Mercado Pago. */
export default function PaymentSettingsAdmin({ onSaved }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    getPaymentSettings().then(setForm, (e) => toast.error('No se pudieron cargar los datos de pago: ' + e.message));
  }, []);

  if (!form) return <p className="text-center text-muted animate-pulse">Cargando datos de pago…</p>;

  const errors = validate(form);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const misplaced = form.accountType && !ACCOUNT_TYPES.includes(form.accountType) && looksLikeNumber(form.accountType);
  const issues = paymentSetupIssues(form);

  const submit = async (e) => {
    e.preventDefault();
    setTried(true);
    if (Object.keys(errors).length) {
      toast.error('Revisa los datos marcados en rojo.');
      return;
    }
    setSaving(true);
    try {
      const saved = await savePaymentSettings(form);
      setForm(saved);
      setTried(false);
      onSaved?.(saved);
      toast.success('Datos de pago guardados');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const input = (k, label, props = {}) => (
    <label className="text-sm">
      {label}
      <input
        value={form[k]}
        onChange={set(k)}
        aria-invalid={Boolean(tried && errors[k])}
        className={`${field} ${tried && errors[k] ? 'border-red-500' : 'border-secondary'}`}
        {...props}
      />
      {tried && errors[k] && <span className="block text-xs text-red-600 mt-1">{errors[k]}</span>}
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Datos de pago" className="max-w-2xl mx-auto space-y-6 animate-fade-in" noValidate>
      {issues.length > 0 ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900 text-sm" role="status">
          <p className="font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> Para que tus clientes puedan pagar solos, completa:
          </p>
          <ul className="list-disc ml-6 mt-1">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
          <p className="mt-1">Con una de las dos opciones lista, el cliente ya puede pagar.</p>
        </div>
      ) : (
        <p className="rounded-lg border border-green-300 bg-green-50 p-3 text-green-800 text-sm flex items-center gap-2" role="status">
          <CheckCircle2 className="w-4 h-4" /> Tus clientes pueden pagar con Mercado Pago y por transferencia.
        </p>
      )}

      <section className="rounded-lg shadow-md p-6 space-y-3">
        <h2 className="text-xl font-headline font-bold">Transferencia bancaria</h2>
        <p className="text-sm text-muted">
          Estos datos los ven tus clientes en sus pedidos y en el correo de confirmación. Cuando un cliente avise que
          transfirió, te llega un correo: revisa tu cuenta y registra el pago en Pedidos.
        </p>
        {misplaced && (
          <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-800">
            En “Tipo de cuenta” quedó <strong>{form.accountType}</strong>, que parece un número de cuenta.
            <button
              type="button"
              className="ml-2 underline font-semibold"
              onClick={() =>
                setForm({ ...form, accountNumber: form.accountNumber || form.accountType, accountType: 'Cuenta corriente' })
              }
            >
              Moverlo a “Número de cuenta”
            </button>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          {input('bankName', 'Banco', { placeholder: 'Ej: Banco de Chile' })}
          <label className="text-sm">
            Tipo de cuenta
            <select
              value={ACCOUNT_TYPES.includes(form.accountType) ? form.accountType : ''}
              onChange={set('accountType')}
              aria-invalid={Boolean(tried && errors.accountType)}
              className={`${field} ${tried && errors.accountType ? 'border-red-500' : 'border-secondary'}`}
            >
              <option value="">Elige el tipo</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            {tried && errors.accountType && <span className="block text-xs text-red-600 mt-1">{errors.accountType}</span>}
          </label>
          {input('accountNumber', 'Número de cuenta', { inputMode: 'numeric', placeholder: 'Ej: 00-123-45678-09' })}
          {input('holderName', 'Titular', { placeholder: 'Nombre o razón social' })}
          {input('holderRut', 'RUT del titular', { placeholder: 'Ej: 76.123.456-7' })}
          {input('transferEmail', 'Correo para comprobantes (opcional)', { type: 'email', placeholder: 'Ej: pagos@tuempresa.cl' })}
        </div>
      </section>

      <section className="rounded-lg shadow-md p-6 space-y-3">
        <h2 className="text-xl font-headline font-bold">Mercado Pago</h2>
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={form.mercadopagoEnabled} onChange={set('mercadopagoEnabled')} className="mt-1" />
          <span>
            Aceptar pagos con Mercado Pago
            <span className="block text-sm text-muted">
              El cliente paga el abono o el total desde “Mis pedidos” y el pago se registra solo. Actívalo solo después de
              guardar tu Access Token de Mercado Pago en Supabase (secreto MP_ACCESS_TOKEN de la función “payments”).
            </span>
          </span>
        </label>
      </section>

      <div className="text-center">
        <button type="submit" disabled={saving} className="px-6 py-3 rounded-lg bg-primary font-semibold shadow-md disabled:opacity-60">
          {saving ? 'Guardando…' : 'Guardar datos de pago'}
        </button>
      </div>
    </form>
  );
}
