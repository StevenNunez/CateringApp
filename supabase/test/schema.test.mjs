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
const PHONE = '+56 9 1234 5678';
async function placeOrder(uid, { menuName = 'Almuerzo Peruano', people = 10, date, slot = '12:00', address = 'Calle Demo 123', extras = [], plan = 'deposit', phone = PHONE, notes = null } = {}) {
  const m = await menu(menuName);
  const ex = [];
  for (const [n, q] of extras) ex.push({ productId: (await product(n)).id, quantity: q });
  const r = await rows(uid, 'select place_menu_order($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
    [m.id, people, date, slot, address, JSON.stringify(ex), plan, phone, notes]);
  return r[0].r;
}
const stocks = async () => Object.fromEntries((await admin.query('select id, stock from products')).rows.map((r) => [r.id, r.stock]));


test('al registrarse se crea el perfil con rol user y su nombre', async () => {
  const [p] = await rows(ana, 'select name, role from profiles where id = $1', [ana]);
  assert.deepEqual(p, { name: 'Ana', role: 'user' });
});

test('un visitante ve el catálogo y los menús, pero no puede escribir ni pedir', async () => {
  assert.equal((await rows(null, 'select count(*)::int as n from products'))[0].n, 18); // 14 + garzón + desechables, vajilla completa y mantel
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
    rows(beto, `select place_menu_order($1, 10, $2, '12:00', 'Calle 123', $3, 'deposit', $4)`,
      [m.id, date, JSON.stringify([{ productId: '00000000-0000-0000-0000-000000000000', quantity: 1 }]), PHONE]),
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

test('el admin no hace pedidos; menú a tu medida y garzones', async () => {
  const m = await menu('Almuerzo Peruano');
  await assert.rejects(
    rows(jefa, `select place_menu_order($1, 10, $2, '14:00', 'Calle 123')`, [m.id, futureDate(60)]),
    /administradores no hacen pedidos/
  );
  await denied(rows(ana, `select create_order_internal($1, null, 'x', 'Lunch', '[]', 1, 10, $2, '12:00', 'Calle 123', '[]', 'deposit', '+56 9 1234 5678', null)`,
    [ana, futureDate(60)]));

  const chaufa = await product('Arroz Chaufa');
  const chicha = await product('Chicha Morada');
  const garzon = (await admin.query(`select * from products where category = 'Service'`)).rows[0];
  const custom = (uid, items, people = 12, extras = [], slot = '10:00', date = futureDate(61)) =>
    rows(uid, `select place_custom_order('Lunch', $1, $2, $3, $4, 'Calle Demo 123', $5, 'deposit', '+56 9 1234 5678') as r`,
      [JSON.stringify(items), people, date, slot, JSON.stringify(extras)]).then((x) => x[0].r);

  await assert.rejects(custom(jefa, [{ productId: chaufa.id, portions: 1 }]), /administradores/);
  await assert.rejects(custom(ana, []), /al menos un plato/);
  await assert.rejects(custom(ana, [{ productId: chaufa.id, portions: 1 }], 5), /10 personas o más/);
  await assert.rejects(custom(ana, [{ productId: chaufa.id, portions: 0.3 }]), /½ en ½/);
  await assert.rejects(custom(ana, [{ productId: garzon.id, portions: 1 }]), /ya no está disponible/);
  await assert.rejects(
    custom(ana, [{ productId: chaufa.id, portions: 1 }, { productId: chaufa.id, portions: 1 }]), /repetidos/);

  const before = await stocks();
  const r = await custom(ana, [{ productId: chaufa.id, portions: 1.5 }, { productId: chicha.id, portions: 1 }], 12,
    [{ productId: garzon.id, quantity: 2 }]);
  const perPerson = Math.round(chaufa.price * 1.5 + chicha.price);
  assert.equal(r.total, perPerson * 12 + garzon.price * 2);
  const [o] = await rows(ana, 'select menu_id, menu_name, service_type, price_per_person, items, extras from orders where id = $1', [r.id]);
  assert.equal(o.menu_id, null);
  assert.equal(o.menu_name, 'Menú a tu medida');
  assert.equal(o.price_per_person, perPerson);
  assert.equal(o.items.length, 2);
  assert.equal(o.extras[0].category, 'Service');
  // los platos del menú y los garzones no descuentan stock
  assert.deepEqual(await stocks(), before);
});

test('costos: solo el admin ve y edita ingredientes, recetas, garzones y gastos', async () => {
  const chaufa = await product('Arroz Chaufa');
  // clientes y anónimos no ven ni tocan nada
  assert.equal((await rows(ana, 'select * from ingredients')).length, 0);
  await denied(rows(ana, `insert into ingredients (name, unit, cost_per_unit) values ('Arroz', 'kg', 1690)`));
  await denied(rows(null, 'select * from ingredients'));
  assert.equal((await rows(ana, 'select * from cost_settings')).length, 0);
  await assert.rejects(rows(ana, `select save_recipe($1, '[]')`, [chaufa.id]), /Solo el administrador/);
  await denied(rows(ana, `insert into expenses (spent_on, description, amount) values (current_date, 'x', 1)`));

  const [arroz] = await rows(jefa, `insert into ingredients (name, unit, cost_per_unit) values ('Arroz', 'kg', 1690) returning id`);
  const [huevo] = await rows(jefa, `insert into ingredients (name, unit, cost_per_unit) values ('Huevo', 'un', 200) returning id`);
  // el nombre no se repite (ni con otras mayúsculas o espacios)
  await assert.rejects(rows(jefa, `insert into ingredients (name, unit) values (' arroz ', 'kg')`), /duplicate|unique/);
  await assert.rejects(rows(jefa, `insert into ingredients (name, unit) values ('Sal', 'saco')`), /check/);

  await rows(jefa, `select save_recipe($1, $2)`, [chaufa.id, JSON.stringify([
    { ingredientId: arroz.id, quantity: 120 }, { ingredientId: huevo.id, quantity: 0.5 }, { ingredientId: huevo.id, quantity: 0.5 },
  ])]);
  let recipe = await rows(jefa, 'select ingredient_id, quantity from recipe_items where product_id = $1 order by quantity', [chaufa.id]);
  assert.deepEqual(recipe.map((r) => Number(r.quantity)), [1, 120]); // el huevo repetido se suma
  // cantidad inválida: no cambia nada (todo o nada)
  await assert.rejects(rows(jefa, `select save_recipe($1, $2)`, [chaufa.id, JSON.stringify([{ ingredientId: arroz.id, quantity: 0 }])]), /check/);
  assert.equal((await rows(jefa, 'select * from recipe_items where product_id = $1', [chaufa.id])).length, 2);
  // borrar un ingrediente lo quita de las recetas
  await rows(jefa, 'delete from ingredients where id = $1', [huevo.id]);
  recipe = await rows(jefa, 'select ingredient_id from recipe_items where product_id = $1', [chaufa.id]);
  assert.deepEqual(recipe.map((r) => r.ingredient_id), [arroz.id]);

  await rows(jefa, 'update cost_settings set waiter_cost = 25000');
  assert.equal((await rows(jefa, 'select waiter_cost from cost_settings'))[0].waiter_cost, 25000);
  await rows(ana, 'update cost_settings set waiter_cost = 1'); // RLS: no afecta filas
  assert.equal((await admin.query('select waiter_cost from cost_settings')).rows[0].waiter_cost, 25000);

  await rows(jefa, `insert into expenses (spent_on, description, amount) values (current_date, 'Gas', 15000)`);
  assert.equal((await rows(ana, 'select * from expenses')).length, 0);
  assert.equal((await rows(jefa, 'select * from expenses')).length, 1);
});

test('cómo se sirve: vajilla por persona (una sola), manteles por unidad, sin stock', async () => {
  const chaufa = await product('Arroz Chaufa');
  const desech = await product('Desechables');
  const vajilla = await product('Vajilla completa');
  const mantel = await product('Mantel');
  assert.deepEqual([desech.category, vajilla.category, mantel.category], ['Tableware', 'Tableware', 'Rental']);
  const custom = (items, extras, people = 24, slot = '12:00') =>
    rows(ana, `select place_custom_order('Lunch', $1, $2, $3, $4, 'Calle Demo 123', $5, 'deposit', '+56 9 1234 5678') as r`,
      [JSON.stringify(items), people, futureDate(70), slot, JSON.stringify(extras)]).then((x) => x[0].r);
  const dish = [{ productId: chaufa.id, portions: 1 }];

  await assert.rejects(custom(dish, [{ productId: desech.id, quantity: 24 }, { productId: vajilla.id, quantity: 24 }]), /una sola forma de servir/);
  await assert.rejects(custom([{ productId: vajilla.id, portions: 1 }], []), /ya no está disponible/); // no es un plato

  const before = await stocks();
  // la vajilla se cobra por cada persona aunque el cliente mande otra cantidad
  const r = await custom(dish, [{ productId: vajilla.id, quantity: 1 }, { productId: mantel.id, quantity: 3 }]);
  assert.equal(r.total, chaufa.price * 24 + vajilla.price * 24 + mantel.price * 3);
  const [o] = await rows(ana, 'select extras from orders where id = $1', [r.id]);
  assert.deepEqual(o.extras.map((e) => [e.name, e.quantity, e.category]).sort(),
    [['Mantel', 3, 'Rental'], ['Vajilla completa', 24, 'Tableware']]);
  assert.deepEqual(await stocks(), before); // ni vajilla ni manteles descuentan stock
  // más de 1000 personas: la vajilla igual se cobra por persona
  const big = await custom(dish, [{ productId: desech.id, quantity: 1 }], 1500, '14:00');
  assert.equal(big.total, (chaufa.price + desech.price) * 1500);
});

test('teléfono de contacto obligatorio e indicaciones para el servicio', async () => {
  const date = futureDate(80);
  await assert.rejects(placeOrder(ana, { date, phone: null }), /teléfono de contacto válido/);
  await assert.rejects(placeOrder(ana, { date, phone: '1234' }), /teléfono de contacto válido/);
  await assert.rejects(placeOrder(ana, { date, notes: 'x'.repeat(501) }), /hasta 500 caracteres/);
  const r = await placeOrder(ana, { date, phone: ' +56 9 8765 4321 ', notes: '  2 celíacos. Piso 3, preguntar por Marta.  ' });
  const [o] = await rows(ana, 'select contact_phone, notes from orders where id = $1', [r.id]);
  assert.deepEqual(o, { contact_phone: '+56 9 8765 4321', notes: '2 celíacos. Piso 3, preguntar por Marta.' });
  const r2 = await placeOrder(ana, { date, slot: '14:00', notes: '   ' });
  assert.equal((await rows(ana, 'select notes from orders where id = $1', [r2.id]))[0].notes, null);
});

test('máximo de personas por día: el día lleno no ofrece horarios y no se puede pasar el límite', async () => {
  const date = futureDate(90);
  // Solo el admin cambia los ajustes del servicio.
  assert.equal((await rows(ana, 'update cost_settings set max_people_per_day = 1 where id returning id')).length, 0);
  await denied(rows(ana, 'select day_people_left($1)', [date]));
  await rows(jefa, 'update cost_settings set max_people_per_day = 25, setup_minutes = 45 where id');
  try {
    await placeOrder(ana, { date, people: 15 });
    await assert.rejects(placeOrder(beto, { date, slot: '14:00', people: 11 }), /solo podemos atender 10 personas más/);
    // Dos pedidos a la vez por los últimos 10 cupos: solo uno entra.
    const results = await Promise.allSettled([
      placeOrder(ana, { date, slot: '16:00', people: 10 }),
      placeOrder(beto, { date, slot: '18:00', people: 10 }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    // Según qué validación corra primero, el perdedor ve "día completo" u "horario ya no disponible"; ambas son correctas.
    assert.match(results.find((r) => r.status === 'rejected').reason.message, /ya está completo|ya no está disponible/);
    assert.deepEqual((await rows(ana, 'select available_times($1) as t', [date]))[0].t, []);
    // Un pedido cancelado libera cupo.
    await admin.query(`update orders set status = 'Cancelled' where event_date = $1 and people_count = 10`, [date]);
    assert.ok((await rows(ana, 'select available_times($1) as t', [date]))[0].t.length > 0);
  } finally {
    await admin.query('update cost_settings set max_people_per_day = 0, setup_minutes = 30');
  }
});

test('servicio: el admin anota viaje y retiro; el cliente no', async () => {
  const r = await placeOrder(ana, { date: futureDate(91), extras: [['Vajilla completa', 1], ['Mantel', 2]] });
  assert.equal((await rows(ana, 'update orders set travel_minutes = 30 where id = $1 returning id', [r.id])).length, 0);
  await rows(jefa, `update orders set travel_minutes = 40, pickup_status = 'missing', pickup_notes = '3 vasos rotos', loss_charge = 6000 where id = $1`, [r.id]);
  const [o] = await rows(ana, 'select travel_minutes, pickup_status, pickup_notes, loss_charge from orders where id = $1', [r.id]);
  assert.deepEqual(o, { travel_minutes: 40, pickup_status: 'missing', pickup_notes: '3 vasos rotos', loss_charge: 6000 });
  await assert.rejects(rows(jefa, `update orders set pickup_status = 'perdido' where id = $1`, [r.id]), /pickup_status/);
  await assert.rejects(rows(jefa, `update orders set travel_minutes = 601 where id = $1`, [r.id]), /travel_minutes/);
  await assert.rejects(rows(jefa, `update orders set loss_charge = -1 where id = $1`, [r.id]), /loss_charge/);
  // Vajilla completa y mantel se retiran; desechables no.
  const ret = (await admin.query(`select name, returnable from products where category in ('Tableware', 'Rental') order by name`)).rows;
  assert.deepEqual(ret, [{ name: 'Desechables', returnable: false }, { name: 'Mantel', returnable: true }, { name: 'Vajilla completa', returnable: true }]);
});

test('personal: solo el admin ve y asigna su equipo', async () => {
  const [s1] = await rows(jefa, `insert into staff (name, phone, role) values ('Pedro', '+56 9 1111 2222', 'waiter') returning id`);
  const [s2] = await rows(jefa, `insert into staff (name, role) values ('Rosa', 'driver') returning id`);
  await denied(rows(ana, `insert into staff (name) values ('Intruso')`));
  assert.equal((await rows(ana, 'select * from staff')).length, 0);
  await assert.rejects(rows(jefa, `insert into staff (name, role) values ('X', 'jefe')`), /role/);
  await assert.rejects(rows(jefa, `insert into staff (name) values ('   ')`), /name/);

  const r = await placeOrder(beto, { date: futureDate(92), extras: [['Servicio de garzón', 2]] });
  await assert.rejects(rows(ana, 'select set_order_staff($1, $2)', [r.id, [s1.id]]), /Solo el administrador/);
  await denied(rows(jefa, 'insert into order_staff (order_id, staff_id) values ($1, $2)', [r.id, s1.id]));
  await rows(jefa, 'select set_order_staff($1, $2)', [r.id, [s1.id, s2.id, s1.id]]);
  assert.equal((await rows(jefa, 'select count(*)::int n from order_staff where order_id = $1', [r.id]))[0].n, 2);
  assert.equal((await rows(beto, 'select * from order_staff')).length, 0);
  await assert.rejects(rows(jefa, 'select set_order_staff($1, $2)', [r.id, ['00000000-0000-0000-0000-000000000000']]), /ya no está en tu equipo/);
  await rows(jefa, 'select set_order_staff($1, $2)', [r.id, [s2.id]]);
  assert.deepEqual((await rows(jefa, 'select staff_id from order_staff where order_id = $1', [r.id])).map((x) => x.staff_id), [s2.id]);
  // Quitar a alguien del equipo lo quita de los servicios.
  await rows(jefa, 'delete from staff where id = $1', [s2.id]);
  assert.equal((await rows(jefa, 'select count(*)::int n from order_staff where order_id = $1', [r.id]))[0].n, 0);
});

test('cancelar libera el horario y devuelve el stock de los extras; un cancelado no se reabre', async () => {
  const date = futureDate(95);
  const coca = (await product('cocacola')).id;
  const before = (await stocks())[coca];
  const slotCount = async () =>
    (await admin.query('select count from slot_bookings where event_date = $1 and delivery_time = $2', [date, '12:00'])).rows[0]?.count;
  const r1 = await placeOrder(ana, { date, extras: [['cocacola', 3], ['Servicio de garzón', 1], ['Mantel', 2]] });
  await placeOrder(beto, { date });
  assert.equal(await slotCount(), 2);
  assert.ok(!(await rows(ana, 'select available_times($1) as t', [date]))[0].t.includes('12:00'));
  assert.equal((await stocks())[coca], before - 3);

  // Cambiar a otro estado no toca cupos ni stock.
  await rows(jefa, `update orders set status = 'Confirmed' where id = $1`, [r1.id]);
  assert.equal(await slotCount(), 2);

  await rows(jefa, `update orders set status = 'Cancelled' where id = $1`, [r1.id]);
  assert.equal(await slotCount(), 1);
  assert.equal((await stocks())[coca], before);
  assert.ok((await rows(ana, 'select available_times($1) as t', [date]))[0].t.includes('12:00'));
  await placeOrder(ana, { date }); // el horario liberado se puede volver a tomar

  // Cancelar dos veces no descuenta de nuevo; reabrir está prohibido.
  await rows(jefa, `update orders set status = 'Cancelled' where id = $1`, [r1.id]);
  assert.equal(await slotCount(), 2);
  await assert.rejects(rows(jefa, `update orders set status = 'Pending' where id = $1`, [r1.id]), /no se puede reabrir/);
  assert.equal((await stocks())[coca], before);
});

test('máximo de personas por horario: no ofrece el horario si el pedido no cabe y no se puede pasar', async () => {
  const date = futureDate(96);
  assert.equal((await rows(ana, 'update cost_settings set max_people_per_slot = 1 where id returning id')).length, 0);
  await denied(rows(ana, 'select slot_people_left($1, $2)', [date, '12:00']));
  await rows(jefa, 'update cost_settings set max_people_per_slot = 30 where id');
  try {
    await placeOrder(ana, { date, people: 20 });
    // 20 de 30 en las 12:00: caben 10 más, no 11.
    assert.ok((await rows(ana, 'select available_times($1, $2) as t', [date, 10]))[0].t.includes('12:00'));
    assert.ok(!(await rows(ana, 'select available_times($1, $2) as t', [date, 11]))[0].t.includes('12:00'));
    assert.ok((await rows(ana, 'select available_times($1, $2) as t', [date, 30]))[0].t.includes('14:00'));
    assert.deepEqual((await rows(ana, 'select available_times($1, $2) as t', [date, 31]))[0].t, []);
    await assert.rejects(placeOrder(beto, { date, people: 11 }), /A esa hora solo podemos atender 10 personas más/);
    await assert.rejects(placeOrder(beto, { date, people: 31, slot: '14:00' }), /Cada horario recibe hasta 30 personas/);
    // Dos pedidos de 20 a la vez en un horario de 30 vacío: solo uno entra.
    const results = await Promise.allSettled([
      placeOrder(ana, { date, people: 20, slot: '18:00' }),
      placeOrder(beto, { date, people: 20, slot: '18:00' }),
    ]);
    // Según quién llega segundo, el aviso dice que se llenó o cuántos lugares quedan.
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.match(results.find((r) => r.status === 'rejected').reason.message, /no está disponible|se acaba de llenar|solo podemos atender 10 personas más/);
    // Cancelar devuelve los lugares.
    await admin.query(`update orders set status = 'Cancelled' where event_date = $1 and people_count = 20 and delivery_time = '12:00'`, [date]);
    assert.ok((await rows(ana, 'select available_times($1, $2) as t', [date, 20]))[0].t.includes('12:00'));
  } finally {
    await admin.query('update cost_settings set max_people_per_slot = 0');
  }
});

test('recordatorio del día anterior: cuenta los pedidos de mañana y solo lo corre el sistema', async () => {
  const today = futureDate(120);
  const tomorrow = futureDate(121);
  const a = await placeOrder(ana, { date: tomorrow });
  const b = await placeOrder(beto, { date: tomorrow, slot: '14:00' });
  await admin.query(`update orders set status = 'Cancelled' where id = $1`, [b.id]);
  const [{ n }] = (await admin.query('select public.send_day_before_reminders($1) as n', [today])).rows;
  assert.equal(n, 1, 'solo el pedido no cancelado');
  assert.ok(a.id);
  await denied(rows(ana, 'select public.send_day_before_reminders($1)', [today]));
});

test('política de cancelación: la ve cualquiera, solo el admin la cambia y se valida', async () => {
  assert.deepEqual((await rows(null, 'select get_cancellation_policy() as p'))[0].p, { fullDays: 7, partialDays: 3, partialPercent: 50 });
  assert.equal((await rows(ana, 'update payment_settings set cancel_full_days = 1 where id returning id')).length, 0);
  await assert.rejects(rows(jefa, 'update payment_settings set cancel_partial_days = 9 where id'), /violates check/);
  await assert.rejects(rows(jefa, 'update payment_settings set cancel_partial_percent = 101 where id'), /violates check/);
  await rows(jefa, 'update payment_settings set cancel_full_days = 10, cancel_partial_days = 5, cancel_partial_percent = 30 where id');
  try {
    assert.deepEqual((await rows(ana, 'select get_cancellation_policy() as p'))[0].p, { fullDays: 10, partialDays: 5, partialPercent: 30 });
  } finally {
    await rows(jefa, 'update payment_settings set cancel_full_days = 7, cancel_partial_days = 3, cancel_partial_percent = 50 where id');
  }
});

test('cancelar guarda la fecha; quién canceló y la devolución los anota el admin, sin pasar lo pagado', async () => {
  const o = await placeOrder(ana, { date: futureDate(97) });
  await rows(jefa, 'update orders set amount_paid = 10000 where id = $1', [o.id]);
  assert.equal((await rows(jefa, 'select cancelled_at from orders where id = $1', [o.id]))[0].cancelled_at, null);
  await rows(jefa, `update orders set status = 'Cancelled', cancelled_by = 'customer', refund_amount = 5000 where id = $1`, [o.id]);
  const [c] = await rows(ana, 'select cancelled_at, cancelled_by, refund_amount, refunded_at from orders where id = $1', [o.id]);
  assert.ok(c.cancelled_at);
  assert.equal(c.cancelled_by, 'customer');
  assert.equal(c.refund_amount, 5000);
  // El cliente no puede anotarse una devolución.
  assert.equal((await rows(ana, 'update orders set refund_amount = 10000 where id = $1 returning id', [o.id])).length, 0);
  await assert.rejects(rows(jefa, 'update orders set refund_amount = 10001 where id = $1', [o.id]), /violates check/);
  await assert.rejects(rows(jefa, `update orders set cancelled_by = 'otro' where id = $1`, [o.id]), /violates check/);
  await rows(jefa, 'update orders set refunded_at = now() where id = $1', [o.id]);
  assert.ok((await rows(ana, 'select refunded_at from orders where id = $1', [o.id]))[0].refunded_at);
});
