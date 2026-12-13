/**
 * Pruebas de supabase/schema.sql en un Postgres local (con supabase-stub.sql).
 * Verifican las reglas de acceso (RLS) y la función place_order.
 *
 *   DATABASE_URL=postgres://postgres@localhost:54329/postgres npm run test:db
 *
 * Crea una base temporal, la prueba y la borra.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';

const ADMIN_URL = process.env.DATABASE_URL || 'postgres://postgres@localhost:54329/postgres';
const DB = `catering_test_${process.pid}`;
let admin; // conexión como superusuario a la base de prueba
let pool;
let ana, beto, jefa;

const sql = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

before(async () => {
  const root = new pg.Client(ADMIN_URL);
  await root.connect();
  await root.query(`create database ${DB}`);
  await root.end();
  const url = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);
  admin = new pg.Client(url);
  await admin.connect();
  for (const f of ['test/supabase-stub.sql', 'schema.sql', 'storage.sql', 'seed.sql', 'notifications.sql']) await admin.query(sql(f));
  pool = new pg.Pool({ connectionString: url, max: 6 });
  ana = await newUser('ana@test.cl', 'Ana');
  beto = await newUser('beto@test.cl', 'Beto');
  jefa = await newUser('jefa@test.cl', 'Jefa', 'admin');
});

after(async () => {
  await pool?.end();
  await admin?.end();
  const root = new pg.Client(ADMIN_URL);
  await root.connect();
  await root.query(`drop database if exists ${DB} with (force)`);
  await root.end();
});

/** Corre fn como un usuario (uid) o como anónimo (null), igual que PostgREST. */
async function as(uid, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [
      uid ? 'authenticated' : 'anon',
      JSON.stringify(uid ? { sub: uid, role: 'authenticated' } : { role: 'anon' }),
    ]);
    const result = await fn(c);
    await c.query('commit');
    return result;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
const rows = async (uid, text, params) => (await as(uid, (c) => c.query(text, params))).rows;
const denied = (p) => assert.rejects(p, /permission denied|row-level security|violates/);

