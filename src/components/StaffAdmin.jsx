import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Pencil, Trash2, Printer, Phone, MessageCircle, Truck } from 'lucide-react';
import { listStaff, createStaff, updateStaff, deleteStaff, listAssignments, getCostSettings } from '../api/backend';
import { formatLongDate, orderCode } from '../utils/format';
import { serviceLabel } from '../shared/pricing';
import { STAFF_ROLES, staffRoleLabel, staffSchedule, quickRanges, contactLinks } from '../shared/operations';
import DateRangePicker from './DateRangePicker';

const box = 'p-2 rounded-lg border border-secondary bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground';
const EMPTY = { name: '', phone: '', role: 'waiter', active: true };

/** Los servicios de una persona (en pantalla y en su hoja impresa). */
function PersonSchedule({ entry }) {
  const { staff: s, services } = entry;
  const links = contactLinks({ contactPhone: s.phone });
  return (
    <article className="rounded-lg border border-secondary p-4 space-y-2 bg-background break-inside-avoid" aria-label={`Servicios de ${s.name}`}>
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-bold flex-1">
          {s.name} <span className="text-sm font-normal text-muted">· {staffRoleLabel(s.role)}</span>
        </h3>
        {s.phone && (
          <span className="text-sm flex items-center gap-2">
            <Phone className="w-4 h-4 text-primary" aria-hidden="true" /> {s.phone}
            {links.whatsapp && (
              <a href={links.whatsapp} target="_blank" rel="noreferrer" className="text-primary underline flex items-center gap-1 print:hidden">
                <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
              </a>
            )}
          </span>
        )}
      </header>
      <ul className="divide-y divide-secondary text-sm">
        {services.map(({ order: o, leave }) => (
          <li key={o.id} className="py-2 grid sm:grid-cols-[11rem_1fr] gap-1">
            <div>
              <p className="font-semibold first-letter:uppercase">{formatLongDate(o.eventDate)}</p>
              <p>
                Entrega <strong>{o.deliveryTime}</strong>
                {leave && (
                  <span className="ml-2 inline-flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5" aria-hidden="true" /> salir {leave.time}
                  </span>
                )}
              </p>
            </div>
            <div>
              <p>
                {serviceLabel(o.serviceType)} · {o.menuName} · {o.peopleCount} personas · {orderCode(o.id)}
              </p>
              <p className="text-muted">{o.address}</p>
              {o.notes && <p className="text-xs">Indicaciones: {o.notes}</p>}
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

/** Panel → Personal: tu equipo y los servicios de cada uno. */
export default function StaffAdmin({ orders }) {
  const [staff, setStaff] = useState([]);
  const [assignments, setAssignments] = useState({});
  const [setupMinutes, setSetupMinutes] = useState(30);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState(() => {
    const r = quickRanges().find((x) => x.id === 'next7');
    return { from: r.from, to: r.to };
  });
  const [printing, setPrinting] = useState(null);

  useEffect(() => {
    Promise.all([listStaff(), listAssignments(), getCostSettings()])
      .then(([s, a, c]) => {
        setStaff(s);
        setAssignments(a);
        setSetupMinutes(c.setupMinutes);
      })
      .catch((err) => toast.error(err.message || 'No se pudo cargar el personal'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!printing) return undefined;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const schedule = useMemo(
    () => staffSchedule({ orders, staff, assignments, ...range, setupMinutes }),
    [orders, staff, assignments, range, setupMinutes]
  );

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        const s = await updateStaff(editingId, form);
        setStaff((list) => list.map((x) => (x.id === s.id ? s : x)));
        toast.success('Persona actualizada');
      } else {
        const s = await createStaff(form);
        setStaff((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name, 'es')));
        toast.success('Persona agregada');
      }
      setForm(EMPTY);
      setEditingId(null);
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (s) => {
    if (!window.confirm(`¿Quitar a ${s.name} del equipo? También se quita de los servicios asignados.`)) return;
    try {
      await deleteStaff(s.id);
      setStaff((list) => list.filter((x) => x.id !== s.id));
      setAssignments((a) => Object.fromEntries(Object.entries(a).map(([o, ids]) => [o, ids.filter((id) => id !== s.id)])));
      toast.success('Persona quitada');
    } catch (err) {
      toast.error(err.message || 'No se pudo quitar');
    }
  };

  const services = (id) => Object.values(assignments).filter((ids) => ids.includes(id)).length;

  return (
    <>
      <div className={`max-w-5xl mx-auto space-y-8 animate-fade-in ${printing ? 'print:hidden' : ''}`} aria-label="Personal">
        <section className="space-y-4">
          <h2 className="text-2xl font-headline font-bold">Tu equipo</h2>
          <form onSubmit={submit} className="grid sm:grid-cols-[1fr_12rem_10rem_auto] gap-3 items-end text-sm rounded-lg shadow-md p-4">
            <label>
              Nombre
              <input id="staffName" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${box} w-full`} />
            </label>
            <label>
              Teléfono
              <input id="staffPhone" type="tel" maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={`${box} w-full`} placeholder="+56 9 1234 5678" />
            </label>
            <label>
              Función
              <select id="staffRole" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={`${box} w-full`}>
                {STAFF_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary font-semibold flex items-center gap-1">
                <Plus className="w-4 h-4" aria-hidden="true" /> {editingId ? 'Guardar' : 'Agregar'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setForm(EMPTY);
                    setEditingId(null);
                  }}
                  className="px-3 py-2 rounded-lg border border-secondary"
                >
                  Cancelar
                </button>
              )}
            </div>
            {editingId && (
              <label className="flex items-center gap-2 sm:col-span-4">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
                Disponible para asignar (desmárcalo si ya no trabaja contigo)
              </label>
            )}
          </form>

          {loading ? (
            <p className="text-center italic">Cargando…</p>
          ) : staff.length === 0 ? (
            <p className="text-center italic py-4">
              Agrega a tus garzones, choferes y ayudantes. Después los asignas a cada servicio desde la Agenda.
            </p>
          ) : (
            <ul className="grid sm:grid-cols-2 gap-3">
              {staff.map((s) => (
                <li key={s.id} className={`rounded-lg shadow-md p-3 flex items-center gap-3 ${s.active ? '' : 'opacity-60'}`}>
                  <div className="flex-1">
                    <p className="font-semibold">
                      {s.name} <span className="text-sm font-normal text-muted">· {staffRoleLabel(s.role)}</span>
                      {!s.active && <span className="text-xs text-muted"> (no disponible)</span>}
                    </p>
                    <p className="text-sm text-muted">
                      {s.phone || 'sin teléfono'} · {services(s.id)} {services(s.id) === 1 ? 'servicio asignado' : 'servicios asignados'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setForm({ name: s.name, phone: s.phone, role: s.role, active: s.active });
                      setEditingId(s.id);
                    }}
                    className="p-2 rounded-lg border border-secondary"
                    aria-label={`Editar a ${s.name}`}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => remove(s)} className="p-2 rounded-lg border border-red-200 text-red-700" aria-label={`Quitar a ${s.name}`}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-headline font-bold flex-1">Servicios de cada uno</h2>
            {schedule.length > 0 && (
              <button type="button" onClick={() => setPrinting(schedule)} className="px-3 py-1.5 rounded-lg border border-secondary text-sm flex items-center gap-1">
                <Printer className="w-4 h-4" aria-hidden="true" /> Imprimir hojas de todos
              </button>
            )}
          </div>
          <DateRangePicker value={range} onChange={setRange} />
          {schedule.length === 0 ? (
            <p className="text-center italic py-4">Nadie tiene servicios asignados en estas fechas. Asígnalos desde la Agenda.</p>
          ) : (
            schedule.map((entry) => (
              <div key={entry.staff.id} className="space-y-1">
                <PersonSchedule entry={entry} />
                <div className="text-right">
                  <button type="button" onClick={() => setPrinting([entry])} className="text-sm text-primary underline">
                    Imprimir hoja de {entry.staff.name}
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      {printing && (
        <div className="hidden print:block space-y-6" aria-hidden="true">
          {printing.map((entry) => (
            <div key={entry.staff.id} className="break-after-page">
              <h1 className="text-xl font-bold mb-2">Tus servicios</h1>
              <PersonSchedule entry={entry} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
