/** Zona horaria del negocio: se usa para "hoy" y para los horarios disponibles. */
export const TIME_ZONE = 'America/Santiago';

/** Horarios de entrega que se ofrecen cada día. */
export const DELIVERY_SLOTS = ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];

/** Máximo de pedidos (no cancelados) por horario. */
export const MAX_ORDERS_PER_SLOT = 2;

/** Anticipación mínima para pedir en un horario del mismo día. */
export const MIN_LEAD_MINUTES = 120;

export const ORDER_STATUSES = ['Pending', 'Confirmed', 'InProgress', 'Shipped', 'Delivered', 'Cancelled'];

export const MAX_CART_QUANTITY = 500;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