async function newUser(email, name, role = 'user') {
  const { rows: [u] } = await admin.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('name', $2::text)) returning id`,
    [email, name]
  );
  if (role === 'admin') await admin.query(`update profiles set role = 'admin' where id = $1`, [u.id]);
  return u.id;
}
const futureDate = (days) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return d.toISOString().slice(0, 10);
};
async function product(name) {
  return (await admin.query('select * from products where name = $1 order by price, id limit 1', [name])).rows[0];
}
async function menu(name) {
  return (await admin.query('select * from menus where name = $1', [name])).rows[0];
}
/** Pedido por menú. extras: [[nombreProducto, cantidad], ...] */
async function placeOrder(uid, { menuName = 'Almuerzo Peruano', people = 10, date, slot = '12:00', address = 'Calle Demo 123', extras = [], plan = 'deposit', waiters = 0 } = {}) {
  const m = await menu(menuName);
  const ex = [];
  for (const [n, q] of extras) ex.push({ productId: (await product(n)).id, quantity: q });
  const r = await rows(uid, 'select place_menu_order($1, $2, $3, $4, $5, $6, $7, $8) as r',
    [m.id, people, date, slot, address, JSON.stringify(ex), plan, waiters]);
  return r[0].r;
}
const stocks = async () => Object.fromEntries((await admin.query('select id, stock from products')).rows.map((r) => [r.id, r.stock]));


test('al registrarse se crea el perfil con rol user y su nombre', async () => {
  const [p] = await rows(ana, 'select name, role from profiles where id = $1', [ana]);
  assert.deepEqual(p, { name: 'Ana', role: 'user' });
});

test('un visitante ve el catálogo y los menús, pero no puede escribir ni pedir', async () => {
  assert.equal((await rows(null, 'select count(*)::int as n from products'))[0].n, 14);
  assert.equal((await rows(null, 'select count(*)::int as n from menus'))[0].n, 5);
  assert.ok((await rows(null, 'select count(*)::int as n from menu_items'))[0].n >= 10);
  await denied(rows(null, `insert into products (name, price) values ('x', 1)`));
  await denied(rows(null, `insert into menus (name) values ('x')`));
  await denied(rows(null, 'select * from orders'));
  const m = await menu('Almuerzo Peruano');
  await denied(rows(null, `select place_menu_order($1, 10, current_date + 5, '12:00', 'Calle 123')`, [m.id]));
});

test('un cliente no puede hacerse admin, ni tocar productos o menús, ni ver cupos', async () => {
  await denied(rows(ana, `update profiles set role = 'admin' where id = $1`, [ana]));
  await denied(rows(ana, `insert into products (name, price) values ('x', 1)`));
  await denied(rows(ana, `insert into menus (name) values ('x')`));
  const p = await product('Arroz Chaufa');
  const updated = await rows(ana, 'update products set price = 1 where id = $1 returning id', [p.id]);
  assert.equal(updated.length, 0, 'el update no debe afectar filas');
  const m = await menu('Almuerzo Fusión');
  assert.equal((await rows(ana, 'update menus set min_people = 1 where id = $1 returning id', [m.id])).length, 0);
  await denied(rows(ana, 'insert into menu_items (menu_id, product_id, portions) values ($1, $2, 1)', [m.id, p.id]));
  await denied(rows(ana, 'select * from slot_bookings'));
  // puede editar su nombre
  await rows(ana, `update profiles set name = 'Ana María' where id = $1`, [ana]);
});

test('menús: precio por persona desde los productos; los inactivos solo los ve el admin', async () => {
  const m = await menu('Almuerzo Peruano');
  const expected = (await product('Papa a la Huancaína')).price + (await product('Arroz con Pollo')).price + (await product('Chicha Morada')).price;
  assert.equal((await rows(null, 'select menu_price_per_person($1) as v', [m.id]))[0].v, expected);
  // porciones fraccionarias
  await admin.query(`update menu_items set portions = 0.5 where menu_id = $1 and product_id = $2`, [m.id, (await product('Chicha Morada')).id]);
  assert.equal((await rows(null, 'select menu_price_per_person($1) as v', [m.id]))[0].v, expected - 1500);
  await admin.query(`update menu_items set portions = 1 where menu_id = $1`, [m.id]);
  // el admin crea un menú inactivo
  const [nuevo] = await rows(jefa, `insert into menus (name, service_type, active) values ('Coffee interno', 'CoffeeBreak', false) returning id`);
  await rows(jefa, 'insert into menu_items (menu_id, product_id, portions) values ($1, $2, 2)', [nuevo.id, (await product('Chicha Morada')).id]);
  assert.equal((await rows(ana, 'select * from menus where id = $1', [nuevo.id])).length, 0);
  assert.equal((await rows(jefa, 'select * from menus where id = $1', [nuevo.id])).length, 1);
  await assert.rejects(rows(ana, `select place_menu_order($1, 10, $2, '12:00', 'Calle 123')`, [nuevo.id, futureDate(30)]), /ya no está disponible/);
});

test('pedido por menú: total = menú × personas + extras; descuenta stock de extras y ocupa cupo', async () => {
  const before = await stocks();
  const m = await menu('Almuerzo Peruano');
  const perPerson = (await rows(null, 'select menu_price_per_person($1) as v', [m.id]))[0].v;
  const agua = await product('cocacola');
  const date = futureDate(20);
  const r = await placeOrder(ana, { people: 25, date, extras: [['cocacola', 10], ['cocacola', 2], ['Chicha Morada', 5]] });
  const extrasTotal = agua.price * 12 + (await product('Chicha Morada')).price * 5;
  assert.equal(r.total, perPerson * 25 + extrasTotal);
  assert.equal(r.dueNow, Math.ceil(r.total / 2));
  assert.equal(r.paymentPlan, 'deposit');
  const after = await stocks();
  assert.equal(after[agua.id], before[agua.id] - 12, 'extras descuentan stock (cantidades sumadas)');
  assert.equal(after[(await product('Arroz con Pollo')).id], before[(await product('Arroz con Pollo')).id], 'los platos del menú no');
  const [order] = await rows(ana, 'select * from orders where id = $1', [r.id]);
  assert.equal(order.user_name, 'Ana María');
  assert.equal(order.menu_name, 'Almuerzo Peruano');
  assert.equal(order.service_type, 'Lunch');
  assert.equal(order.price_per_person, perPerson);
  assert.equal(order.items.length, 3);
  assert.equal(order.extras.length, 2);
  assert.equal(order.amount_paid, 0);
  // pago total por adelantado
  const full = await placeOrder(ana, { people: 10, date, slot: '14:00', plan: 'full' });
  assert.equal(full.dueNow, full.total);
  // otros no lo ven; el admin sí
  assert.equal((await rows(beto, 'select * from orders where id = $1', [r.id])).length, 0);
  assert.equal((await rows(jefa, 'select * from orders where id = $1', [r.id])).length, 1);
});

test('nadie crea pedidos directo; el cliente no cambia estado ni pagos; el admin sí', async () => {
  await denied(
    rows(ana, `insert into orders (user_id, event_date, delivery_time, address, people_count, items, total)
               values ($1, current_date + 3, '12:00', 'Calle 123', 1, '[]', 1)`, [ana])
  );
  const [o] = await rows(ana, 'select id, total from orders limit 1');
  assert.equal((await rows(ana, `update orders set status = 'Delivered' where id = $1 returning id`, [o.id])).length, 0);
  assert.equal((await rows(ana, `update orders set amount_paid = total where id = $1 returning id`, [o.id])).length, 0);
  await denied(rows(jefa, `update orders set total = 1 where id = $1`, [o.id]));
  await rows(jefa, `update orders set status = 'Confirmed', amount_paid = $2 where id = $1`, [o.id, Math.ceil(o.total / 2)]);
  const [after] = await rows(ana, 'select status, amount_paid from orders where id = $1', [o.id]);
  assert.deepEqual(after, { status: 'Confirmed', amount_paid: Math.ceil(o.total / 2) });
  await assert.rejects(rows(jefa, `update orders set amount_paid = total + 1 where id = $1`, [o.id]), /amount_paid/);
});

test('validaciones del pedido', async () => {
  const date = futureDate(21);
  await assert.rejects(placeOrder(beto, { date, people: 9 }), /10 personas o más/);
  await assert.rejects(placeOrder(beto, { date, people: 0 }), /personas inválido/);
  await assert.rejects(placeOrder(beto, { date, slot: '11:00' }), /Horario inválido/);
  await assert.rejects(placeOrder(beto, { date, address: 'abc' }), /Dirección inválida/);
  await assert.rejects(placeOrder(beto, { date, plan: 'gratis' }), /Forma de pago inválida/);
  await assert.rejects(placeOrder(beto, { date, extras: [['Hamburguesa', 0]] }), /Cantidad inválida/);
  await assert.rejects(placeOrder(beto, { date: futureDate(-1) }), /ya no está disponible/);
  const m = await menu('Almuerzo Peruano');
  await assert.rejects(
    rows(beto, `select place_menu_order($1, 10, $2, '12:00', 'Calle 123', $3)`,
      [m.id, date, JSON.stringify([{ productId: '00000000-0000-0000-0000-000000000000', quantity: 1 }])]),
    /extra ya no existe/);
  assert.deepEqual(await rows(beto, 'select available_times($1) as t', [futureDate(-1)]).then((r) => r[0].t), []);
  assert.equal((await admin.query('select count(*)::int as n from slot_bookings where event_date = $1', [date])).rows[0].n, 0);
});

test('sin stock suficiente de un extra no cambia nada', async () => {
  const p = await product('Pollo Crispy');
  await admin.query('update products set stock = 1 where id = $1', [p.id]);
  const date = futureDate(22);
  await assert.rejects(placeOrder(beto, { date, extras: [['Pollo Crispy', 2]] }), /No hay stock suficiente de "Pollo Crispy"/);
  assert.equal((await product('Pollo Crispy')).stock, 1);
  assert.equal((await admin.query('select count(*)::int as n from slot_bookings where event_date = $1', [date])).rows[0].n, 0);
});

test('máximo 2 pedidos por horario', async () => {
  const date = futureDate(23);
  for (const uid of [ana, beto]) await placeOrder(uid, { date, slot: '14:00' });
  const times = (await rows(ana, 'select available_times($1) as t', [date]))[0].t;
  assert.ok(!times.includes('14:00') && times.includes('12:00'));
  await assert.rejects(placeOrder(ana, { date, slot: '14:00' }), /ya no está disponible/);
});

test('concurrencia: dos pedidos por la última unidad de un extra, solo uno gana', async () => {
  const p = await product('Caldo de Gallina');
  await admin.query('update products set stock = 1 where id = $1', [p.id]);
  const date = futureDate(24);
  const results = await Promise.allSettled([
    placeOrder(ana, { date, slot: '16:00', extras: [['Caldo de Gallina', 1]] }),
    placeOrder(beto, { date, slot: '18:00', extras: [['Caldo de Gallina', 1]] }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await product('Caldo de Gallina')).stock, 0);
});

test('imágenes: solo el admin sube al bucket de productos', async () => {
  await denied(rows(ana, `insert into storage.objects (bucket_id, name) values ('product-images', 'x.jpg')`));
  await rows(jefa, `insert into storage.objects (bucket_id, name) values ('product-images', 'y.jpg')`);
});

test('admin por lista: solo con el correo confirmado, y nadie lee los ajustes', async () => {
  await admin.query(`insert into app_settings (key, value) values ('admin_emails', 'Jefe@Test.cl, otra@test.cl')
    on conflict (key) do update set value = excluded.value`);
  const jefe = await newUser('jefe@test.cl', 'Jefe');
  const role = async (id) => (await admin.query('select role from profiles where id = $1', [id])).rows[0].role;
  assert.equal(await role(jefe), 'user', 'sin confirmar el correo no es admin');
  await admin.query('update auth.users set email_confirmed_at = now() where id = $1', [jefe]);
  assert.equal(await role(jefe), 'admin');
  // registrado ya confirmado (p. ej. con la confirmación desactivada)
  const { rows: [o] } = await admin.query(
    `insert into auth.users (email, email_confirmed_at) values ('otra@test.cl', now()) returning id`);
  assert.equal(await role(o.id), 'admin');
  // confirmar a alguien fuera de la lista no da permisos
  await admin.query('update auth.users set email_confirmed_at = now() where id = $1', [beto]);
  assert.equal(await role(beto), 'user');
  await denied(rows(ana, 'select * from app_settings'));
  await denied(rows(jefa, 'select * from notification_log'));
  await denied(rows(ana, `select notify_event('welcome', 'x')`));
});

test('correos: avisos de bienvenida, pedido nuevo, cambio de estado y pago', async () => {
  const calls = async () => (await admin.query('select url, body, headers from net.calls order by id')).rows;
  await admin.query('delete from net.calls');
  await admin.query(`delete from app_settings where key = 'notify_url'`);
  // sin notify_url configurada no se envía nada (y el pedido funciona igual)
  await placeOrder(beto, { date: futureDate(40), slot: '16:00' });
  assert.equal((await calls()).length, 0);

  await admin.query(`insert into app_settings (key, value) values ('notify_url', 'https://x.test/functions/v1/notify')`);
  const secret = (await admin.query(`select value from app_settings where key = 'notify_secret'`)).rows[0].value;
  assert.ok(secret.length >= 32);

  const nuevo = await newUser('nuevo@test.cl', 'Nuevo');
  await admin.query('update auth.users set email_confirmed_at = now() where id = $1', [nuevo]);
  await admin.query('update auth.users set email_confirmed_at = now() where id = $1', [nuevo]); // sin repetir

  const r = await placeOrder(beto, { date: futureDate(41), slot: '16:00' });
  await rows(jefa, `update orders set status = 'Confirmed' where id = $1`, [r.id]);
  await rows(jefa, `update orders set amount_paid = 1000 where id = $1`, [r.id]);
  await rows(jefa, `update orders set amount_paid = 500 where id = $1`, [r.id]); // corrección a la baja: sin aviso
  await rows(jefa, `update orders set address = address where id = $1`, [r.id]).catch(() => {}); // no es cambio de estado

  const got = await calls();
  assert.deepEqual(got.map((c) => c.body), [
    { kind: 'welcome', ref: nuevo },
    { kind: 'order_created', ref: r.id },
    { kind: 'order_status', ref: `${r.id}:Confirmed` },
    { kind: 'payment', ref: `${r.id}:1000` },
  ]);
  for (const c of got) {
    assert.equal(c.url, 'https://x.test/functions/v1/notify');
    assert.equal(c.headers['x-notify-secret'], secret);
  }
});

/** Como la Edge Function (clave de servicio). */
async function asService(text, params) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('role', 'service_role', true)`);
    const r = await c.query(text, params);
    await c.query('commit');
    return r.rows;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

