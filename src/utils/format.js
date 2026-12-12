/**
 * Utilidades de formato compartidas (precios y fechas).
 *
 * IMPORTANTE sobre fechas: los pedidos guardan `eventDate` como string "YYYY-MM-DD".
 * `new Date("YYYY-MM-DD")` lo interpreta como medianoche UTC, lo que en Chile
 * (UTC-3/-4) corresponde al día ANTERIOR. Por eso esas fechas se parsean como
 * fecha local con `parseLocalDate`.
 */

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const formatPrice = (price) =>
  price || price === 0 ? `$${Number(price).toLocaleString('es-CL')}` : 'No disponible';

/** "2026-12-20" -> Date local del 20/12/2026 a las 00:00. Devuelve null si no es válido. */
export const parseLocalDate = (value) => {
  if (typeof value !== 'string') return null;
  const match = DATE_ONLY_RE.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
};

/** Date -> "YYYY-MM-DD" usando la fecha LOCAL (no UTC). */
export const toLocalDateString = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/**
 * Convierte cualquier representación de fecha que devuelve la API/Firestore
 * (Timestamp serializado, Timestamp del SDK, Date, "YYYY-MM-DD" o ISO) a Date.
 */
export const toDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value._seconds !== undefined) {
    return new Date(value._seconds * 1000 + (value._nanoseconds || 0) / 1e6);
  }
  if (value.seconds !== undefined) {
    return new Date(value.seconds * 1000 + (value.nanoseconds || 0) / 1e6);
  }
  if (typeof value === 'string') {
    const local = parseLocalDate(value);
    if (local) return local;
    const parsed = new Date(value);
    return isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
};

/** Fecha sin hora (00:00 local), útil para comparar días. */
export const startOfDay = (value) => {
  const date = toDate(value);
  return date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : null;
};

export const isSameDay = (a, b) => {
  const da = startOfDay(a);
  const db = startOfDay(b);
  return !!da && !!db && da.getTime() === db.getTime();
};

export const formatDate = (value) => {
  const date = toDate(value);
  return date ? date.toLocaleDateString('es-CL') : 'Sin fecha';
};

/** Ordena por createdAt descendente (más reciente primero). */
export const sortByCreatedAtDesc = (list) =>
  [...list].sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));

/** "2026-12-20" -> "sábado 20 de diciembre de 2026" (fecha local). */
export const formatLongDate = (value) => {
  const date = toDate(value);
  return date
    ? date.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : 'Sin fecha';
};

/** Código corto y estable para mostrar un pedido (no cambia al llegar pedidos nuevos). */
export const orderCode = (id) => (id ? `#${String(id).replace(/-/g, '').slice(0, 6).toUpperCase()}` : '#—');
