import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { getCancellationPolicy, saveCancellationPolicy } from '../api/backend';
import { normalizePolicy, policyErrors } from '../shared/cancellation';
import { PolicyList, setCachedPolicy } from './CancellationPolicy';

const toForm = (p) => ({ fullDays: String(p.fullDays), partialDays: String(p.partialDays), partialPercent: String(p.partialPercent) });

/** Admin: reglas de devolución al cancelar (Panel → Pagos). */
export default function CancellationPolicyAdmin() {
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getCancellationPolicy().then(
      (p) => {
        setSaved(p);
        setForm(toForm(p));
      },
      (e) => toast.error('No se pudo cargar la política de cancelación: ' + e.message)
    );
  }, []);

  if (!form) return null;
  const errors = policyErrors(form);
  const valid = Object.keys(errors).length === 0;
  const preview = valid ? normalizePolicy(form) : saved;
  const changed = JSON.stringify(toForm(saved)) !== JSON.stringify(form);

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) {
      toast.error('Revisa los datos marcados en rojo.');
      return;
    }
    setSaving(true);
    try {
      const p = await saveCancellationPolicy(form);
      setSaved(p);
      setForm(toForm(p));
      setCachedPolicy(p);
      toast.success('Política de cancelación guardada');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const num = (k, label, suffix, max) => (
    <label className="text-sm">
      {label}
      <span className="mt-1 flex items-center gap-2">
        <input
          type="number"
          min="0"
          max={max}
          inputMode="numeric"
          value={form[k]}
          onChange={(e) => setForm({ ...form, [k]: e.target.value })}
          aria-invalid={Boolean(errors[k])}
          className={`input w-24 ${errors[k] ? 'border-danger/60' : ''}`}
        />
        <span className="text-muted">{suffix}</span>
      </span>
      {errors[k] && <span className="block text-xs text-danger mt-1">{errors[k]}</span>}
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Política de cancelación" className="max-w-2xl mx-auto mt-6 card p-6 space-y-4 animate-fade-in" noValidate>
      <div>
        <h2 className="title-card text-xl">Política de cancelación</h2>
        <p className="text-sm text-muted mt-1">
          Tus clientes la ven antes de confirmar, en Contacto y en Mis pedidos. Cuando canceles un pedido, el panel te
          calcula cuánto devolver.
        </p>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        {num('fullDays', 'Devolver todo si cancela con', 'días o más', 60)}
        {num('partialDays', 'Devolver una parte desde', 'días antes', 60)}
        {num('partialPercent', 'Parte a devolver', '% de lo pagado', 100)}
      </div>
      <div className="rounded-lg bg-secondary p-4 text-sm">
        <p className="font-semibold mb-2">Así la verán tus clientes:</p>
        <PolicyList policy={preview} />
      </div>
      <div className="text-center">
        <button type="submit" disabled={saving || !changed} className="btn-primary">
          {saving ? 'Guardando…' : 'Guardar política'}
        </button>
      </div>
    </form>
  );
}