test('pagos: datos bancarios, Mercado Pago (monto, una vez por pago, tope) y aviso de transferencia', async () => {
  // datos de pago: el cliente los lee, solo el admin los cambia, el visitante no los ve
  await denied(rows(null, 'select * from payment_settings'));
  assert.equal((await rows(ana, `update payment_settings set bank_name = 'X' returning id`)).length, 0);
  await rows(jefa, `update payment_settings set bank_name = 'Banco Uno', account_number = '123', holder_name = 'Catering SpA'`);
  assert.equal((await rows(ana, 'select bank_name from payment_settings'))[0].bank_name, 'Banco Uno');

  // el navegador nunca registra pagos ni prepara cobros
  const r = await placeOrder(ana, { date: futureDate(50), slot: '10:00' });
  await denied(rows(ana, `select record_online_payment($1, 'mercadopago', '1', 1000)`, [r.id]));
  await denied(rows(ana, `select prepare_online_payment($1, $2, 'due')`, [r.id, ana]));

  const prep = (uid, mode = 'due') => asService('select prepare_online_payment($1, $2, $3) as p', [r.id, uid, mode]).then((x) => x[0].p);
  const record = (ext, amount) =>
    asService(`select record_online_payment($1, 'mercadopago', $2, $3) as p`, [r.id, ext, amount]).then((x) => x[0].p);

  await assert.rejects(prep(ana), /Mercado Pago no está disponible/);
  await rows(jefa, 'update payment_settings set mercadopago_enabled = true');
  await assert.rejects(prep(beto), /Pedido no encontrado/);
  await assert.rejects(prep(ana, 'mucho'), /Monto a pagar inválido/);
  const deposit = Math.ceil(r.total / 2);
  assert.equal((await prep(ana)).amount, deposit);
  assert.equal((await prep(ana, 'all')).amount, r.total);

  assert.deepEqual(await record('mp-1', deposit), { recorded: true, amountPaid: deposit });
  assert.deepEqual(await record('mp-1', deposit), { recorded: false, amountPaid: deposit }); // aviso repetido
  assert.equal((await prep(ana)).amount, r.total - deposit); // ahora toca el saldo

  // el cliente ve sus pagos; otro cliente no
  assert.equal((await rows(ana, 'select amount from payments where order_id = $1', [r.id]))[0].amount, deposit);
  assert.equal((await rows(beto, 'select * from payments where order_id = $1', [r.id])).length, 0);

  // aviso de transferencia: solo el dueño; avisa al admin; se limpia al registrar el pago
  await admin.query('delete from net.calls');
  await assert.rejects(rows(beto, 'select report_transfer($1)', [r.id]), /Pedido no encontrado/);
  await rows(ana, 'select report_transfer($1)', [r.id]);
  const [o1] = await rows(jefa, 'select transfer_reported_at from orders where id = $1', [r.id]);
  assert.ok(o1.transfer_reported_at);
  const kinds = (await admin.query('select body from net.calls order by id')).rows.map((c) => c.body.kind);
  assert.deepEqual(kinds, ['transfer_reported']);

  assert.deepEqual(await record('mp-2', r.total), { recorded: true, amountPaid: r.total }); // tope en el total
  const [o2] = await rows(ana, 'select amount_paid, transfer_reported_at from orders where id = $1', [r.id]);
  assert.deepEqual(o2, { amount_paid: r.total, transfer_reported_at: null });
  await assert.rejects(prep(ana), /ya está pagado/);
  await assert.rejects(rows(ana, 'select report_transfer($1)', [r.id]), /ya está pagado/);
});

