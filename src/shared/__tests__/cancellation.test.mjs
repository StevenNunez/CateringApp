/** Política de cancelación (npm run test:unit). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CANCELLATION,
  normalizePolicy,
  policyErrors,
  daysBefore,
  refundPercent,
  refundFor,
  policyLines,
  refundSentence,
  canRequestCancel,
} from '../cancellation.js';
import { statusMessage, cancelRequestMessage } from '../whatsapp.js';

const P = DEFAULT_CANCELLATION; // 7 días: todo; 3 a 6: 50%; menos: nada

test('días antes del evento, por fecha de calendario', () => {
  assert.equal(daysBefore('2026-12-30', '2026-12-23'), 7);
  assert.equal(daysBefore('2026-12-30', '2026-12-30T23:00:00'), 0);
  assert.equal(daysBefore('2027-01-02', new Date(2026, 11, 31, 23, 59)), 2);
});

test('porcentaje a devolver según la anticipación', () => {
  assert.deepEqual([10, 7, 6, 3, 2, 0, -1].map((d) => refundPercent(P, d)), [100, 100, 50, 50, 0, 0, 0]);
  // Sin tramo intermedio y "siempre se devuelve todo".
  assert.equal(refundPercent({ fullDays: 5, partialDays: 5, partialPercent: 50 }, 4), 0);
  assert.equal(refundPercent({ fullDays: 0, partialDays: 0, partialPercent: 0 }, 0), 100);
});

test('monto a devolver de lo pagado, con la fecha en que se canceló', () => {
  const order = { eventDate: '2026-12-30', amountPaid: 105001 };
  assert.deepEqual(refundFor(order, P, '2026-12-25'), { days: 5, percent: 50, paid: 105001, refund: 52501, keep: 52500 });
  assert.equal(refundFor({ ...order, cancelledAt: '2026-12-29T10:00:00' }, P).refund, 0);
  assert.equal(refundFor({ eventDate: '2026-12-30', amountPaid: 0 }, P, '2026-12-01').refund, 0);
});

test('normaliza y valida lo que escribe el admin', () => {
  assert.deepEqual(normalizePolicy({ fullDays: '5', partialDays: 9, partialPercent: 150 }), { fullDays: 5, partialDays: 5, partialPercent: 100 });
  assert.deepEqual(normalizePolicy(null), P);
  assert.deepEqual(policyErrors({ fullDays: '7', partialDays: '3', partialPercent: '50' }), {});
  const e = policyErrors({ fullDays: '3', partialDays: '5', partialPercent: 'x' });
  assert.ok(e.partialDays && e.partialPercent && !e.fullDays);
});

test('la política en palabras', () => {
  const l = policyLines(P);
  assert.match(l[0], /7 días o más.*todo lo pagado/);
  assert.match(l[1], /Entre 3 y 6 días antes.*50%/);
  assert.match(l[2], /menos de 3 días.*no hay devolución/);
  assert.ok(l.some((x) => /nosotros tenemos que cancelar.*100%/.test(x)));
  assert.match(policyLines({ fullDays: 2, partialDays: 1, partialPercent: 50 })[1], /^Con 1 día de anticipación/);
  assert.match(policyLines({ fullDays: 0, partialDays: 0, partialPercent: 0 })[0], /cuando quieras/);
  assert.match(policyLines({ fullDays: 4, partialDays: 4, partialPercent: 50 })[1], /menos de 4 días/);
});

test('qué le pasa al cliente si cancela hoy', () => {
  const order = { eventDate: '2026-12-30', amountPaid: 100000 };
  assert.match(refundSentence(order, P, '2026-12-20'), /todo lo pagado: \$100\.000/);
  assert.match(refundSentence(order, P, '2026-12-26'), /50% de lo pagado: \$50\.000 de \$100\.000/);
  assert.match(refundSentence(order, P, '2026-12-29'), /no hay devolución/);
  assert.match(refundSentence({ ...order, amountPaid: 0 }, P, '2026-12-29'), /no se te cobra nada/);
  assert.equal(canRequestCancel({ status: 'Confirmed' }), true);
  assert.equal(canRequestCancel({ status: 'InProgress' }), false);
});

test('mensajes de WhatsApp de la cancelación', () => {
  const order = { id: 'a1b2c3d4-0000', userName: 'Ana Pérez', eventDate: '2026-12-30', deliveryTime: '13:00', status: 'Cancelled', amountPaid: 100000 };
  assert.match(statusMessage({ ...order, refundAmount: 50000 }), /Te devolveremos \$50\.000 de los \$100\.000 pagados.*banco, tipo y número de cuenta/);
  assert.match(statusMessage({ ...order, refundAmount: 100000 }), /Te devolveremos \$100\.000\. Si pagaste/);
  assert.match(statusMessage({ ...order, refundAmount: 0 }), /no tiene devolución/);
  assert.match(statusMessage({ ...order, refundAmount: 50000, refundedAt: '2026-12-29' }), /Ya te devolvimos \$50\.000/);
  assert.doesNotMatch(statusMessage({ ...order, amountPaid: 0 }), /devol/);
  assert.match(cancelRequestMessage(order), /^Hola, quiero cancelar mi pedido #A1B2C3 del/);
});
