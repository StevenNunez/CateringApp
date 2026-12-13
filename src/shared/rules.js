/**
 * Reglas de negocio de los pedidos. La fuente de verdad es la base de datos
 * (supabase/schema.sql: delivery_slots, available_times, place_menu_order); este
 * archivo las replica para el modo simulado. Si cambias una, cambia la otra.
 */
export const TIME_ZONE = 'America/Santiago';
export const DELIVERY_SLOTS = ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];
export const MIN_LEAD_MINUTES = 120;

/**
 * Valores de partida de la operación (tabla ops_settings; el admin los cambia en
 * Panel → Operación). Los cupos se miden por personas, por horario y por día.
 */
export const OPS_DEFAULTS = {
  maxOrdersPerSlot: 2,
  maxPeoplePerSlot: 120,
  maxPeoplePerDay: 300,
  waitersAvailable: 4,
  peoplePerWaiter: 20,
  waiterPrice: 40000,
};

/** Garzones sugeridos para un evento: uno cada `peoplePerWaiter` personas. */
export const suggestedWaiters = (people, peoplePerWaiter) =>
  people > 0 ? Math.ceil(people / Math.max(1, peoplePerWaiter || 1)) : 0;

/** Fecha ("YYYY-MM-DD") y minutos actuales en la zona del negocio. */
export function nowInBusinessTz(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export const slotToMinutes = (slot) => {
  const [h, m] = slot.split(':').map(Number);
  return h * 60 + m;
};

export function isValidDateString(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}
