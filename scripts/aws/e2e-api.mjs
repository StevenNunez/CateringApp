/**
 * Pruebas end-to-end del backend desplegado, usando la MISMA capa de datos que
 * el frontend (src/api/backend.js) y la cuenta demo.
 *
 * Recorre el flujo completo del cliente (catálogo → carrito → horarios → pedido)
 * y verifica las reglas de seguridad. Al final borra lo que creó y devuelve el
 * stock, así se puede correr también en producción sin dejar rastro.
 *
 * Variables: DEMO_PASSWORD, DEMO_ADMIN=true|false.
 */
import assert from 'node:assert/strict';
import { Amplify } from 'aws-amplify';
import { signIn, signOut, fetchAuthSession } from 'aws-amplify/auth';
import { generateClient } from 'aws-amplify/data';
import { GetCommand, UpdateCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { loadOutputs, findTables, docClient, requireEnv, DEMO_CLIENT_EMAIL, DEMO_ADMIN_EMAIL } from './lib.mjs';

const outputs = loadOutputs();
Amplify.configure(outputs);
const api = await import('../../src/api/backend.js');
const raw = generateClient();
const password = requireEnv('DEMO_PASSWORD');
const withAdmin = process.env.DEMO_ADMIN === 'true';
const tables = await findTables(outputs);
const ddb = docClient(outputs);

let failures = 0;
let passed = 0;
async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}\n      ${e.stack?.split('\n').slice(0, 3).join('\n      ') || e}`);
  }
}
async function expectDenied(promise) {
  let result;
  try {
    result = await promise;
  } catch {
    return; // la API lo rechazó: correcto
  }
  if (result?.errors?.length) return;
  throw new Error(`Se esperaba un rechazo y respondió: ${JSON.stringify(result?.data ?? result).slice(0, 200)}`);
}
async function login(email) {
  await signOut().catch(() => {});
  const { nextStep } = await signIn({ username: email, password });
  assert.equal(nextStep.signInStep, 'DONE', `login ${email}: ${nextStep.signInStep}`);
}

// Fecha futura al azar (≈1-10 meses) para no chocar con los cupos de otras corridas.
const d = new Date(Date.now() + (30 + Math.floor(Math.random() * 270)) * 86_400_000);
const eventDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const created = { orderId: null, productId: null, quantity: 0, slotKey: null };
let product;

console.log(`Ambiente: ${outputs.data.url}`);

console.log('Sin sesión:');
await signOut().catch(() => {});
await step('el catálogo es público', async () => {
  const products = await api.listProducts();
  assert.ok(products.length > 0, 'no hay productos');
  product = products.find((p) => p.stock >= 2);
  assert.ok(product, 'ningún producto tiene stock >= 2');
});
await step('sin sesión no se puede crear un producto', () =>
  expectDenied(raw.models.Product.create({ name: 'hack', price: 1, stock: 1, category: 'Lunch' }, { authMode: 'identityPool' }))
);

console.log(`Cliente demo (${DEMO_CLIENT_EMAIL}):`);
await step('inicia sesión y no es admin', async () => {
  await login(DEMO_CLIENT_EMAIL);
  const groups = (await fetchAuthSession()).tokens.accessToken.payload['cognito:groups'] || [];
  assert.ok(!groups.includes('admin'));
});
await step('un cliente no puede crear productos', () =>
  expectDenied(raw.models.Product.create({ name: 'hack', price: 1, stock: 1, category: 'Lunch' }))
);
await step('un cliente no puede cambiar precios', () =>
  expectDenied(raw.models.Product.update({ id: product.id, price: 1 }))
);
await step('un cliente no puede crear pedidos directo (sin placeOrder)', () =>
  expectDenied(
    raw.models.Order.create({ eventDate, deliveryTime: '12:00', address: 'x', peopleCount: 1, total: 1, items: [] })
  )
);
await step('un cliente no ve los contadores de horarios', () => expectDenied(raw.models.SlotBooking.list()));

await step('vacía el carrito', async () => {
  for (const line of await api.getCart()) await api.removeFromCart(line.id);
  assert.equal((await api.getCart()).length, 0);
});
await step('pedir con el carrito vacío falla', async () => {
  await assert.rejects(api.placeOrder({ eventDate, deliveryTime: '12:00', address: 'Calle Demo 123', peopleCount: 10 }));
});
await step('agregar el mismo producto 2 veces suma en una sola línea', async () => {
  await api.addToCart(product.id, 1);
  await api.addToCart(product.id, 1);
  const cart = await api.getCart();
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 2);
  assert.equal(await api.getCartCount(), 2);
});
await step('cambiar la cantidad de una línea', async () => {
  const [line] = await api.getCart();
  await api.setCartQuantity(line.id, 3);
  assert.equal((await api.getCart())[0].quantity, 3);
  await api.setCartQuantity(line.id, 2);
});
let slot;
await step('fecha inválida en horarios falla', async () => {
  await assert.rejects(api.getAvailableTimes('2020-13-45'));
});
await step(`horarios disponibles para ${eventDate}`, async () => {
  const times = await api.getAvailableTimes(eventDate);
  assert.ok(times.length > 0, 'no hay horarios');
  slot = times[0];
});
await step('crea el pedido: total calculado en el servidor, stock descontado y carrito vacío', async () => {
  const before = (await ddb.send(new GetCommand({ TableName: tables.Product, Key: { id: product.id } }))).Item;
  const res = await api.placeOrder({ eventDate, deliveryTime: slot, address: 'Calle Demo 123', peopleCount: 10 });
  created.orderId = res.id;
  created.productId = product.id;
  created.quantity = 2;
  created.slotKey = `${eventDate}#${slot}`;
  assert.equal(res.total, before.price * 2);
  assert.equal(res.status, 'Pending');
  const after = (await ddb.send(new GetCommand({ TableName: tables.Product, Key: { id: product.id } }))).Item;
  assert.equal(after.stock, before.stock - 2);
  assert.equal((await api.getCart()).length, 0);
});
await step('el pedido aparece en "Mis pedidos" con sus productos', async () => {
  const orders = await api.listOrders();
  const mine = orders.find((o) => o.id === created.orderId);
  assert.ok(mine, 'no aparece');
  assert.equal(mine.items.length, 1);
  assert.equal(mine.items[0].quantity, 2);
  assert.ok(orders.every((o) => o.userId === mine.userId), 've pedidos de otros');
});
await step('un cliente no puede cambiar el estado de su pedido', () =>
  expectDenied(raw.models.Order.update({ id: created.orderId, status: 'Delivered' }))
);

