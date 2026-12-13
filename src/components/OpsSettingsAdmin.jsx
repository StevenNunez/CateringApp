import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { getOpsSettings, saveOpsSettings } from '../api/backend';
import { formatPrice } from '../utils/format';

const CAPACITY = [
  ['maxPeoplePerSlot', 'Personas por horario', 'Máximo de personas sumando todos los pedidos de un mismo horario.'],
  ['maxPeoplePerDay', 'Personas por día', 'Máximo de personas que la cocina puede atender en un día.'],
  ['maxOrdersPerSlot', 'Pedidos por horario', 'Cuántos pedidos distintos se pueden entregar a la misma hora.'],
];

const WAITERS = [
  ['waitersAvailable', 'Garzones disponibles por día', 'Cuántos garzones puedes enviar en total en un mismo día.'],
  ['peoplePerWaiter', 'Personas por garzón', 'Se usa para sugerir cuántos garzones pedir.'],
  ['waiterPrice', 'Precio por garzón (CLP)', 'Valor por garzón por evento. Se suma al total del pedido.'],
];

/** Admin: cupos de la cocina y valores de los garzones. */
export default function OpsSettingsAdmin() {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getOpsSettings().then(setForm, (e) => toast.error('No se pudieron cargar los valores: ' + e.message));
  }, []);

  if (!form) return <p className="text-center text-muted animate-pulse">Cargando valores…</p>;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)]));
    if (Object.values(values).some((v) => !Number.isInteger(v) || v < 0)) {
      toast.error('Usa solo números enteros');
      return;
    }
    setSaving(true);
    try {
      setForm(await saveOpsSettings(values));
      toast.success('Valores guardados');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const field = ([k, label, help]) => (
    <label key={k} className="text-sm block">
      {label}
      <input
        type="number"
        min={k === 'waitersAvailable' || k === 'waiterPrice' ? 0 : 1}
        step={k === 'waiterPrice' ? 1000 : 1}
        value={form[k]}
        onChange={set(k)}
        required
        className="mt-1 w-full p-2 border border-secondary rounded-lg bg-background"
        aria-label={label}
      />
      <span className="block text-xs text-muted mt-1">{help}</span>
    </label>
  );

  return (
    <form onSubmit={submit} aria-label="Cupos y garzones" className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <section className="rounded-lg shadow-md p-6 space-y-3">
        <h2 className="text-xl font-headline font-bold">Capacidad de la cocina</h2>
        <p className="text-sm text-muted">
          Los horarios se llenan por personas, no solo por pedidos. Si un pedido no cabe, el cliente ve el horario como
          lleno y puede elegir otro o escribirte.
        </p>
        <div className="grid sm:grid-cols-3 gap-4">{CAPACITY.map(field)}</div>
      </section>

      <section className="rounded-lg shadow-md p-6 space-y-3">
        <h2 className="text-xl font-headline font-bold">Garzones</h2>
        <p className="text-sm text-muted">
          El cliente puede agregar garzones al pedir. Con estos valores, un evento de 40 personas sugiere{' '}
          {Math.ceil(40 / Math.max(Number(form.peoplePerWaiter) || 1, 1))} garzones por{' '}
          {formatPrice(Math.ceil(40 / Math.max(Number(form.peoplePerWaiter) || 1, 1)) * (Number(form.waiterPrice) || 0))}.
          Pon 0 garzones disponibles para no ofrecerlos.
        </p>
        <div className="grid sm:grid-cols-3 gap-4">{WAITERS.map(field)}</div>
      </section>

      <div className="text-center">
        <button type="submit" disabled={saving} className="px-6 py-3 rounded-lg bg-primary font-semibold shadow-md disabled:opacity-60">
          {saving ? 'Guardando…' : 'Guardar valores'}
        </button>
      </div>
    </form>
  );
}
