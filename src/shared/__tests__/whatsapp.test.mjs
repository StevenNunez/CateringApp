/** Mensajes de WhatsApp de un toque (npm run test:unit). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waNumber, waLink, statusMessage, paymentMessage, reminderMessage, customerQuestion, longDate } from '../whatsapp.js';

const order = {
  id: 'a1b2c3d4-0000-0000-0000-000000000000',
  userName: 'Ana María Pérez',
  eventDate: '2026-12-26',
  deliveryTime: '13:00',
  address: 'Av. Providencia 1234',
  total: 300000,
  amountPaid: 0,
  paymentPlan: 'deposit',
  status: 'Confirmed',
};
const SITE = 'https://catering.test/';

test('números chilenos y extranjeros', () => {
  assert.equal(waNumber('+56 9 1234 5678'), '56912345678');
  assert.equal(waNumber('912345678'), '56912345678');
  assert.equal(waNumber('9 1234 5678'), '56912345678');
  assert.equal(waNumber('+54 9 11 2345 6789'), '5491123456789');
  assert.equal(waNumber('123'), null);
  assert.equal(waNumber(''), null);
  assert.equal(waLink(null, 'hola'), null);
  assert.equal(waLink('912345678', 'Hola ñandú & co'), 'https://wa.me/56912345678?text=Hola%20%C3%B1and%C3%BA%20%26%20co');
});

test('fecha larga en español', () => {
  assert.match(longDate('2026-12-26'), /s[aá]bado,? 26 de diciembre/);
  assert.equal(longDate(''), '');
});

test('confirmado: nombre, fecha, dirección, abono y link', () => {
  const m = statusMessage(order, SITE);
  assert.match(m, /^Hola Ana 👋/);
  assert.match(m, /#A1B2C3 está confirmado/);
  assert.match(m, /26 de diciembre a las 13:00 en Av\. Providencia 1234/);
  assert.match(m, /falta el abono de \$150\.000/);
  assert.match(m, /Ver tu pedido: https:\/\/catering\.test\/orders$/);
});

test('abono pagado: avisa el saldo; pagado completo: lo dice', () => {
  assert.match(statusMessage({ ...order, amountPaid: 150000 }, SITE), /saldo de \$150\.000 se paga el día de la entrega/);
  assert.match(statusMessage({ ...order, amountPaid: 300000 }, SITE), /pagado completo/);
  assert.match(statusMessage({ ...order, amountPaid: 50000 }, SITE), /Faltan \$100\.000 para completar el abono/);
});

test('cada estado tiene su texto; entregado y cancelado sin link', () => {
  assert.match(statusMessage({ ...order, status: 'InProgress' }, SITE), /preparando/);
  assert.match(statusMessage({ ...order, status: 'Shipped' }, SITE), /va en camino 🚚 Llegamos cerca de las 13:00 a Av\. Providencia 1234/);
  const delivered = statusMessage({ ...order, status: 'Delivered' }, SITE);
  assert.match(delivered, /fue entregado/);
  assert.doesNotMatch(delivered, /Ver tu pedido/);
  assert.match(statusMessage({ ...order, status: 'Cancelled' }, SITE), /fue cancelado/);
  assert.match(statusMessage({ ...order, userName: '' }, SITE), /^Hola 👋/);
});

test('pago y recordatorio', () => {
  assert.match(paymentMessage({ ...order, amountPaid: 150000 }, SITE), /llevas \$150\.000 de \$300\.000/);
  const r = reminderMessage({ ...order, amountPaid: 150000 }, SITE);
  assert.match(r, /para mañana, .*26 de diciembre a las 13:00, en Av\. Providencia 1234/);
  assert.match(r, /¿Todo sigue igual\?/);
  assert.match(customerQuestion(order), /pedido #A1B2C3/);
  assert.equal(customerQuestion(null), 'Hola, quiero cotizar un catering.');
});
