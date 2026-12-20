import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  Printer,
  Phone,
  MessageCircle,
  MapPin,
  AlertTriangle,
  Users,
  ConciergeBell,
  Wallet,
  Truck,
  PackageCheck,
  Settings,
  UserPlus,
} from 'lucide-react';
import { formatPrice, formatLongDate, orderCode, toLocalDateString } from '../utils/format';
import { waLink, reminderMessage } from '../shared/whatsapp';
import { getStatusText, getStatusColor } from '../constants/orderStatus';
import { serviceLabel } from '../shared/pricing';
import {
  agenda,
  serviceSheet,
  contactLinks,
  quickRanges,
  pendingPickups,
  staffRoleLabel,
} from '../shared/operations';
import { getCostSettings, saveCostSettings, listStaff, listAssignments, setOrderStaff, updateOrderService } from '../api/backend';
import DateRangePicker from './DateRangePicker';

const levelClass = {
  danger: 'bg-danger-soft text-danger border-danger/30',
  warn: 'bg-warning-soft text-warning border-warning/30',
  info: 'bg-info-soft text-info border-info/30',
};
const box = 'input';
const intOrNull = (v) => (v === '' || v == null ? null : Math.round(Number(v)));

/** Lista con casillas para marcar al cargar (se ve en pantalla y en la hoja impresa). */
function CheckList({ title, rows }) {
  if (!rows.length) return null;
  return (
    <div>
      <p className="font-semibold text-sm mb-1">{title}</p>
      <ul className="text-sm space-y-0.5">
        {rows.map(([label, qty]) => (
          <li key={label} className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 border border-foreground/60 rounded-sm shrink-0" aria-hidden="true" />
            <span className="flex-1">{label}</span>
            <strong className="tabular-nums">{qty}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Recordatorio por WhatsApp (mensaje escrito) para los servicios de mañana. */
function ReminderButton({ order }) {
  if (order.eventDate !== toLocalDateString(new Date(Date.now() + 86_400_000))) return null;
  if (['Cancelled', 'Delivered'].includes(order.status)) return null;
  const href = waLink(order.contactPhone, reminderMessage(order, window.location.origin));
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="btn btn-sm bg-success text-white hover:bg-success/90 mt-1 print:hidden"
    >
      <MessageCircle className="w-4 h-4" aria-hidden="true" /> Enviar recordatorio por WhatsApp
    </a>
  );
}

/** Llamar / WhatsApp / Cómo llegar. */
function ContactLines({ order: o }) {
  const links = contactLinks(o);
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1">
          <Phone className="w-4 h-4 text-primary-ink" aria-hidden="true" />
          {o.contactPhone || <em className="text-muted">sin teléfono</em>}
        </span>
        {links.tel && (
          <a href={links.tel} className="text-primary-ink underline print:hidden">
            Llamar
          </a>
        )}
        {links.whatsapp && (
          <a href={links.whatsapp} target="_blank" rel="noreferrer" className="text-primary-ink underline flex items-center gap-1 print:hidden">
            <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
          </a>
        )}
      </p>
      <p className="flex items-start gap-1">
        <MapPin className="w-4 h-4 mt-0.5 text-primary-ink shrink-0" aria-hidden="true" />
        <span>
          {o.address}{' '}
          {links.maps && (
            <a href={links.maps} target="_blank" rel="noreferrer" className="text-primary-ink underline print:hidden">
              Cómo llegar
            </a>
          )}
        </span>
      </p>
    </>
  );
}

/** Hora de salida y minutos de viaje (editable). */
function Departure({ service, setupMinutes, onTravel, printable }) {
  const { order: o, leave } = service;
  const [value, setValue] = useState(o.travelMinutes ?? '');
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(o.travelMinutes ?? ''), [o.travelMinutes]);

  const commit = async () => {
    const next = intOrNull(value);
    if (next === (o.travelMinutes ?? null)) return;
    setSaving(true);
    try {
      await onTravel(o, next);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg bg-secondary/40 p-3 text-sm space-y-1">
      <p className="flex items-center gap-1 font-semibold">
        <Truck className="w-4 h-4" aria-hidden="true" />
        {leave ? (
          <>
            Salir a las <span className="text-lg tabular-nums" data-testid="leave-at">{leave.time}</span>
            {leave.previousDay && ' (día anterior)'}
          </>
        ) : (
          'Hora de salida: anota el viaje'
        )}
      </p>
      {printable ? (
        <p className="text-xs">
          Viaje {o.travelMinutes ?? '—'} min + {setupMinutes} min para montar
        </p>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            commit();
          }}
        >
          <label htmlFor={`travel-${o.id}`}>Minutos de viaje</label>
          <input
            id={`travel-${o.id}`}
            type="number"
            min="0"
            max="600"
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={commit}
            className={`${box} w-20 py-1`}
          />
          <span className="text-muted">+ {setupMinutes} min para montar</span>
          {saving && <span className="text-muted">Guardando…</span>}
        </form>
      )}
    </div>
  );
}

/** Quién va a este servicio. */
function Team({ service, staff, onTeam, printable, onGoToStaff }) {
  const { order: o, team, missingWaiters } = service;
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState([]);
  const [saving, setSaving] = useState(false);
  const active = staff.filter((s) => s.active || team.some((t) => t.id === s.id));

  const save = async () => {
    setSaving(true);
    try {
      await onTeam(o.id, picked);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="text-sm">
      <p className="font-semibold mb-1 flex items-center gap-2">
        Equipo
        {missingWaiters > 0 && (
          <span className="text-xs font-normal text-warning">({missingWaiters === 1 ? 'falta 1 garzón' : `faltan ${missingWaiters} garzones`})</span>
        )}
      </p>
      {team.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {team.map((s) => (
            <li key={s.id} className="rounded-full border border-line px-2 py-0.5">
              {s.name} <span className="text-muted">· {staffRoleLabel(s.role)}</span>
              {printable && s.phone && <span className="text-muted"> · {s.phone}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted italic">{printable ? '________________________' : 'Nadie asignado todavía.'}</p>
      )}
      {!printable && !editing && (
        <button
          type="button"
          onClick={() => {
            setPicked(team.map((s) => s.id));
            setEditing(true);
          }}
          className="mt-2 text-primary-ink underline flex items-center gap-1"
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" /> Asignar equipo
        </button>
      )}
      {!printable && editing && (
        <fieldset className="mt-2 rounded-lg border border-line p-2 space-y-1">
          <legend className="px-1 text-xs text-muted">¿Quién va a este servicio?</legend>
          {active.length === 0 && (
            <p className="text-xs">
              Primero agrega a tu equipo en{' '}
              <button type="button" onClick={onGoToStaff} className="text-primary-ink underline">
                Personal
              </button>
              .
            </p>
          )}
          {active.map((s) => (
            <label key={s.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={picked.includes(s.id)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))}
              />
              {s.name} <span className="text-muted">· {staffRoleLabel(s.role)}</span>
            </label>
          ))}
          <div className="flex gap-2 pt-1">
            <button type="button" disabled={saving} onClick={save} className="btn-primary">
              {saving ? 'Guardando…' : 'Guardar equipo'}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="btn-secondary">
              Cancelar
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}

/** Todo lo que el equipo necesita para un servicio. */
function ServiceCard({ service, printable = false, setupMinutes, staff, onTravel, onTeam, onGoToStaff }) {
  const { order: o, alerts, toCollect } = service;
  const sheet = serviceSheet(o);
  return (
    <article
      className={`rounded-lg border border-line p-4 space-y-3 bg-background ${printable ? 'break-inside-avoid' : 'shadow-md'}`}
      aria-label={`Servicio ${orderCode(o.id)}`}
    >
      <header className="flex flex-wrap items-start gap-2">
        <div className="flex-1 min-w-[12rem]">
          <p className="text-2xl font-bold tabular-nums">{o.deliveryTime}</p>
          <p className="font-semibold">
            {serviceLabel(o.serviceType)} · {o.menuName} · {o.peopleCount} personas
          </p>
          <p className="text-xs text-muted">
            {orderCode(o.id)} · {formatLongDate(o.eventDate)}
          </p>
        </div>
        <span className={`px-2 py-1 rounded-full text-xs font-semibold ${getStatusColor(o.status)}`}>{getStatusText(o.status)}</span>
      </header>

      {alerts.length > 0 && (
        <ul className="flex flex-wrap gap-2 print:hidden" aria-label="Avisos">
          {alerts.map((a) => (
            <li key={a.text} className={`text-xs px-2 py-1 rounded-full border flex items-center gap-1 ${levelClass[a.level]}`}>
              <AlertTriangle className="w-3 h-3" aria-hidden="true" /> {a.text}
            </li>
          ))}
        </ul>
      )}

      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <div className="space-y-1">
          <p>
            <strong>{o.userName || 'Cliente'}</strong> <span className="text-muted">{o.userEmail}</span>
          </p>
          <ContactLines order={o} />
          <ReminderButton order={o} />
        </div>
        <div className="space-y-2">
          <div
            className={`rounded-lg p-3 ${toCollect > 0 ? 'bg-warning-soft border border-warning/30 text-warning' : 'bg-success-soft border border-success/30 text-success'}`}
          >
            <p className="flex items-center gap-1 font-semibold">
              <Wallet className="w-4 h-4" aria-hidden="true" />
              {toCollect > 0 ? `Cobrar en la entrega: ${formatPrice(toCollect)}` : 'Pagado completo'}
            </p>
            <p className="text-xs">
              Total {formatPrice(o.total)} · pagado {formatPrice(o.amountPaid || 0)}
            </p>
          </div>
          <Departure service={service} setupMinutes={setupMinutes} onTravel={onTravel} printable={printable} />
        </div>
      </div>

      {o.notes && (
        <p className="rounded-lg border-l-4 border-primary bg-primary-soft p-2 text-sm whitespace-pre-line">
          <strong>Indicaciones del cliente:</strong> {o.notes}
        </p>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <CheckList
          title="Comida"
          rows={[...sheet.food.map((f) => [f.name, `${f.portions.toLocaleString('es-CL')} porc.`]), ...sheet.extraFood.map((e) => [e.name, e.quantity])]}
        />
        <CheckList
          title="Llevar"
          rows={[
            [sheet.serving ? sheet.serving.name : 'Vajilla: solo la comida (el cliente pone platos)', sheet.serving ? sheet.serving.quantity : '—'],
            ...sheet.rentals.map((e) => [e.name, e.quantity]),
            ...sheet.drinks.map((e) => [e.name, e.quantity]),
            ...(sheet.waiters ? [['Garzones', sheet.waiters]] : []),
          ]}
        />
      </div>

      <Team service={service} staff={staff} onTeam={onTeam} printable={printable} onGoToStaff={onGoToStaff} />

      {service.returnables.length > 0 && (
        <p className="text-sm">
          <strong>Retirar después:</strong> {service.returnables.map((r) => `${r.quantity} ${r.name}`).join(', ')}
          {o.pickupStatus === 'done' && <span className="ml-2 text-success">· Retirado completo</span>}
          {o.pickupStatus === 'missing' && (
            <span className="ml-2 text-danger">
              · Faltó: {o.pickupNotes || 'algo'}
              {o.lossCharge > 0 && ` (cobrar ${formatPrice(o.lossCharge)})`}
            </span>
          )}
        </p>
      )}

      {printable && (
        <p className="text-sm pt-6">
          Recibió conforme: ______________________ &nbsp; Hora de llegada: ________
          {service.returnables.length > 0 && <> &nbsp; Vajilla/manteles retirados: ☐ completo ☐ faltó: __________</>}
        </p>
      )}
    </article>
  );
}

/** Lo que hay que ir a buscar después de los eventos. */
function Pickups({ pickups, onSave }) {
  const [open, setOpen] = useState(null); // orderId con el formulario "Falta algo"
  const [notes, setNotes] = useState('');
  const [charge, setCharge] = useState('');
  const [saving, setSaving] = useState(false);

  if (!pickups.length) return null;

  const save = async (order, values) => {
    setSaving(true);
    try {
      await onSave(order, values);
      setOpen(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-lg border border-warning/30 bg-warning-soft p-4 space-y-3 text-warning" aria-label="Retiros pendientes">
      <h2 className="text-lg font-bold flex items-center gap-2">
        <PackageCheck className="w-5 h-5" aria-hidden="true" /> Retiros pendientes ({pickups.length})
      </h2>
      <p className="text-sm">Vajilla y manteles que quedaron en eventos ya hechos. Márcalos cuando vuelvan.</p>
      <ul className="space-y-3">
        {pickups.map(({ order: o, items }) => (
          <li key={o.id} className="rounded-lg bg-background text-foreground p-3 text-sm space-y-1 shadow" aria-label={`Retiro ${orderCode(o.id)}`}>
            <p className="font-semibold first-letter:uppercase">
              {formatLongDate(o.eventDate)} · {o.deliveryTime} · {orderCode(o.id)} · {o.userName || o.userEmail}
            </p>
            <p>
              <strong>Retirar:</strong> {items.map((i) => `${i.quantity} ${i.name}`).join(', ')}
            </p>
            <ContactLines order={o} />
            {open === o.id ? (
              <form
                className="grid sm:grid-cols-[1fr_10rem_auto] gap-2 pt-2 items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  save(o, { pickupStatus: 'missing', pickupNotes: notes, lossCharge: Number(charge) || 0 });
                }}
              >
                <label className="text-xs">
                  ¿Qué faltó o se rompió?
                  <input value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} className={`${box} w-full`} placeholder="Ej: 4 vasos rotos, 1 mantel manchado" required />
                </label>
                <label className="text-xs">
                  Cobrar al cliente ($)
                  <input type="number" min="0" inputMode="numeric" value={charge} onChange={(e) => setCharge(e.target.value)} className={`${box} w-full`} />
                </label>
                <div className="flex gap-2">
                  <button type="submit" disabled={saving} className="btn-danger">
                    Guardar
                  </button>
                  <button type="button" onClick={() => setOpen(null)} className="btn-secondary">
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => save(o, { pickupStatus: 'done', pickupNotes: '', lossCharge: 0 })}
                  className="px-3 py-1.5 rounded-lg bg-success text-white font-semibold"
                >
                  Retirado completo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotes('');
                    setCharge('');
                    setOpen(o.id);
                  }}
                  className="btn-danger-ghost btn-sm"
                >
                  Falta algo
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Minutos para montar y máximo de personas por día y por horario. */
function ServiceSettings({ settings, onSaved }) {
  const [setup, setSetup] = useState(String(settings.setupMinutes));
  const [max, setMax] = useState(String(settings.maxPeoplePerDay));
  const [maxSlot, setMaxSlot] = useState(String(settings.maxPeoplePerSlot || 0));
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      onSaved(await saveCostSettings({
          setupMinutes: Number(setup) || 0,
          maxPeoplePerDay: Number(max) || 0,
          maxPeoplePerSlot: Number(maxSlot) || 0,
        }));
      toast.success('Ajustes guardados');
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="panel p-3 sm:p-3 print:hidden">
      <summary className="cursor-pointer font-semibold flex items-center gap-2">
        <Settings className="w-4 h-4" aria-hidden="true" /> Ajustes del servicio
        <span className="font-normal text-sm text-muted">
          · llegar {settings.setupMinutes} min antes · {settings.maxPeoplePerDay ? `máx. ${settings.maxPeoplePerDay} personas por día` : 'sin límite de personas por día'} ·{' '}
          {settings.maxPeoplePerSlot ? `máx. ${settings.maxPeoplePerSlot} por horario` : 'sin límite por horario'}
        </span>
      </summary>
      <form onSubmit={submit} className="grid sm:grid-cols-[1fr_1fr_1fr_auto] gap-3 pt-3 items-end text-sm">
        <label>
          Minutos para montar (llegar antes de la hora de entrega)
          <input id="setupMinutes" type="number" min="0" max="600" inputMode="numeric" value={setup} onChange={(e) => setSetup(e.target.value)} className={`${box} w-full`} />
        </label>
        <label>
          Máximo de personas por día (0 = sin límite)
          <input id="maxPeoplePerDay" type="number" min="0" max="100000" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} className={`${box} w-full`} />
        </label>
        <label>
          Máximo de personas por horario (0 = sin límite)
          <input id="maxPeoplePerSlot" type="number" min="0" max="100000" inputMode="numeric" value={maxSlot} onChange={(e) => setMaxSlot(e.target.value)} className={`${box} w-full`} />
        </label>
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? 'Guardando…' : 'Guardar ajustes'}
        </button>
        <p className="sm:col-span-4 text-xs text-muted">
          Con un máximo, cuando un día o un horario se llena los clientes ya no pueden elegirlo, y un pedido que lo pase se rechaza con un aviso.
          Cada horario recibe además hasta 2 pedidos. Al cancelar un pedido se libera su horario y vuelve el stock de sus extras.
        </p>
      </form>
    </details>
  );
}

/** Panel → Agenda: los próximos servicios con todo lo necesario para que salgan bien. */
export default function AgendaAdmin({ orders, products, onOrderChange = () => {}, onGoToStaff = () => {} }) {
  const [range, setRange] = useState(() => {
    const r = quickRanges().find((x) => x.id === 'next7');
    return { from: r.from, to: r.to };
  });
  const [printing, setPrinting] = useState(null); // lista de servicios a imprimir
  const [settings, setSettings] = useState({ setupMinutes: 30, maxPeoplePerDay: 0, maxPeoplePerSlot: 0 });
  const [staff, setStaff] = useState([]);
  const [assignments, setAssignments] = useState({});

  useEffect(() => {
    let alive = true;
    Promise.all([getCostSettings(), listStaff(), listAssignments()])
      .then(([c, s, a]) => {
        if (!alive) return;
        setSettings(c);
        setStaff(s);
        setAssignments(a);
      })
      .catch((err) => toast.error(err.message || 'No se pudo cargar la agenda'));
    return () => {
      alive = false;
    };
  }, []);

  const days = useMemo(
    () => agenda({ orders, products, ...range, settings, staff, assignments }),
    [orders, products, range, settings, staff, assignments]
  );
  const pickups = useMemo(() => pendingPickups({ orders, products }), [orders, products]);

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

  const saveOrder = async (order, values) => {
    try {
      onOrderChange(await updateOrderService(order.id, values));
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar');
      throw err;
    }
  };
  const onTravel = (order, travelMinutes) => saveOrder(order, { travelMinutes }).catch(() => {});
  const onTeam = async (orderId, ids) => {
    try {
      await setOrderStaff(orderId, ids);
      setAssignments((a) => ({ ...a, [orderId]: ids }));
      toast.success('Equipo guardado');
    } catch (err) {
      toast.error(err.message || 'No se pudo guardar el equipo');
      throw err;
    }
  };
  const onPickup = (order, values) =>
    saveOrder(order, values).then(() => toast.success(values.pickupStatus === 'done' ? 'Retiro registrado' : 'Faltante registrado'));

  const all = days.flatMap((d) => d.services);
  const alerts = all.reduce((s, x) => s + x.alerts.filter((a) => a.level !== 'info').length, 0);
  const toCollect = days.reduce((s, d) => s + d.toCollect, 0);
  const cardProps = { setupMinutes: settings.setupMinutes, staff, onTravel, onTeam, onGoToStaff };

  return (
    <>
      <div className={`max-w-5xl mx-auto space-y-6 animate-fade-in ${printing ? 'print:hidden' : ''}`} aria-label="Agenda de servicios">
        <Pickups pickups={pickups} onSave={(o, v) => onPickup(o, v).catch(() => {})} />

        <ServiceSettings key={`${settings.setupMinutes}-${settings.maxPeoplePerDay}-${settings.maxPeoplePerSlot}`} settings={settings} onSaved={setSettings} />

        <DateRangePicker value={range} onChange={setRange} />

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          {[
            ['Servicios', all.length],
            ['Personas', days.reduce((s, d) => s + d.people, 0)],
            ['Por cobrar en entregas', formatPrice(toCollect)],
            ['Avisos', alerts],
          ].map(([label, n]) => (
            <div key={label} className={`rounded-lg shadow-md p-3 ${label === 'Avisos' && alerts > 0 ? 'bg-warning-soft' : ''}`}>
              <p className="text-2xl font-bold">{n}</p>
              <p className="text-sm text-muted">{label}</p>
            </div>
          ))}
        </div>

        {days.length === 0 && <p className="text-center italic py-8">No hay servicios en estas fechas (los cancelados no cuentan).</p>}

        {days.map((d) => (
          <section key={d.date} className="space-y-3" aria-label={`Servicios del ${d.date}`}>
            <div className="flex flex-wrap items-center gap-3 border-b-2 border-primary pb-1">
              <h2 className="title-card text-xl flex-1 first-letter:uppercase">{formatLongDate(d.date)}</h2>
              <span className="text-sm flex items-center gap-1" title="Personas del día">
                <Users className="w-4 h-4" aria-hidden="true" /> {d.people}
                {d.maxPeople > 0 && <span className="text-muted">/ {d.maxPeople}</span>}
              </span>
              <span className="text-sm flex items-center gap-1" title="Garzones pedidos">
                <ConciergeBell className="w-4 h-4" aria-hidden="true" /> {d.waiters}
              </span>
              {d.firstLeave && (
                <span className="text-sm flex items-center gap-1" title="Primera salida del día">
                  <Truck className="w-4 h-4" aria-hidden="true" /> {d.firstLeave.time}
                </span>
              )}
              <button type="button" onClick={() => setPrinting(d.services)} className="btn-secondary btn-sm">
                <Printer className="w-4 h-4" /> Imprimir hojas del día
              </button>
            </div>
            {(d.shortages.length > 0 || d.overCapacity || d.conflicts.length > 0) && (
              <div className="notice-danger text-sm" role="alert">
                <p className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" /> Ojo con este día:
                </p>
                <ul className="list-disc ml-6">
                  {d.overCapacity && (
                    <li>
                      Hay {d.people} personas y tu máximo es {d.maxPeople}.
                    </li>
                  )}
                  {d.shortages.map((s) => (
                    <li key={s.productId}>
                      No te alcanza: {s.name}: piden {s.needed} y tienes {s.have}. Consigue {s.needed - s.have} más.
                    </li>
                  ))}
                  {d.conflicts.map((c) => (
                    <li key={c.staff.id}>
                      {c.staff.name} está en {c.times.length} servicios ({c.times.join(' y ')}). Revisa que alcance a llegar.
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {d.services.map((s) => (
              <div key={s.order.id} className="space-y-1">
                <ServiceCard service={s} {...cardProps} />
                <div className="text-right">
                  <button type="button" onClick={() => setPrinting([s])} className="text-sm text-primary-ink underline">
                    Imprimir hoja del servicio
                  </button>
                </div>
              </div>
            ))}
          </section>
        ))}
        <p className="text-xs text-muted">
          ¿Tienes un número fijo de garzones, juegos de vajilla o manteles? Anótalo en <strong>Stock</strong> de ese producto (Panel →
          Productos) y la agenda te avisa los días en que no te alcance. Con 0 no se controla. Marca también “Se retira después del
          evento” para que aparezca en los retiros pendientes.
        </p>
      </div>

      {printing && (
        <div className="hidden print:block space-y-6" aria-hidden="true">
          {printing.map((s) => (
            <div key={s.order.id} className="break-after-page">
              <h1 className="text-xl font-bold mb-2">Hoja del servicio</h1>
              <ServiceCard service={s} printable {...cardProps} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
