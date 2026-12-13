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
const placeOrder = (uid, date, slot = '12:00', address = 'Calle Demo 123', people = 10) =>
  rows(uid, 'select place_order($1, $2, $3, $4) as r', [date, slot, address, people]).then((r) => r[0].r);


test('al registrarse se crea el perfil con rol user y su nombre', async () => {
  const [p] = await rows(ana, 'select name, role from profiles where id = $1', [ana]);
  assert.deepEqual(p, { name: 'Ana', role: 'user' });
});

test('un visitante ve el catálogo pero no puede escribir ni ver pedidos', async () => {
  assert.equal((await rows(null, 'select count(*)::int as n from products'))[0].n, 14);
  await denied(rows(null, `insert into products (name, price) values ('x', 1)`));
  await denied(rows(null, 'select * from orders'));
  await denied(rows(null, 'select * from cart_items'));
  await denied(rows(null, `select place_order(current_date + 5, '12:00', 'Calle 123', 5)`));
});

test('un cliente no puede hacerse admin, ni tocar productos ni ver cupos', async () => {
  await denied(rows(ana, `update profiles set role = 'admin' where id = $1`, [ana]));
  await denied(rows(ana, `insert into products (name, price) values ('x', 1)`));
  const p = await product('Arroz Chaufa');
  const updated = await rows(ana, 'update products set price = 1 where id = $1 returning id', [p.id]);
  assert.equal(updated.length, 0, 'el update no debe afectar filas');
  assert.equal((await product('Arroz Chaufa')).price, p.price);
  await denied(rows(ana, 'select * from slot_bookings'));
  // puede editar su nombre
  await rows(ana, `update profiles set name = 'Ana María' where id = $1`, [ana]);
});

