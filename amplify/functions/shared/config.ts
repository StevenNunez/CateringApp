/** Zona horaria del negocio: define "hoy" y los horarios del mismo día. */
export const TIME_ZONE = 'America/Santiago';

/** Horarios de entrega ofrecidos cada día. */
export const DELIVERY_SLOTS = ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];

/** Máximo de pedidos por horario. */
export const MAX_ORDERS_PER_SLOT = 2;

/** Anticipación mínima para pedir en un horario del mismo día (minutos). */
export const MIN_LEAD_MINUTES = 120;

/** Máximo de productos distintos por pedido (límite de transacciones de DynamoDB). */
export const MAX_ORDER_LINES = 50;