if (withAdmin) {
  console.log(`Admin demo (${DEMO_ADMIN_EMAIL}):`);
  await step('inicia sesión como admin', async () => {
    await login(DEMO_ADMIN_EMAIL);
    const groups = (await fetchAuthSession()).tokens.accessToken.payload['cognito:groups'] || [];
    assert.ok(groups.includes('admin'));
  });
  await step('ve el pedido del cliente y lo confirma', async () => {
    const orders = await api.listOrders();
    assert.ok(orders.some((o) => o.id === created.orderId));
    await api.updateOrderStatus(created.orderId, 'Confirmed');
  });
  await step('crea, edita y borra un producto', async () => {
    const p = await api.createProduct({ name: 'Producto de prueba E2E', price: 1000, stock: 5, category: 'Lunch' });
    await api.updateProduct(p.id, { price: 1500 });
    assert.equal((await api.listProducts()).find((x) => x.id === p.id)?.price, 1500);
    await api.deleteProduct(p.id);
  });
  await step('el cliente ve el estado actualizado', async () => {
    await login(DEMO_CLIENT_EMAIL);
    const order = (await api.listOrders()).find((o) => o.id === created.orderId);
    assert.equal(order.status, 'Confirmed');
  });
}

console.log('Limpieza:');
await step('borra el pedido de prueba y devuelve stock y cupo', async () => {
  if (!created.orderId) return;
  await ddb.send(new DeleteCommand({ TableName: tables.Order, Key: { id: created.orderId } }));
  await ddb.send(
    new UpdateCommand({
      TableName: tables.Product,
      Key: { id: created.productId },
      UpdateExpression: 'ADD stock :q',
      ExpressionAttributeValues: { ':q': created.quantity },
    })
  );
  await ddb.send(
    new UpdateCommand({
      TableName: tables.SlotBooking,
      Key: { id: created.slotKey },
      UpdateExpression: 'ADD #c :m',
      ExpressionAttributeNames: { '#c': 'count' },
      ExpressionAttributeValues: { ':m': -1 },
    })
  );
});
await signOut().catch(() => {});

console.log(`\n${passed} OK, ${failures} con error`);
process.exit(failures ? 1 : 0);