// ---------- operación: cupos por personas, garzones, cancelaciones y hoja del día ----------
const OPS_DEFAULTS = { max_orders_per_slot: 2, max_people_per_slot: 120, max_people_per_day: 300, waiters_available: 4, people_per_waiter: 20, waiter_price: 40000 };
const opsSet = (patch) => {
  const keys = Object.keys(patch);
  return admin.query(`update ops_settings set ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}`, Object.values(patch));
};
const times = async (uid, date, people) => (await rows(uid, 'select available_times($1, $2) as t', [date, people]))[0].t;

test('valores de partida de la operación; el cliente los lee pero no los cambia', async () => {
  const [cfg] = await rows(ana, 'select * from ops_settings');
  for (const [k, v] of Object.entries(OPS_DEFAULTS)) assert.equal(cfg[k], v, k);
  assert.equal((await rows(ana, 'update ops_settings set waiter_price = 1 returning id')).length, 0);
  await denied(rows(null, 'select * from ops_settings'));
  await rows(jefa, 'update ops_settings set waiter_price = 45000');
  assert.equal((await rows(ana, 'select waiter_price from ops_settings'))[0].waiter_price, 45000);
  await opsSet(OPS_DEFAULTS);
});

test('cupo por personas: por horario y por día, no solo por cantidad de pedidos', async () => {
  await opsSet({ max_people_per_slot: 50, max_people_per_day: 80 });
  try {
    const date = futureDate(40);
    await placeOrder(ana, { date, slot: '12:00', people: 40 });
    const t = await times(beto, date, 20);
    assert.ok(!t.includes('12:00') && t.includes('14:00'), 'el 12:00 no tiene lugar para 20 más');
    assert.ok((await times(beto, date, 10)).includes('12:00'), 'sí para 10 más');
    await assert.rejects(placeOrder(beto, { date, slot: '12:00', people: 20 }), /ya no está disponible/);
    await placeOrder(beto, { date, slot: '14:00', people: 30 });
    // quedan 10 personas para todo el día
    assert.deepEqual(await times(beto, date, 11), []);
    await assert.rejects(placeOrder(beto, { date, slot: '16:00', people: 11 }), /ya no está disponible/);
    await assert.rejects(placeOrder(beto, { date: futureDate(41), people: 60 }), /Para más de 50 personas escríbenos/);
    const [b] = (await admin.query("select count, people from slot_bookings where event_date = $1 and delivery_time = '12:00'", [date])).rows;
    assert.deepEqual(b, { count: 1, people: 40 });
  } finally {
    await opsSet(OPS_DEFAULTS);
  }
});