test('el carrito es privado y no se puede crear a nombre de otro', async () => {
  const p = await product('Chicha Morada');
  await rows(ana, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
  await denied(rows(ana, 'insert into cart_items (user_id, product_id, quantity) values ($1, $2, 1)', [beto, p.id]));
  assert.equal((await rows(beto, 'select * from cart_items')).length, 0);
  assert.equal((await rows(ana, 'select * from cart_items')).length, 1);
  await rows(ana, 'delete from cart_items');
});

test('pedido: total desde la base, descuenta stock, ocupa cupo y vacía el carrito', async () => {
  const p1 = await product('Ceviche Peruano');
  const p2 = await product('Papa a la Huancaína');
  await rows(ana, 'insert into cart_items (product_id, quantity) values ($1, 2), ($2, 3)', [p1.id, p2.id]);
  const date = futureDate(20);
  const r = await placeOrder(ana, date);
  assert.equal(r.total, p1.price * 2 + p2.price * 3);
  assert.equal(r.status, 'Pending');
  assert.equal((await product('Ceviche Peruano')).stock, p1.stock - 2);
  assert.equal((await product('Papa a la Huancaína')).stock, p2.stock - 3);
  assert.equal((await rows(ana, 'select * from cart_items')).length, 0);
  const [order] = await rows(ana, 'select * from orders where id = $1', [r.id]);
  assert.equal(order.user_name, 'Ana María');
  assert.equal(order.items.length, 2);
  // otros no lo ven; el admin sí
  assert.equal((await rows(beto, 'select * from orders where id = $1', [r.id])).length, 0);
  assert.equal((await rows(jefa, 'select * from orders where id = $1', [r.id])).length, 1);
});

test('nadie crea pedidos directo; el cliente no cambia el estado; el admin sí', async () => {
  await denied(
    rows(ana, `insert into orders (user_id, event_date, delivery_time, address, people_count, items, total)
               values ($1, current_date + 3, '12:00', 'Calle 123', 1, '[]', 1)`, [ana])
  );
  const [o] = await rows(ana, 'select id from orders limit 1');
  const changed = await rows(ana, `update orders set status = 'Delivered' where id = $1 returning id`, [o.id]);
  assert.equal(changed.length, 0);
  await denied(rows(jefa, `update orders set total = 1 where id = $1`, [o.id]));
  await rows(jefa, `update orders set status = 'Confirmed' where id = $1`, [o.id]);
  assert.equal((await rows(ana, 'select status from orders where id = $1', [o.id]))[0].status, 'Confirmed');
});

test('validaciones del pedido', async () => {
  const date = futureDate(21);
  await assert.rejects(placeOrder(beto, date), /carrito está vacío/);
  const p = await product('Hamburguesa');
  await rows(beto, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
  await assert.rejects(placeOrder(beto, date, '11:00'), /Horario inválido/);
  await assert.rejects(placeOrder(beto, date, '12:00', 'abc'), /Dirección inválida/);
  await assert.rejects(placeOrder(beto, date, '12:00', 'Calle 123', 0), /personas inválido/);
  await assert.rejects(placeOrder(beto, futureDate(-1)), /ya no está disponible/);
  assert.deepEqual(await rows(beto, 'select available_times($1) as t', [futureDate(-1)]).then((r) => r[0].t), []);
  assert.equal((await rows(beto, 'select * from cart_items')).length, 1, 'los errores no vacían el carrito');
});

test('sin stock suficiente no cambia nada', async () => {
  const p = await product('Pollo Crispy');
  await admin.query('update products set stock = 1 where id = $1', [p.id]);
  await rows(beto, 'delete from cart_items');
  await rows(beto, 'insert into cart_items (product_id, quantity) values ($1, 2)', [p.id]);
  const date = futureDate(22);
  await assert.rejects(placeOrder(beto, date), /No hay stock suficiente de "Pollo Crispy"/);
  assert.equal((await product('Pollo Crispy')).stock, 1);
  assert.equal((await admin.query('select count(*)::int as n from slot_bookings where event_date = $1', [date])).rows[0].n, 0);
  assert.equal((await rows(beto, 'select * from cart_items')).length, 1);
  await rows(beto, 'delete from cart_items');
});

test('máximo 2 pedidos por horario', async () => {
  const date = futureDate(23);
  const p = await product('Arroz con Pollo');
  for (const uid of [ana, beto]) {
    await rows(uid, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
    await placeOrder(uid, date, '14:00');
  }
  const times = (await rows(ana, 'select available_times($1) as t', [date]))[0].t;
  assert.ok(!times.includes('14:00') && times.includes('12:00'));
  await rows(ana, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
  await assert.rejects(placeOrder(ana, date, '14:00'), /ya no está disponible/);
  await rows(ana, 'delete from cart_items');
});

test('concurrencia: dos pedidos por la última unidad, solo uno gana', async () => {
  const p = await product('Caldo de Gallina');
  await admin.query('update products set stock = 1 where id = $1', [p.id]);
  for (const uid of [ana, beto]) await rows(uid, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
  const date = futureDate(24);
  const results = await Promise.allSettled([placeOrder(ana, date, '16:00'), placeOrder(beto, date, '18:00')]);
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

test('correos: avisos de bienvenida, pedido nuevo y cambio de estado', async () => {
  const calls = async () => (await admin.query('select url, body, headers from net.calls order by id')).rows;
  await admin.query('delete from net.calls');
  await admin.query('delete from cart_items');
  await admin.query(`delete from app_settings where key = 'notify_url'`);
  // sin notify_url configurada no se envía nada (y el pedido funciona igual)
  const p = await product('Chicha Morada');
  await rows(beto, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
  await placeOrder(beto, futureDate(40), '16:00');
  assert.equal((await calls()).length, 0);

  await admin.query(`insert into app_settings (key, value) values ('notify_url', 'https://x.test/functions/v1/notify')`);
  const secret = (await admin.query(`select value from app_settings where key = 'notify_secret'`)).rows[0].value;
  assert.ok(secret.length >= 32);

  const nuevo = await newUser('nuevo@test.cl', 'Nuevo');
  await admin.query('update auth.users set email_confirmed_at = now() where id = $1', [nuevo]);
  await admin.query('update auth.users set email_confirmed_at = now() where id = $1', [nuevo]); // sin repetir

  await rows(beto, 'insert into cart_items (product_id, quantity) values ($1, 1)', [p.id]);
  const r = await placeOrder(beto, futureDate(41), '16:00');
  await rows(jefa, `update orders set status = 'Confirmed' where id = $1`, [r.id]);
  await rows(jefa, `update orders set address = address where id = $1`, [r.id]).catch(() => {}); // no es cambio de estado

  const got = await calls();
  assert.deepEqual(got.map((c) => c.body), [
    { kind: 'welcome', ref: nuevo },
    { kind: 'order_created', ref: r.id },
    { kind: 'order_status', ref: `${r.id}:Confirmed` },
  ]);
  for (const c of got) {
    assert.equal(c.url, 'https://x.test/functions/v1/notify');
    assert.equal(c.headers['x-notify-secret'], secret);
  }
});
