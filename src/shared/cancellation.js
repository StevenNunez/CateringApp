/**
 * Política de cancelación. El admin la define en Panel → Pagos; estos son los
 * valores con que parte (los mismos defaults que payment_settings en schema.sql).
 *
 * - fullDays: cancelando con esta anticipación o más, se devuelve todo lo pagado.
 * - partialDays / partialPercent: desde partialDays hasta fullDays - 1 días antes,
 *   se devuelve ese porcentaje de lo pagado.
 * - Con menos de partialDays días, no hay devolución.
 * Si cancela el negocio, siempre se devuelve todo.
 */
export const DEFAULT_CANCELLATION = { fullDays: 7, partialDays: 3, partialPercent: 50 };

const clp = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
const days = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Normaliza una política: enteros, rangos válidos y partialDays <= fullDays. */
export function normalizePolicy(p) {
  const int = (v, def, max) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : def;
  };
  const fullDays = int(p?.fullDays, DEFAULT_CANCELLATION.fullDays, 60);
  const partialDays = Math.min(int(p?.partialDays, DEFAULT_CANCELLATION.partialDays, 60), fullDays);
  const partialPercent = int(p?.partialPercent, DEFAULT_CANCELLATION.partialPercent, 100);
  return { fullDays, partialDays, partialPercent };
}

/** Errores para el formulario del admin (vacío = válido). */
export function policyErrors(p) {
  const e = {};
  const ok = (v, max) => /^\d+$/.test(String(v).trim()) && Number(v) <= max;
  if (!ok(p.fullDays, 60)) e.fullDays = 'Entre 0 y 60 días.';
  if (!ok(p.partialDays, 60)) e.partialDays = 'Entre 0 y 60 días.';
  else if (!e.fullDays && Number(p.partialDays) > Number(p.fullDays))
    e.partialDays = 'No puede ser mayor que los días para devolver todo.';
  if (!ok(p.partialPercent, 100)) e.partialPercent = 'Entre 0 y 100%.';
  return e;
}

/** Días de calendario entre la fecha (YYYY-MM-DD o Date) y el día del evento. */
export function daysBefore(eventDate, at = new Date()) {
  const from = typeof at === 'string' ? at.slice(0, 10) : localDate(new Date(at));
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = String(eventDate).slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Porcentaje de lo pagado que se devuelve cancelando `d` días antes. */
export function refundPercent(policy, d) {
  const p = normalizePolicy(policy);
  if (d >= p.fullDays) return 100;
  if (d >= p.partialDays && p.partialPercent > 0) return p.partialPercent;
  return 0;
}

/**
 * Cuánto se devuelve si el pedido se cancela en `at` (por defecto ahora, o
 * cuando se canceló). { days, percent, paid, refund, keep }
 */
export function refundFor(order, policy, at) {
  const when = at ?? order?.cancelledAt ?? new Date();
  const d = daysBefore(order.eventDate, when);
  const percent = refundPercent(policy, d);
  const paid = Math.max(0, Number(order.amountPaid) || 0);
  const refund = Math.round((paid * percent) / 100);
  return { days: d, percent, paid, refund, keep: paid - refund };
}

/** El cliente todavía puede pedir cancelar (no empezó la preparación). */
export const canRequestCancel = (order) => ['Pending', 'Confirmed'].includes(order?.status);

/** Reglas en palabras, para el cliente. */
export function policyLines(policy) {
  const p = normalizePolicy(policy);
  const lines = [];
  if (p.fullDays === 0) {
    lines.push('Puedes cancelar cuando quieras y te devolvemos todo lo pagado.');
  } else {
    lines.push(`Si cancelas con ${days(p.fullDays)} o más de anticipación, te devolvemos todo lo pagado.`);
    const hasPartial = p.partialPercent > 0 && p.partialDays < p.fullDays;
    if (hasPartial) {
      const range =
        p.partialDays === p.fullDays - 1
          ? `Con ${days(p.partialDays)} de anticipación`
          : `Entre ${p.partialDays} y ${days(p.fullDays - 1)} antes`;
      lines.push(`${range}, te devolvemos el ${p.partialPercent}% de lo pagado.`);
    }
    const limit = hasPartial ? p.partialDays : p.fullDays;
    lines.push(
      limit > 0
        ? `Con menos de ${days(limit)} de anticipación no hay devolución, porque ya compramos los ingredientes y reservamos al equipo.`
        : 'El mismo día del evento no hay devolución.'
    );
  }
  lines.push('Si nosotros tenemos que cancelar, te devolvemos el 100%.');
  lines.push('Para cancelar escríbenos por WhatsApp. Te devolvemos el dinero por transferencia o por Mercado Pago, según cómo pagaste.');
  return lines;
}

/** Lo que verá el cliente si cancela hoy. */
export function refundSentence(order, policy, at) {
  const r = refundFor(order, policy, at);
  if (r.paid === 0) return 'Si cancelas hoy no se te cobra nada.';
  if (r.percent === 100) return `Si cancelas hoy te devolvemos todo lo pagado: ${clp(r.refund)}.`;
  if (r.percent === 0) return `Si cancelas hoy no hay devolución de lo pagado (${clp(r.paid)}).`;
  return `Si cancelas hoy te devolvemos el ${r.percent}% de lo pagado: ${clp(r.refund)} de ${clp(r.paid)}.`;
}
