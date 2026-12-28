/** Cuentas de la lista de compras y de la ganancia real (npm run test:unit). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoppingList, finances, orderCost, productUnitCost, quickRanges, formatQuantity } from '../operations.js';

const ingredients = [
  { id: 'carne', name: 'Carne de vacuno', unit: 'kg', costPerUnit: 15000 },
  { id: 'papa', name: 'Papa', unit: 'kg', costPerUnit: 1000 },
  { id: 'aceite', name: 'Aceite', unit: 'l', costPerUnit: 3000 },
  { id: 'pan', name: 'Pan', unit: 'un', costPerUnit: 300 },
];
const recipes = {
  lomo: [{ ingredientId: 'carne', quantity: 150 }, { ingredientId: 'papa', quantity: 200 }, { ingredientId: 'aceite', quantity: 20 }],
  sandwich: [{ ingredientId: 'carne', quantity: 100 }, { ingredientId: 'pan', quantity: 1 }],
};
const order = (o) => ({ status: 'Pending', deliveryTime: '13:00', amountPaid: 0, extras: [], ...o });
const orders = [
  // 20 personas × 1 lomo saltado + 2 garzones
  order({ id: 'a', eventDate: '2027-01-10', peopleCount: 20, total: 400000, amountPaid: 200000, menuName: 'Almuerzo',
    items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }],
    extras: [{ productId: 'garzon', name: 'Garzón', quantity: 2, category: 'Service' }, { productId: 'sandwich', name: 'Sándwich', quantity: 5, category: 'Breakfast' }] }),
  // 10 personas × ½ lomo + 1 bebida sin receta
  order({ id: 'b', eventDate: '2027-01-11', peopleCount: 10, total: 120000, menuName: 'Menú a tu medida',
    items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 0.5 }, { productId: 'bebida', name: 'Bebida', portions: 1 }] }),
  order({ id: 'c', eventDate: '2027-01-10', peopleCount: 50, total: 900000, status: 'Cancelled',
    items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }] }),
  order({ id: 'd', eventDate: '2027-02-01', peopleCount: 10, total: 100000, items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }] }),
];

test('lista de compras: suma porciones × personas, extras, sin cancelados ni fuera de fecha', () => {
  const l = shoppingList({ orders, ingredients, recipes, from: '2027-01-10', to: '2027-01-11' });
  assert.deepEqual(l.orders.map((o) => o.id), ['a', 'b']);
  assert.equal(l.people, 30);
  assert.equal(l.waiters, 2);
  assert.deepEqual(l.dishes.map((d) => [d.name, d.portions]), [['Bebida', 10], ['Lomo saltado', 25], ['Sándwich', 5]]);
  assert.deepEqual(l.withoutRecipe, ['Bebida']);
  const q = Object.fromEntries(l.items.map((i) => [i.name, [i.quantity, i.unit, i.cost]]));
  // carne: 25 × 150 g + 5 × 100 g = 4,25 kg
  assert.deepEqual(q['Carne de vacuno'], [4.25, 'kg', 63750]);
  assert.deepEqual(q.Papa, [5, 'kg', 5000]);
  assert.deepEqual(q.Aceite, [0.5, 'l', 1500]);
  assert.deepEqual(q.Pan, [5, 'un', 1500]);
  assert.equal(l.total, 63750 + 5000 + 1500 + 1500);
});

test('las unidades se compran enteras', () => {
  const l = shoppingList({
    orders: [order({ id: 'x', eventDate: '2027-01-10', peopleCount: 3, total: 1, items: [{ productId: 'h', name: 'H', portions: 1 }] })],
    ingredients: [{ id: 'huevo', name: 'Huevo', unit: 'un', costPerUnit: 200 }],
    recipes: { h: [{ ingredientId: 'huevo', quantity: 0.5 }] },
  });
  assert.equal(l.items[0].quantity, 2); // 1,5 huevos → 2
});

test('costo por porción y por pedido', () => {
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  // 0,15 × 15000 + 0,2 × 1000 + 0,02 × 3000 = 2250 + 200 + 60
  assert.equal(productUnitCost('lomo', recipes, byId), 2510);
  assert.equal(productUnitCost('bebida', recipes, byId), null);
  const c = orderCost(orders[0], { recipes, ingredientsById: byId, waiterCost: 25000 });
  // 20 × 2510 + 5 × (1500 + 300) + 2 garzones
  assert.deepEqual(c, { ingredients: 50200 + 9000, waiters: 50000, total: 109200, withoutRecipe: [] });
});

test('finanzas: vendido, cobrado, costos, gastos y lo que queda', () => {
  const f = finances({
    orders, ingredients, recipes, waiterCost: 25000, from: '2027-01-01', to: '2027-01-31',
    expenses: [{ id: 'g', spentOn: '2027-01-05', description: 'Gas', amount: 20000 }, { id: 'h', spentOn: '2027-02-05', description: 'Fuera', amount: 999 }],
  });
  assert.equal(f.rows.length, 2);
  assert.equal(f.revenue, 520000);
  assert.equal(f.collected, 200000);
  assert.equal(f.ingredientCost, 59200 + 12550); // pedido b: 5 porciones de lomo
  assert.equal(f.waitersCost, 50000);
  assert.equal(f.otherCost, 20000);
  assert.equal(f.profit, 520000 - 71750 - 50000 - 20000);
  assert.deepEqual(f.missingRecipes, ['Bebida']);
});

test('rangos rápidos y formato de cantidades', () => {
  const r = Object.fromEntries(quickRanges(new Date(2027, 0, 13)).map((x) => [x.id, [x.from, x.to]])); // miércoles
  assert.deepEqual(r.today, ['2027-01-13', '2027-01-13']);
  assert.deepEqual(r.week, ['2027-01-11', '2027-01-17']);
  assert.deepEqual(r.month, ['2027-01-01', '2027-01-31']);
  assert.equal(formatQuantity(0.25, 'kg'), '250 g');
  assert.equal(formatQuantity(4.25, 'kg'), '4,25 kg');
  assert.equal(formatQuantity(3, 'un'), '3 un');
});

test('vajilla y manteles: van a "qué llevar", con costo si tienen receta y sin avisos de receta', () => {
  const o = order({
    id: 'v', eventDate: '2027-03-01', peopleCount: 40, total: 1, items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }],
    extras: [
      { productId: 'desech', name: 'Desechables', quantity: 40, category: 'Tableware' },
      { productId: 'mantel', name: 'Mantel', quantity: 5, category: 'Rental' },
      { productId: 'garzon', name: 'Garzón', quantity: 3, category: 'Service' },
    ],
  });
  const ings = [...ingredients, { id: 'plato', name: 'Plato desechable', unit: 'un', costPerUnit: 120 }];
  const rec = { ...recipes, desech: [{ ingredientId: 'plato', quantity: 1 }] };
  const l = shoppingList({ orders: [o], ingredients: ings, recipes: rec });
  assert.deepEqual(l.dishes.map((d) => d.name), ['Lomo saltado']);
  assert.deepEqual(l.equipment.map((e) => [e.name, e.quantity]), [['Desechables', 40], ['Mantel', 5]]);
  assert.equal(l.waiters, 3);
  assert.deepEqual(l.withoutRecipe, []); // el mantel no tiene receta y no se avisa
  assert.deepEqual(l.items.find((i) => i.name === 'Plato desechable').quantity, 40);
  const c = orderCost(o, { recipes: rec, ingredientsById: new Map(ings.map((i) => [i.id, i])) });
  assert.equal(c.ingredients, 40 * 2510 + 40 * 120);
  assert.deepEqual(c.withoutRecipe, []);
});

test('agenda: avisos, saldo a cobrar y faltantes de lo que tienes por día', async () => {
  const { agenda, orderAlerts, serviceSheet, contactLinks } = await import('../operations.js');
  const now = new Date(2027, 0, 9, 12, 0); // 9 de enero, mediodía
  const a = order({ id: 'a', eventDate: '2027-01-10', deliveryTime: '13:00', peopleCount: 20, total: 400000, amountPaid: 0, contactPhone: '+56 9 1234 5678',
    extras: [{ productId: 'garzon', name: 'Garzón', quantity: 2, category: 'Service' }, { productId: 'vaj', name: 'Vajilla completa', quantity: 20, category: 'Tableware' }] });
  const b = order({ id: 'b', eventDate: '2027-01-10', deliveryTime: '18:00', peopleCount: 40, total: 200000, amountPaid: 100000, status: 'Confirmed', contactPhone: '912345678',
    extras: [{ productId: 'vaj', name: 'Vajilla completa', quantity: 40, category: 'Tableware' }] });
  const c = order({ id: 'c', eventDate: '2027-01-20', deliveryTime: '13:00', peopleCount: 10, total: 100000, amountPaid: 100000, status: 'Confirmed', contactPhone: '' });
  const products = [{ id: 'vaj', name: 'Vajilla completa', category: 'Tableware', stock: 50 }, { id: 'garzon', name: 'Garzón', category: 'Service', stock: 0 }];

  // a: es mañana, sin abono y sin confirmar → urgente
  assert.deepEqual(orderAlerts(a, now).map((x) => [x.level, x.text]), [['danger', 'Sin abono pagado'], ['danger', 'Pendiente de confirmar']]);
  assert.deepEqual(orderAlerts(b, now), []); // abono pagado y confirmado
  assert.deepEqual(orderAlerts(c, now).map((x) => x.text), ['Sin teléfono de contacto']);

  const days = agenda({ orders: [b, a, c], products, from: '2027-01-01', to: '2027-01-31', now });
  assert.deepEqual(days.map((d) => d.date), ['2027-01-10', '2027-01-20']);
  const d = days[0];
  assert.deepEqual(d.services.map((s) => s.order.id), ['a', 'b']); // por hora
  assert.equal(d.people, 60);
  assert.equal(d.waiters, 2);
  assert.equal(d.toCollect, 400000 + 100000);
  assert.deepEqual(d.shortages, [{ productId: 'vaj', name: 'Vajilla completa', needed: 60, have: 50 }]); // garzón con stock 0 no se controla

  const sheet = serviceSheet(a);
  assert.equal(sheet.serving.name, 'Vajilla completa');
  assert.equal(sheet.waiters, 2);
  assert.equal(sheet.toCollect, 400000);
  assert.deepEqual(contactLinks(b).whatsapp, 'https://wa.me/56912345678');
  assert.deepEqual(contactLinks(a).tel, 'tel:+56912345678');
});

test('hora de salida, retiros pendientes, equipo y capacidad por día', async () => {
  const { agenda, departure, pendingPickups, staffSchedule } = await import('../operations.js');
  const now = new Date(2027, 0, 10, 12, 0); // 10 de enero, mediodía
  const products = [
    { id: 'vaj', name: 'Vajilla completa', category: 'Tableware', stock: 0, returnable: true },
    { id: 'des', name: 'Desechables', category: 'Tableware', stock: 0, returnable: false },
    { id: 'man', name: 'Mantel', category: 'Rental', stock: 0, returnable: true },
  ];
  const staff = [
    { id: 'ana', name: 'Ana', role: 'waiter', active: true },
    { id: 'beto', name: 'Beto', role: 'driver', active: true },
  ];
  // Ayer, con vajilla y manteles: hay que retirarlos.
  const past = order({ id: 'p', eventDate: '2027-01-09', deliveryTime: '20:00', peopleCount: 30, total: 1, status: 'Confirmed',
    extras: [{ productId: 'vaj', name: 'Vajilla completa', quantity: 30, category: 'Tableware' }, { productId: 'man', name: 'Mantel', quantity: 4, category: 'Rental' }] });
  // Ayer con desechables: no se retira nada.
  const disposable = order({ id: 'q', eventDate: '2027-01-09', deliveryTime: '12:00', peopleCount: 10, total: 1,
    extras: [{ productId: 'des', name: 'Desechables', quantity: 10, category: 'Tableware' }] });
  const done = { ...past, id: 'r', pickupStatus: 'done' };
  // Mañana: 2 garzones pedidos, solo Ana asignada; viaje de 45 min.
  const a = order({ id: 'a', eventDate: '2027-01-11', deliveryTime: '13:00', peopleCount: 40, total: 1, travelMinutes: 45, contactPhone: '912345678',
    extras: [{ productId: 'garzon', name: 'Garzón', quantity: 2, category: 'Service' }] });
  const b = order({ id: 'b', eventDate: '2027-01-11', deliveryTime: '18:00', peopleCount: 30, total: 1, contactPhone: '912345678' });

  assert.deepEqual(departure(a, 30), { time: '11:45', minutes: 705, previousDay: false });
  assert.equal(departure(b, 30), null);
  assert.equal(departure({ deliveryTime: '10:00', travelMinutes: 600 }, 30).previousDay, true);
  assert.equal(departure({ deliveryTime: '10:00', travelMinutes: 600 }, 30).time, '23:30');

  const pickups = pendingPickups({ orders: [a, past, disposable, done], products, now });
  assert.deepEqual(pickups.map((x) => x.order.id), ['p']);
  assert.deepEqual(pickups[0].items.map((i) => [i.name, i.quantity]), [['Vajilla completa', 30], ['Mantel', 4]]);

  const assignments = { a: ['ana', 'beto'], b: ['beto'] };
  const [day] = agenda({ orders: [a, b], products, from: '2027-01-11', to: '2027-01-11', now, staff, assignments,
    settings: { setupMinutes: 30, maxPeoplePerDay: 60 } });
  const [sa, sb] = day.services;
  assert.equal(sa.leave.time, '11:45');
  assert.equal(day.firstLeave, null); // b todavía no tiene el viaje
  assert.equal(sa.missingWaiters, 1); // Beto es chofer
  assert.ok(sa.alerts.some((x) => x.text === 'Falta 1 garzón por asignar'));
  assert.ok(sb.alerts.some((x) => x.level === 'info' && x.text === 'Anota los minutos de viaje'));
  assert.deepEqual(day.conflicts.map((c) => [c.staff.name, c.times]), [['Beto', ['13:00', '18:00']]]);
  assert.equal(day.maxPeople, 60);
  assert.equal(day.overCapacity, true); // 70 personas

  const sched = staffSchedule({ orders: [b, a], staff, assignments, from: '2027-01-01', to: '2027-01-31', setupMinutes: 30 });
  assert.deepEqual(sched.map((x) => [x.staff.name, x.services.map((s) => s.order.id)]), [['Ana', ['a']], ['Beto', ['a', 'b']]]);
  assert.equal(sched[0].services[0].leave.time, '11:45');
});

test('finanzas: los cobros por pérdidas suman a lo que queda', () => {
  const o = order({ id: 'x', eventDate: '2027-03-01', peopleCount: 1, total: 100000, lossCharge: 15000, items: [] });
  const f = finances({ orders: [o], ingredients, recipes, from: '2027-03-01', to: '2027-03-31' });
  assert.equal(f.lossCharges, 15000);
  assert.equal(f.profit, 115000);
});

test('primera salida del día cuando todos los servicios tienen viaje', async () => {
  const { agenda } = await import('../operations.js');
  const a = order({ id: 'a', eventDate: '2027-01-11', deliveryTime: '13:00', peopleCount: 10, total: 1, travelMinutes: 45 });
  const b = order({ id: 'b', eventDate: '2027-01-11', deliveryTime: '10:00', peopleCount: 10, total: 1, travelMinutes: 20 });
  const [day] = agenda({ orders: [a, b], from: '2027-01-11', to: '2027-01-11', settings: { setupMinutes: 30 } });
  assert.equal(day.firstLeave.time, '09:10');
});

test('finanzas: de un cancelado cuenta lo pagado que no se devuelve, y avisa devoluciones pendientes', () => {
  const base = { eventDate: '2027-03-02', peopleCount: 10, total: 200000, items: [], status: 'Cancelled' };
  const kept = order({ ...base, id: 'c1', amountPaid: 100000, refundAmount: 50000 });
  const done = order({ ...base, id: 'c2', amountPaid: 40000, refundAmount: 40000, refundedAt: '2027-03-01' });
  const f = finances({ orders: [kept, done], ingredients, recipes, from: '2027-03-01', to: '2027-03-31' });
  assert.equal(f.revenue, 0);
  assert.equal(f.cancellationsKept, 50000);
  assert.equal(f.refundsPending, 50000);
  assert.equal(f.profit, 50000);
});
