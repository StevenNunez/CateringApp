/**
 * Pruebas de la lógica de pedidos contra DynamoDB Local.
 *   java -jar DynamoDBLocal.jar -inMemory -port 8000
 *   npm run test:unit
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DynamoDBClient, CreateTableCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { placeOrderLogic, OrderError, type Tables } from './logic';
import { availableSlots } from '../shared/slots';

const endpoint = process.env.DYNAMODB_ENDPOINT ?? 'http://127.0.0.1:8000';
const client = new DynamoDBClient({
  endpoint,
  region: 'us-east-1',
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
});
const doc = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

const run = randomUUID().slice(0, 8);
const t: Tables = {
  product: `Product-${run}`,
  cartItem: `CartItem-${run}`,
  order: `Order-${run}`,
  slot: `SlotBooking-${run}`,
  cartByOwnerIndex: 'byOwner',
};

// Fecha futura fija y un "ahora" controlado: 11-12-2026 11:30 en Santiago (UTC-3).
const NOW = new Date('2026-12-11T14:30:00Z');
const FUTURE = '2027-01-15';
const user = (n: string) => ({ sub: `sub-${n}-${run}`, email: `${n}@demo.test`, name: `Cliente ${n}` });

async function createTable(name: string, withOwnerIndex = false) {
  await client.send(
    new CreateTableCommand({
      TableName: name,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'id', AttributeType: 'S' },
        ...(withOwnerIndex ? [{ AttributeName: 'owner', AttributeType: 'S' as const }] : []),
      ],
      KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
      ...(withOwnerIndex
        ? {
            GlobalSecondaryIndexes: [
              { IndexName: 'byOwner', KeySchema: [{ AttributeName: 'owner', KeyType: 'HASH' }], Projection: { ProjectionType: 'ALL' } },
            ],
          }
        : {}),
    })
  );
}

const putProduct = (id: string, price: number, stock: number) =>
  doc.send(new PutCommand({ TableName: t.product, Item: { id, name: `Producto ${id}`, price, stock, category: 'Lunch' } }));
const addToCart = (owner: string, productId: string, quantity: number) =>
  doc.send(new PutCommand({ TableName: t.cartItem, Item: { id: randomUUID(), owner, productId, quantity } }));
const stockOf = async (id: string) =>
  (await doc.send(new GetCommand({ TableName: t.product, Key: { id } }))).Item?.stock;
const cartOf = async (owner: string) =>
  (await doc.send(new QueryCommand({ TableName: t.cartItem, IndexName: 'byOwner', KeyConditionExpression: '#o = :o', ExpressionAttributeNames: { '#o': 'owner' }, ExpressionAttributeValues: { ':o': owner } }))).Items ?? [];
const args = (deliveryTime = '14:00', eventDate = FUTURE) => ({ eventDate, deliveryTime, address: 'Av. Demo 123, Santiago', peopleCount: 10 });

before(async () => {
  await createTable(t.product);
  await createTable(t.cartItem, true);
  await createTable(t.order);
  await createTable(t.slot);
  await putProduct('almuerzo', 12990, 10);
  await putProduct('limonada', 2990, 100);
  await putProduct('ultimo', 5000, 1);
  await putProduct('agotado', 4490, 0);
});

test('carrito vacío → error', async () => {
  await assert.rejects(placeOrderLogic(doc, t, user('vacio'), args(), NOW), /carrito está vacío/);
});

test('validaciones de entrada', async () => {
  const u = user('val');
  await addToCart(u.sub, 'limonada', 1);
  await assert.rejects(placeOrderLogic(doc, t, u, args('14:00', '2027-02-30'), NOW), /Fecha inválida/);
  await assert.rejects(placeOrderLogic(doc, t, u, args('03:00'), NOW), /Horario inválido/);
  await assert.rejects(placeOrderLogic(doc, t, u, { ...args(), address: 'x' }, NOW), /Dirección/);
  await assert.rejects(placeOrderLogic(doc, t, u, { ...args(), peopleCount: 0 }, NOW), /personas/);
  await assert.rejects(placeOrderLogic(doc, t, u, args('14:00', '2026-12-01'), NOW), /no está disponible/);
});

test('el total se calcula con los precios de la base de datos y todo ocurre junto', async () => {
  const u = user('ok');
  await addToCart(u.sub, 'almuerzo', 2);
  await addToCart(u.sub, 'limonada', 1);
  const before = await stockOf('almuerzo');
  const order = await placeOrderLogic(doc, t, u, args('10:00'), NOW);
  assert.equal(order.total, 2 * 12990 + 2990);
  assert.equal(order.userId, u.sub);
  assert.equal(order.status, 'Pending');
  assert.equal(order.items.length, 2);
  assert.equal(await stockOf('almuerzo'), before - 2);
  assert.equal((await cartOf(u.sub)).length, 0, 'el carrito queda vacío');
  const saved = await doc.send(new GetCommand({ TableName: t.order, Key: { id: order.id } }));
  assert.equal(saved.Item?.total, 28970);
});

test('no se usa el carrito de otro usuario', async () => {
  const a = user('a');
  const b = user('b');
  await addToCart(b.sub, 'limonada', 3);
  await assert.rejects(placeOrderLogic(doc, t, a, args(), NOW), /carrito está vacío/);
  assert.equal((await cartOf(b.sub)).length, 1);
});

test('sin stock suficiente → error y nada cambia', async () => {
  const u = user('stock');
  await addToCart(u.sub, 'agotado', 1);
  await assert.rejects(placeOrderLogic(doc, t, u, args(), NOW), /stock suficiente/);
  assert.equal(await stockOf('agotado'), 0);
  assert.equal((await cartOf(u.sub)).length, 1, 'el carrito se conserva');
});

test('cupo por horario: máximo 2 pedidos y luego desaparece de la lista', async () => {
  const date = '2027-03-01';
  for (const n of ['s1', 's2']) {
    const u = user(n);
    await addToCart(u.sub, 'limonada', 1);
    await placeOrderLogic(doc, t, u, args('18:00', date), NOW);
  }
  assert.ok(!(await availableSlots(doc, t.slot, date, NOW)).includes('18:00'));
  const u3 = user('s3');
  await addToCart(u3.sub, 'limonada', 1);
  await assert.rejects(placeOrderLogic(doc, t, u3, args('18:00', date), NOW), /no está disponible/);
});

test('mismo día: respeta 2 horas de anticipación', async () => {
  // Ahora son las 11:30 en Santiago → 12:00 y 13:xx no; desde 14:00 sí.
  const today = await availableSlots(doc, t.slot, '2026-12-11', NOW);
  assert.deepEqual(today, ['14:00', '16:00', '18:00', '20:00']);
  assert.deepEqual(await availableSlots(doc, t.slot, '2026-12-10', NOW), []);
});

test('concurrencia: dos clientes compran la última unidad al mismo tiempo → solo uno gana', async () => {
  const a = user('race-a');
  const b = user('race-b');
  await addToCart(a.sub, 'ultimo', 1);
  await addToCart(b.sub, 'ultimo', 1);
  const results = await Promise.allSettled([
    placeOrderLogic(doc, t, a, args('16:00', '2027-04-01'), NOW),
    placeOrderLogic(doc, t, b, args('16:00', '2027-04-02'), NOW),
  ]);
  const ok = results.filter((r) => r.status === 'fulfilled');
  const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
  assert.equal(ok.length, 1);
  assert.equal(failed.length, 1);
  assert.ok(failed[0].reason instanceof OrderError);
  assert.equal(await stockOf('ultimo'), 0, 'el stock nunca queda negativo');
});
