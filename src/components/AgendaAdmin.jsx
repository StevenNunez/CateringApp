import { useEffect, useMemo, useState } from 'react';
import { Printer, Phone, MessageCircle, MapPin, AlertTriangle, Users, ConciergeBell, Wallet } from 'lucide-react';
import { formatPrice, formatLongDate, orderCode } from '../utils/format';
import { getStatusText, getStatusColor } from '../constants/orderStatus';
import { serviceLabel } from '../shared/pricing';
import { agenda, serviceSheet, contactLinks, quickRanges } from '../shared/operations';
import DateRangePicker from './DateRangePicker';

const levelClass = { danger: 'bg-red-100 text-red-800 border-red-200', warn: 'bg-amber-100 text-amber-900 border-amber-200' };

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

/** Todo lo que el equipo necesita para un servicio. */
function ServiceCard({ service, printable = false }) {
  const { order: o, alerts, toCollect } = service;
  const sheet = serviceSheet(o);
  const links = contactLinks(o);
  return (
    <article
      className={`rounded-lg border border-secondary p-4 space-y-3 bg-background ${printable ? 'break-inside-avoid' : 'shadow-md'}`}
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
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1">
              <Phone className="w-4 h-4 text-primary" aria-hidden="true" />
              {o.contactPhone || <em className="text-muted">sin teléfono</em>}
            </span>
            {links.tel && (
              <a href={links.tel} className="text-primary underline print:hidden">
                Llamar
              </a>
            )}
            {links.whatsapp && (
              <a href={links.whatsapp} target="_blank" rel="noreferrer" className="text-primary underline flex items-center gap-1 print:hidden">
                <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
              </a>
            )}
          </p>
          <p className="flex items-start gap-1">
            <MapPin className="w-4 h-4 mt-0.5 text-primary shrink-0" aria-hidden="true" />
            <span>
              {o.address}{' '}
              {links.maps && (
                <a href={links.maps} target="_blank" rel="noreferrer" className="text-primary underline print:hidden">
                  Cómo llegar
                </a>
              )}
            </span>
          </p>
        </div>
        <div
          className={`rounded-lg p-3 ${toCollect > 0 ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-green-50 border border-green-200 text-green-800'}`}
        >
          <p className="flex items-center gap-1 font-semibold">
            <Wallet className="w-4 h-4" aria-hidden="true" />
            {toCollect > 0 ? `Cobrar en la entrega: ${formatPrice(toCollect)}` : 'Pagado completo'}
          </p>
          <p className="text-xs">
            Total {formatPrice(o.total)} · pagado {formatPrice(o.amountPaid || 0)}
          </p>
        </div>
      </div>

      {o.notes && (
        <p className="rounded-lg border-l-4 border-primary bg-primary/10 p-2 text-sm whitespace-pre-line">
          <strong>Indicaciones del cliente:</strong> {o.notes}
        </p>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <CheckList title="Comida" rows={[...sheet.food.map((f) => [f.name, `${f.portions.toLocaleString('es-CL')} porc.`]), ...sheet.extraFood.map((e) => [e.name, e.quantity])]} />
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

      {printable && (
        <p className="text-sm pt-6">
          Recibió conforme: ______________________ &nbsp; Hora de llegada: ________ &nbsp; Vajilla/manteles retirados: ☐
        </p>
      )}
    </article>
  );
}

/** Panel → Agenda: los próximos servicios con todo lo necesario para que salgan bien. */
export default function AgendaAdmin({ orders, products }) {
  const [range, setRange] = useState(() => {
    const r = quickRanges().find((x) => x.id === 'next7');
    return { from: r.from, to: r.to };
  });
  const [printing, setPrinting] = useState(null); // lista de servicios a imprimir
  const days = useMemo(() => agenda({ orders, products, ...range }), [orders, products, range]);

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

  const all = days.flatMap((d) => d.services);
  const alerts = all.reduce((s, x) => s + x.alerts.length, 0);
  const toCollect = days.reduce((s, d) => s + d.toCollect, 0);

  return (
    <>
      <div className={`max-w-5xl mx-auto space-y-6 animate-fade-in ${printing ? 'print:hidden' : ''}`} aria-label="Agenda de servicios">
        <DateRangePicker value={range} onChange={setRange} />

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          {[
            ['Servicios', all.length],
            ['Personas', days.reduce((s, d) => s + d.people, 0)],
            ['Por cobrar en entregas', formatPrice(toCollect)],
            ['Avisos', alerts],
          ].map(([label, n]) => (
            <div key={label} className={`rounded-lg shadow-md p-3 ${label === 'Avisos' && alerts > 0 ? 'bg-amber-50' : ''}`}>
              <p className="text-2xl font-bold">{n}</p>
              <p className="text-sm text-muted">{label}</p>
            </div>
          ))}
        </div>

        {days.length === 0 && <p className="text-center italic py-8">No hay servicios en estas fechas (los cancelados no cuentan).</p>}

        {days.map((d) => (
          <section key={d.date} className="space-y-3" aria-label={`Servicios del ${d.date}`}>
            <div className="flex flex-wrap items-center gap-3 border-b-2 border-primary pb-1">
              <h2 className="text-xl font-headline font-bold flex-1 first-letter:uppercase">{formatLongDate(d.date)}</h2>
              <span className="text-sm flex items-center gap-1">
                <Users className="w-4 h-4" aria-hidden="true" /> {d.people}
              </span>
              <span className="text-sm flex items-center gap-1">
                <ConciergeBell className="w-4 h-4" aria-hidden="true" /> {d.waiters}
              </span>
              <button type="button" onClick={() => setPrinting(d.services)} className="px-3 py-1.5 rounded-lg border border-secondary text-sm flex items-center gap-1">
                <Printer className="w-4 h-4" /> Imprimir hojas del día
              </button>
            </div>
            {d.shortages.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
                <p className="font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" /> No te alcanza para este día:
                </p>
                <ul className="list-disc ml-6">
                  {d.shortages.map((s) => (
                    <li key={s.productId}>
                      {s.name}: piden {s.needed} y tienes {s.have}. Consigue {s.needed - s.have} más.
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {d.services.map((s) => (
              <div key={s.order.id} className="space-y-1">
                <ServiceCard service={s} />
                <div className="text-right">
                  <button type="button" onClick={() => setPrinting([s])} className="text-sm text-primary underline">
                    Imprimir hoja del servicio
                  </button>
                </div>
              </div>
            ))}
          </section>
        ))}
        <p className="text-xs text-muted">
          ¿Tienes un número fijo de garzones, juegos de vajilla o manteles? Anótalo en <strong>Stock</strong> de ese producto (Panel →
          Productos) y la agenda te avisa los días en que no te alcance. Con 0 no se controla.
        </p>
      </div>

      {printing && (
        <div className="hidden print:block space-y-6" aria-hidden="true">
          {printing.map((s) => (
            <div key={s.order.id} className="break-after-page">
              <h1 className="text-xl font-bold mb-2">Hoja del servicio</h1>
              <ServiceCard service={s} printable />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
