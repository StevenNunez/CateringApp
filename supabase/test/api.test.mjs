/**
 * Pruebas de la capa de datos REAL de la app (src/api/backend.js, con
 * supabase-js) contra PostgREST —el motor de API de Supabase— sobre un
 * Postgres local con supabase/schema.sql.
 *
 *   POSTGREST_BIN=/ruta/postgrest DATABASE_URL=postgres://postgres@localhost:54329/postgres npm run test:api
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import pg from 'pg';

const ADMIN_URL = process.env.DATABASE_URL || 'postgres://postgres@localhost:54329/postgres';
const BIN = process.env.POSTGREST_BIN;
const PORT = 3000 + (process.pid % 1000);
const DB = `catering_api_${process.pid}`;
process.env.POSTGREST_URL = `http://127.0.0.1:${PORT}`;
process.env.JWT_SECRET = 'secreto-de-prueba-de-al-menos-32-caracteres!!';

let admin, server, api, actAs;
const sql = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const dbUrl = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);

before(async () => {
  if (!BIN) throw new Error('Falta POSTGREST_BIN (ruta al ejecutable de PostgREST)');
  const root = new pg.Client(ADMIN_URL);
  await root.connect();
  await root.query(`create database ${DB}`);
  await root.end();
  admin = new pg.Client(dbUrl);
  await admin.connect();
  for (const f of ['test/supabase-stub.sql', 'schema.sql', 'storage.sql', 'seed.sql']) await admin.query(sql(f));
  await admin.query(`do $$ begin
    if not exists (select from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
  end $$; grant anon, authenticated to authenticator;`);

  server = spawn(BIN, [], {
    env: {
      PGRST_DB_URI: dbUrl.replace('postgres@', 'authenticator@'),
      PGRST_DB_SCHEMAS: 'public',
      PGRST_DB_ANON_ROLE: 'anon',
      PGRST_JWT_SECRET: process.env.JWT_SECRET,
      PGRST_SERVER_PORT: String(PORT),
      PGRST_SERVER_HOST: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${process.env.POSTGREST_URL}/`)).ok) break;
    } catch {}
    if (i > 50) throw new Error(`PostgREST no arrancó:\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  api = await import('../../src/api/backend.js');
  ({ actAs } = await import('./test-client.mjs'));
});

after(async () => {
  server?.kill();
  await admin?.end();
  const root = new pg.Client(ADMIN_URL);
  await root.connect();
  await root.query(`drop database if exists ${DB} with (force)`);
  await root.end();
});

async function newUser(email, name, role = 'user') {
  const { rows: [u] } = await admin.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('name', $2::text)) returning id`,
    [email, name]
  );
  if (role === 'admin') await admin.query(`update profiles set role = 'admin' where id = $1`, [u.id]);
  return u.id;
}
const futureDate = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test('flujo completo de la app con supabase-js', async (t) => {
  const cliente = await newUser('cliente@test.cl', 'Cliente Demo');
  const jefa = await newUser('jefa@test.cl', 'Jefa', 'admin');
  let product, menu, agua, orderId, total;

  await t.test('visitante: catálogo y menús con campos de la app (camelCase)', async () => {
    actAs(null);
    const products = await api.listProducts();
    assert.equal(products.length, 18); // 14 + garzón + vajilla (2) + mantel
    product = products.find((p) => p.name === 'Ensalada César Clásica');
    agua = products.find((p) => p.name === 'cocacola');
    assert.equal(product.isVegetarian, true);
    assert.equal(typeof product.price, 'number');
    assert.ok('imageUrl' in product && 'isCombo' in product);
    const menus = await api.listMenus();
    assert.equal(menus.length, 5);
    menu = menus.find((m) => m.name === 'Almuerzo Peruano');
    assert.equal(menu.serviceType, 'Lunch');
    assert.equal(menu.minPeople, 10);
    assert.equal(menu.items.length, 3);
    assert.equal(typeof menu.items[0].portions, 'number');
    assert.equal(menu.items.find((i) => i.product.name === 'Arroz con Pollo').product.price, 8000);
  });

  await t.test('visitante: no puede pedir', async () => {
    await assert.rejects(
      api.placeOrder({ menuId: menu.id, peopleCount: 10, eventDate: futureDate(10), deliveryTime: '12:00', address: 'Calle 123' }),
      /permiso|sesión/i
    );
  });

  await t.test('cliente: no puede crear ni editar productos o menús (mensajes en español)', async () => {
    actAs(cliente);
    await assert.rejects(api.createProduct({ name: 'x', price: 1, stock: 1, category: 'Lunch' }), /No tienes permiso/);
    await assert.rejects(api.updateProduct(product.id, { price: 1 }), /no tienes permiso/i);
    await assert.rejects(api.createMenu({ name: 'x', serviceType: 'Lunch', items: [] }), /No tienes permiso/);
  });

  await t.test('cliente: arma su propio menú con garzones; el admin no puede pedir', async () => {
    const products = await api.listProducts();
    const chaufa = products.find((p) => p.name === 'Arroz Chaufa');
    const garzon = products.find((p) => p.category === 'Service');
    const input = {
      serviceType: 'Lunch', items: [{ productId: chaufa.id, portions: 0.5 }], peopleCount: 20,
      eventDate: futureDate(12), deliveryTime: '10:00', address: 'Av. Siempre Viva 742',
      extras: [{ productId: garzon.id, quantity: 2 }], contactPhone: '+56 9 1111 2222',
    };
    actAs(jefa);
    await assert.rejects(api.placeCustomOrder(input), /administradores no hacen pedidos/);
    actAs(cliente);
    const r = await api.placeCustomOrder(input);
    assert.equal(r.total, (chaufa.price / 2) * 20 + garzon.price * 2);
    const o = (await api.listOrders()).find((x) => x.id === r.id);
    assert.equal(o.menuName, 'Menú a tu medida');
    assert.equal(o.items[0].portions, 0.5);
  });

  await t.test('cliente: horarios y errores del pedido llegan legibles', async () => {
    const times = await api.getAvailableTimes(futureDate(10));
    assert.deepEqual(times, ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00']);
    assert.deepEqual(await api.getAvailableTimes(futureDate(10), 40), times); // sin tope por horario
    const base = { menuId: menu.id, eventDate: futureDate(10), deliveryTime: '12:00', address: 'Av. Siempre Viva 742', peopleCount: 30, contactPhone: '+56 9 1111 2222' };
    await assert.rejects(api.placeOrder({ ...base, contactPhone: '' }), /teléfono de contacto/);
    await assert.rejects(api.placeOrder({ ...base, address: 'abc' }), /Dirección inválida/);
    await assert.rejects(api.placeOrder({ ...base, peopleCount: 3 }), /10 personas o más/);
  });

  await t.test('cliente: pide un menú con extras y lo ve en "Mis pedidos"', async () => {
    const r = await api.placeOrder({
      menuId: menu.id, peopleCount: 30, eventDate: futureDate(10), deliveryTime: '12:00',
      address: 'Av. Siempre Viva 742', extras: [{ productId: agua.id, quantity: 4 }], paymentPlan: 'deposit',
      contactPhone: '+56 9 1111 2222', notes: 'Portería: avisar a Juan',
    });
    total = 14000 * 30 + agua.price * 4;
    assert.equal(r.total, total);
    assert.equal(r.dueNow, total / 2);
    orderId = r.id;
    const [order] = await api.listOrders();
    assert.equal(order.id, orderId);
    assert.equal(order.eventDate, futureDate(10));
    assert.equal(order.peopleCount, 30);
    assert.equal(order.userName, 'Cliente Demo');
    assert.equal(order.contactPhone, '+56 9 1111 2222');
    assert.equal(order.notes, 'Portería: avisar a Juan');
    assert.equal(order.menuName, 'Almuerzo Peruano');
    assert.equal(order.pricePerPerson, 14000);
    assert.equal(order.extras[0].quantity, 4);
    assert.equal(order.paymentPlan, 'deposit');
    assert.equal(order.amountPaid, 0);
    assert.equal(order.status, 'Pending');
  });

  await t.test('cliente: no puede marcar su pedido como pagado', async () => {
    await assert.rejects(api.updateOrderPayment(orderId, total), /no tienes permiso/i);
  });

  await t.test('admin: confirma, registra el abono y administra productos y menús', async () => {
    actAs(jefa);
    const orders = await api.listOrders();
    assert.ok(orders.some((o) => o.id === orderId));
    await api.updateOrderStatus(orderId, 'Confirmed');
    await api.updateOrderPayment(orderId, total / 2);
    const p = await api.createProduct({ name: 'Prueba', price: 1000, stock: 5, category: 'Lunch', isVegetarian: true, isCombo: false, imageUrl: null });
    assert.equal(p.isVegetarian, true);
    const edited = await api.updateProduct(p.id, { price: 1500 });
    assert.equal(edited.price, 1500);
    const m = await api.createMenu({ name: 'Coffee', serviceType: 'CoffeeBreak', description: '', minPeople: 5, active: false,
      items: [{ productId: p.id, portions: 2 }] });
    assert.equal(m.items[0].portions, 2);
    assert.equal(m.active, false);
    const m2 = await api.updateMenu(m.id, { active: true, items: [{ productId: p.id, portions: 0.5 }] });
    assert.equal(m2.items[0].portions, 0.5);
    assert.ok((await api.listMenus()).some((x) => x.id === m.id));
    await api.deleteMenu(m.id);
    await api.deleteProduct(p.id);
  });

  await t.test('cliente: ve el estado y el pago actualizados', async () => {
    actAs(cliente);
    const [o] = await api.listOrders();
    assert.equal(o.status, 'Confirmed');
    assert.equal(o.amountPaid, total / 2);
  });

  await t.test('pagos: el admin carga los datos bancarios; el cliente los ve y avisa su transferencia', async () => {
    actAs(cliente);
    await assert.rejects(api.savePaymentSettings({ bankName: 'X', mercadopagoEnabled: true }), /permiso|registro/);
    actAs(jefa);
    const saved = await api.savePaymentSettings({
      bankName: ' Banco Uno ', accountType: 'Cuenta corriente', accountNumber: '123', holderName: 'Catering SpA',
      holderRut: '76.000.000-0', transferEmail: 'pagos@test.cl', mercadopagoEnabled: true,
    });
    assert.equal(saved.bankName, 'Banco Uno');
    actAs(cliente);
    const s = await api.getPaymentSettings();
    assert.deepEqual([s.bankName, s.accountNumber, s.mercadopagoEnabled], ['Banco Uno', '123', true]);
    await api.reportTransfer(orderId);
    const [o] = await api.listOrders();
    assert.ok(o.transferReportedAt);
  });

  await t.test('costos: el admin arma recetas y ve la lista de compras; el cliente no ve nada', async () => {
    const { shoppingList, finances } = await import('../../src/shared/operations.js');
    actAs(cliente);
    await assert.rejects(api.createIngredient({ name: 'Arroz', unit: 'kg', costPerUnit: 1690 }), /permiso/i);
    assert.deepEqual(await api.listIngredients(), []);
    assert.deepEqual(await api.listRecipes(), {});
    await assert.rejects(api.saveRecipe(product.id, []), /No tienes permiso/);

    actAs(jefa);
    const pollo = await api.createIngredient({ name: ' Pollo ', unit: 'kg', costPerUnit: 5490 });
    assert.deepEqual([pollo.name, pollo.unit, pollo.costPerUnit], ['Pollo', 'kg', 5490]);
    await assert.rejects(api.createIngredient({ name: 'pollo', unit: 'kg', costPerUnit: 1 }), /Ya existe un ingrediente/);
    const lechuga = await api.createIngredient({ name: 'Lechuga', unit: 'un', costPerUnit: 990 });
    assert.equal((await api.updateIngredient(lechuga.id, { name: 'Lechuga', unit: 'un', costPerUnit: 1000 })).costPerUnit, 1000);
    await api.saveRecipe(product.id, [{ ingredientId: pollo.id, quantity: 100 }, { ingredientId: lechuga.id, quantity: 0.25 }]);
    const recipes = await api.listRecipes();
    assert.deepEqual(recipes[product.id].map((r) => r.quantity).sort((a, b) => a - b), [0.25, 100]);

    assert.deepEqual(await api.saveCostSettings({ waiterCost: 25000 }), { waiterCost: 25000, setupMinutes: 30, maxPeoplePerDay: 0, maxPeoplePerSlot: 0 });
    assert.deepEqual(await api.getCostSettings(), { waiterCost: 25000, setupMinutes: 30, maxPeoplePerDay: 0, maxPeoplePerSlot: 0 });
    const gasto = await api.createExpense({ spentOn: futureDate(1), description: ' Gas ', amount: 15000 });
    assert.equal(gasto.description, 'Gas');
    assert.equal((await api.listExpenses()).length, 1);

    const ingredients = await api.listIngredients();
    const orders = await api.listOrders();
    const list = shoppingList({ orders, ingredients, recipes });
    assert.ok(list.items.some((i) => i.name === 'Pollo' && i.quantity > 0) || list.withoutRecipe.length > 0);
    const f = finances({ orders, ingredients, recipes, waiterCost: 25000, expenses: await api.listExpenses() });
    assert.equal(f.otherCost, 15000);
    assert.equal(f.revenue, orders.filter((o) => o.status !== 'Cancelled').reduce((s, o) => s + o.total, 0));

    await api.deleteExpense(gasto.id);
    await api.deleteIngredient(lechuga.id);
    assert.equal((await api.listRecipes())[product.id].length, 1);
  });

  await t.test('servicio: viaje, retiro, equipo y ajustes (solo el admin)', async () => {
    actAs(jefa);
    const [order] = await api.listOrders();
    assert.equal(order.travelMinutes, null);
    assert.equal(order.pickupStatus, null);
    assert.equal(order.lossCharge, 0);

    let o = await api.updateOrderService(order.id, { travelMinutes: 35 });
    assert.equal(o.travelMinutes, 35);
    o = await api.updateOrderService(order.id, { pickupStatus: 'missing', pickupNotes: '  2 vasos rotos ', lossCharge: 4000 });
    assert.deepEqual([o.travelMinutes, o.pickupStatus, o.pickupNotes, o.lossCharge], [35, 'missing', '2 vasos rotos', 4000]);
    await assert.rejects(api.updateOrderService(order.id, { travelMinutes: 9999 }), /viaje de 0 a 600 minutos/);
    assert.deepEqual(
      await api.saveCostSettings({ setupMinutes: 45, maxPeoplePerDay: 200 }),
      { waiterCost: 25000, setupMinutes: 45, maxPeoplePerDay: 200, maxPeoplePerSlot: 0 }
    );
    await assert.rejects(api.saveCostSettings({ setupMinutes: -1 }), /montaje de 0 a 600/);
    await api.saveCostSettings({ maxPeoplePerDay: 0 });

    const pedro = await api.createStaff({ name: ' Pedro ', phone: '+56 9 1111 2222', role: 'waiter' });
    assert.deepEqual([pedro.name, pedro.role, pedro.active], ['Pedro', 'waiter', true]);
    await assert.rejects(api.createStaff({ name: '', role: 'waiter' }), /Escribe el nombre/);
    const rosa = await api.updateStaff((await api.createStaff({ name: 'Rosa', role: 'driver' })).id, { name: 'Rosa', role: 'driver', active: false });
    assert.equal(rosa.active, false);
    await api.setOrderStaff(order.id, [pedro.id, rosa.id]);
    assert.deepEqual((await api.listAssignments())[order.id].sort(), [pedro.id, rosa.id].sort());
    await api.deleteStaff(rosa.id);
    assert.deepEqual((await api.listAssignments())[order.id], [pedro.id]);

    actAs(cliente);
    await assert.rejects(api.updateOrderService(order.id, { travelMinutes: 1 }), /No se encontró el registro/);
    await assert.rejects(api.setOrderStaff(order.id, []), /No tienes permiso/);
    assert.deepEqual(await api.listStaff(), []);
    assert.deepEqual(await api.listAssignments(), {});
    const mine = (await api.listOrders()).find((x) => x.id === order.id);
    if (mine) assert.equal(mine.travelMinutes, 35);
  });

  await t.test('cancelación: política pública, el admin la cambia, cancela con devolución y la anota', async () => {
    actAs(null);
    assert.deepEqual(await api.getCancellationPolicy(), { fullDays: 7, partialDays: 3, partialPercent: 50 });
    actAs(cliente);
    await assert.rejects(api.saveCancellationPolicy({ fullDays: 1, partialDays: 0, partialPercent: 0 }));
    actAs(jefa);
    assert.deepEqual(await api.saveCancellationPolicy({ fullDays: '10', partialDays: '4', partialPercent: '30' }), { fullDays: 10, partialDays: 4, partialPercent: 30 });
    await api.saveCancellationPolicy({ fullDays: 7, partialDays: 3, partialPercent: 50 });

    const paid = (await api.listOrders()).find((o) => o.id === orderId);
    assert.ok(paid.amountPaid > 0);
    await assert.rejects(api.cancelOrder(orderId, { cancelledBy: 'customer', refundAmount: paid.amountPaid + 1 }), /mayor que lo pagado/);
    const c = await api.cancelOrder(orderId, { cancelledBy: 'customer', refundAmount: 1000 });
    assert.equal(c.status, 'Cancelled');
    assert.equal(c.cancelledBy, 'customer');
    assert.equal(c.refundAmount, 1000);
    assert.ok(c.cancelledAt);
    const r = await api.markRefunded(orderId, 1500);
    assert.equal(r.refundAmount, 1500);
    assert.ok(r.refundedAt);
    actAs(cliente);
    await assert.rejects(api.markRefunded(orderId, 0));
    const mine = (await api.listOrders()).find((o) => o.id === orderId);
    assert.equal(mine.refundAmount, 1500);
  });
});