test('concurrencia: dos pedidos por el último lugar de personas del horario, solo uno gana', async () => {
  await opsSet({ max_people_per_slot: 30 });
  try {
    const date = futureDate(42);
    const results = await Promise.allSettled([
      placeOrder(ana, { date, slot: '18:00', people: 20 }),
      placeOrder(beto, { date, slot: '18:00', people: 20 }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await admin.query("select people from slot_bookings where event_date = $1 and delivery_time = '18:00'", [date])).rows[0].people, 20);
  } finally {
    await opsSet(OPS_DEFAULTS);
  }
});

test('garzones: se suman al total y no se piden más de los que quedan ese día', async () => {
  const date = futureDate(43);
  const m = await menu('Almuerzo Peruano');
  const perPerson = (await rows(null, 'select menu_price_per_person($1) as v', [m.id]))[0].v;
  const r = await placeOrder(ana, { date, people: 30, waiters: 3 });
  assert.equal(r.total, perPerson * 30 + 3 * 40000);
  assert.equal(r.waiters, 3);
  const [o] = await rows(ana, 'select waiters, waiter_price from orders where id = $1', [r.id]);
  assert.deepEqual(o, { waiters: 3, waiter_price: 40000 });
  assert.equal((await rows(beto, 'select waiters_left($1) as n', [date]))[0].n, 1);
  await assert.rejects(placeOrder(beto, { date, slot: '14:00', waiters: 2 }), /queda 1 garzón disponible/);
  await placeOrder(beto, { date, slot: '14:00', waiters: 1 });
  await assert.rejects(placeOrder(beto, { date, slot: '16:00', waiters: 1 }), /no quedan garzones/);
  await assert.rejects(placeOrder(beto, { date: futureDate(44), waiters: -1 }), /garzones inválida/);
  const sin = await placeOrder(beto, { date: futureDate(44) });
  assert.equal(sin.total, perPerson * 10, 'sin garzones no cambia el precio');
});

test('cancelar libera el horario, las personas, los garzones y el stock de los extras; no se reabre', async () => {
  const date = futureDate(45);
  const stockBefore = (await product('Chicha Morada')).stock;
  const r = await placeOrder(ana, { date, slot: '10:00', people: 25, waiters: 2, extras: [['Chicha Morada', 4]] });
  await placeOrder(beto, { date, slot: '10:00' });
  assert.ok(!(await times(ana, date, 1)).includes('10:00'), 'horario lleno con 2 pedidos');
  assert.equal((await product('Chicha Morada')).stock, stockBefore - 4);
  await rows(jefa, "update orders set status = 'Cancelled' where id = $1", [r.id]);
  assert.ok((await times(ana, date, 1)).includes('10:00'), 'el horario vuelve a estar disponible');
  const [b] = (await admin.query("select count, people from slot_bookings where event_date = $1 and delivery_time = '10:00'", [date])).rows;
  assert.deepEqual(b, { count: 1, people: 10 });
  assert.equal((await product('Chicha Morada')).stock, stockBefore);
  assert.equal((await rows(ana, 'select waiters_left($1) as n', [date]))[0].n, 4);
  await assert.rejects(rows(jefa, "update orders set status = 'Pending' where id = $1", [r.id]), /no se puede reabrir/);
  // otros cambios de estado no tocan el cupo
  const o2 = await placeOrder(ana, { date, slot: '12:00', people: 12 });
  await rows(jefa, "update orders set status = 'Confirmed' where id = $1", [o2.id]);
  await rows(jefa, "update orders set status = 'InProgress' where id = $1", [o2.id]);
  assert.equal((await admin.query("select people from slot_bookings where event_date = $1 and delivery_time = '12:00'", [date])).rows[0].people, 12);
});

test('hoja del día: platos a preparar, lo que falta, garzones y compras desde las recetas', async () => {
  const date = futureDate(46);
  const arroz = await product('Arroz con Pollo');
  const chicha = await product('Chicha Morada');
  await admin.query('update products set stock = 20 where id = $1', [arroz.id]);
  await placeOrder(ana, { date, slot: '12:00', people: 15, waiters: 1 });
  await placeOrder(beto, { date, slot: '14:00', people: 10, extras: [['Chicha Morada', 3]] });
  const cancelada = await placeOrder(beto, { date, slot: '16:00', people: 50 });
  await rows(jefa, "update orders set status = 'Cancelled' where id = $1", [cancelada.id]);
  // recetas: el admin las carga; el cliente no las ve
  await rows(jefa, "insert into recipe_items (product_id, ingredient, unit, quantity) values ($1, 'Arroz', 'g', 120), ($1, 'Pollo', 'kg', 0.25)", [arroz.id]);
  await rows(jefa, "insert into recipe_items (product_id, ingredient, unit, quantity) values ($1, 'Maíz morado', 'g', 50)", [chicha.id]);
  await denied(rows(ana, "insert into recipe_items (product_id, ingredient, unit, quantity) values ($1, 'x', 'g', 1)", [arroz.id]));
  assert.equal((await rows(ana, 'select * from recipe_items')).length, 0);
  await assert.rejects(rows(ana, 'select day_sheet($1)', [date]), /permiso/);

  const sheet = (await rows(jefa, 'select day_sheet($1) as s', [date]))[0].s;
  assert.deepEqual(sheet.totals, { orders: 2, people: 25, waiters: 1 });
  assert.equal(sheet.orders.length, 2);
  assert.deepEqual(sheet.slots.find((s) => s.deliveryTime === '12:00'), { deliveryTime: '12:00', orders: 1, people: 15, waiters: 1 });
  assert.equal(sheet.slots.find((s) => s.deliveryTime === '16:00').people, 0, 'el cancelado no cuenta');
  const dish = (name) => sheet.dishes.find((d) => d.name === name);
  assert.deepEqual(dish('Arroz con Pollo'), {
    productId: arroz.id, name: 'Arroz con Pollo', menuPortions: 25, extraUnits: 0, total: 25, stock: 20, missing: 5, hasRecipe: true,
  });
  assert.equal(dish('Chicha Morada').menuPortions, 25);
  assert.equal(dish('Chicha Morada').extraUnits, 3);
  assert.equal(dish('Papa a la Huancaína').hasRecipe, false);
  const ing = Object.fromEntries(sheet.ingredients.map((i) => [i.ingredient, [Number(i.quantity), i.unit]]));
  assert.deepEqual(ing, { Arroz: [3, 'kg'], Pollo: [6.25, 'kg'], 'Maíz morado': [1.4, 'kg'] });
  // un día sin pedidos
  const empty = (await rows(jefa, 'select day_sheet($1) as s', [futureDate(90)]))[0].s;
  assert.deepEqual(empty.totals, { orders: 0, people: 0, waiters: 0 });
  assert.deepEqual(empty.dishes, []);
});
