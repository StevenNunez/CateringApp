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
  let product, orderId;

  await t.test('visitante: catálogo con campos de la app (camelCase)', async () => {
    actAs(null);
    const products = await api.listProducts();
    assert.equal(products.length, 14);
    product = products.find((p) => p.name === 'Ensalada César Clásica');
    assert.equal(product.isVegetarian, true);
    assert.equal(typeof product.price, 'number');
    assert.ok('imageUrl' in product && 'isCombo' in product);
  });

  await t.test('visitante: no puede usar el carrito', async () => {
    await assert.rejects(api.addToCart(product.id), /permiso|sesión/i);
  });

  await t.test('cliente: carrito (sumar, cambiar cantidad, contar, quitar)', async () => {
    actAs(cliente);
    await api.addToCart(product.id);
    await api.addToCart(product.id);
    let cart = await api.getCart();
    assert.equal(cart.length, 1);
    assert.equal(cart[0].quantity, 2);
    assert.equal(cart[0].product.name, 'Ensalada César Clásica');
    await api.setCartQuantity(cart[0].id, 3);
    assert.equal(await api.getCartCount(), 3);
    const other = (await api.listProducts()).find((p) => p.name === 'Chicha Morada');
    await api.addToCart(other.id);
    cart = await api.getCart();
    await api.removeFromCart(cart.find((l) => l.productId === other.id).id);
    assert.equal(await api.getCartCount(), 3);
  });

  await t.test('cliente: no puede crear ni editar productos (mensajes en español)', async () => {
    await assert.rejects(api.createProduct({ name: 'x', price: 1, stock: 1, category: 'Lunch' }), /No tienes permiso/);
    await assert.rejects(api.updateProduct(product.id, { price: 1 }), /no tienes permiso/i);
  });

  await t.test('cliente: horarios y errores del pedido llegan legibles', async () => {
    const times = await api.getAvailableTimes(futureDate(10));
    assert.deepEqual(times, ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00']);
    await assert.rejects(
      api.placeOrder({ eventDate: futureDate(10), deliveryTime: '12:00', address: 'abc', peopleCount: 5 }),
      /Dirección inválida/
    );
  });

  await t.test('cliente: crea el pedido y lo ve en "Mis pedidos"', async () => {
    const r = await api.placeOrder({ eventDate: futureDate(10), deliveryTime: '12:00', address: 'Av. Siempre Viva 742', peopleCount: 30 });
    assert.equal(r.total, product.price * 3);
    orderId = r.id;
    const [order] = await api.listOrders();
    assert.equal(order.id, orderId);
    assert.equal(order.eventDate, futureDate(10));
    assert.equal(order.peopleCount, 30);
    assert.equal(order.userName, 'Cliente Demo');
    assert.equal(order.items[0].quantity, 3);
    assert.equal(order.status, 'Pending');
    assert.equal(await api.getCartCount(), 0);
  });

  await t.test('admin: ve el pedido, lo confirma y administra productos', async () => {
    actAs(jefa);
    const orders = await api.listOrders();
    assert.ok(orders.some((o) => o.id === orderId));
    await api.updateOrderStatus(orderId, 'Confirmed');
    const p = await api.createProduct({ name: 'Prueba', price: 1000, stock: 5, category: 'Lunch', isVegetarian: true, isCombo: false, imageUrl: null });
    assert.equal(p.isVegetarian, true);
    const edited = await api.updateProduct(p.id, { price: 1500 });
    assert.equal(edited.price, 1500);
    await api.deleteProduct(p.id);
  });

  await t.test('cliente: ve el estado actualizado', async () => {
    actAs(cliente);
    assert.equal((await api.listOrders())[0].status, 'Confirmed');
  });
});
