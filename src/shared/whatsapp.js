/**
 * Mensajes de WhatsApp listos para enviar (opción "un toque": se abre WhatsApp
 * con el texto escrito y el admin solo toca enviar). Sin dependencias del navegador.
 */
import { paymentSummary, amountDue } from './pricing.js';

/** Número del negocio (solo dígitos, con código de país). */
export const BUSINESS_WHATSAPP = '56930938222';

/** "+56 9 1234 5678", "912345678"… -> "56912345678" (null si no sirve). */
export function waNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  // Chile: celular de 9 dígitos sin código de país.
  if (digits.length === 9 && digits.startsWith('9')) return `56${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** Enlace wa.me con el mensaje ya escrito. */
export function waLink(phone, text) {
  const n = waNumber(phone);
  if (!n) return null;
  return text ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : `https://wa.me/${n}`;
}

const clp = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
const code = (id) => (id ? `#${String(id).replace(/-/g, '').slice(0, 6).toUpperCase()}` : '');
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

/** "2026-12-27" -> "sábado 27 de diciembre". */
export function longDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
}

function hello(order) {
  const n = firstName(order.userName);
  return n ? `Hola ${n} 👋` : 'Hola 👋';
}

function when(order) {
  const date = longDate(order.eventDate);
  const time = order.deliveryTime ? ` a las ${order.deliveryTime}` : '';
  return `${date}${time}`;
}

function balanceLine(order) {
  const p = paymentSummary(order);
  if (p.total > 0 && p.balance <= 0) return 'Tu pedido está pagado completo ✅';
  const due = amountDue(order, 'due');
  if (order.paymentPlan === 'full') return `Falta el pago de ${clp(due)}. Los datos para pagar están en tu pedido.`;
  if (p.paid < p.deposit) {
    return p.paid > 0
      ? `Faltan ${clp(due)} para completar el abono. Los datos para pagar están en tu pedido.`
      : `Para reservarlo falta el abono de ${clp(due)}. Los datos para pagar están en tu pedido.`;
  }
  return `El saldo de ${clp(p.balance)} se paga el día de la entrega.`;
}

function footer(siteUrl) {
  const site = String(siteUrl || '').replace(/\/$/, '');
  return site ? `\n\nVer tu pedido: ${site}/orders` : '';
}

/** Devolución de un pedido cancelado (refundAmount lo anota el admin al cancelar). */
function cancelRefundLine(order) {
  const paid = Number(order.amountPaid) || 0;
  const refund = Number(order.refundAmount) || 0;
  if (paid <= 0) return '';
  if (refund <= 0) return ` Según nuestra política de cancelación, lo pagado (${clp(paid)}) no tiene devolución.`;
  if (order.refundedAt) return ` Ya te devolvimos ${clp(refund)}.`;
  return ` Te devolveremos ${clp(refund)}${refund < paid ? ` de los ${clp(paid)} pagados, según nuestra política de cancelación` : ''}. Si pagaste por transferencia, respóndenos con tus datos: banco, tipo y número de cuenta, nombre y RUT.`;
}

/** Mensaje para avisar el estado actual del pedido. */
export function statusMessage(order, siteUrl) {
  const c = code(order.id);
  const lines = {
    Pending: `${hello(order)}\nRecibimos tu pedido ${c} para el ${when(order)}.\n${balanceLine(order)}`,
    Confirmed: `${hello(order)}\n¡Tu pedido ${c} está confirmado! Te esperamos el ${when(order)} en ${order.address || 'la dirección que indicaste'}.\n${balanceLine(order)}`,
    InProgress: `${hello(order)}\nEstamos preparando tu pedido ${c} para el ${when(order)} 👩‍🍳`,
    Shipped: `${hello(order)}\nTu pedido ${c} va en camino 🚚${order.deliveryTime ? ` Llegamos cerca de las ${order.deliveryTime}` : ''}${order.address ? ` a ${order.address}` : ''}.`,
    Delivered: `${hello(order)}\n¡Tu pedido ${c} fue entregado! Gracias por preferirnos 🙌 Si quieres, cuéntanos qué tal estuvo.`,
    Cancelled: `${hello(order)}\nTu pedido ${c} del ${when(order)} fue cancelado.${cancelRefundLine(order)} Si tienes dudas, respóndenos por aquí.`,
  };
  const text = lines[order.status] || lines.Pending;
  return order.status === 'Delivered' || order.status === 'Cancelled' ? text : text + footer(siteUrl);
}

/** Comprobante de pago. */
export function paymentMessage(order, siteUrl) {
  const p = paymentSummary(order);
  return `${hello(order)}\nRecibimos tu pago del pedido ${code(order.id)}: llevas ${clp(p.paid)} de ${clp(p.total)}.\n${
    p.balance > 0 ? balanceLine(order) : 'Tu pedido está pagado completo ✅'
  }${footer(siteUrl)}`;
}

/** Recordatorio del día anterior. */
export function reminderMessage(order, siteUrl) {
  return `${hello(order)}\nTe recordamos tu pedido ${code(order.id)} para mañana, ${when(order)}, en ${
    order.address || 'la dirección que indicaste'
  }.\n${balanceLine(order)}\n¿Todo sigue igual? Si cambió algo, respóndenos por aquí.${footer(siteUrl)}`;
}

/** Mensaje del cliente al negocio, con el código del pedido. */
export function customerQuestion(order) {
  return order ? `Hola, tengo una consulta sobre mi pedido ${code(order.id)} del ${when(order)}.` : 'Hola, quiero cotizar un catering.';
}

/** El cliente pide cancelar su pedido. */
export function cancelRequestMessage(order) {
  return `Hola, quiero cancelar mi pedido ${code(order.id)} del ${when(order)}.`;
}
