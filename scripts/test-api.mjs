/**
 * Prueba la API (functions/) contra los emuladores, con las cuentas demo.
 *   npm run emulators                     (terminal 1)
 *   npm run seed:demo && npm run test:api (terminal 2)
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { initializeApp } = require('firebase/app');
const { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } = require('firebase/auth');
const { getFirestore, connectFirestoreEmulator, doc, getDoc } = require('firebase/firestore');

const API = 'http://127.0.0.1:5001/demo-cateringapp/us-central1/api';
const app = initializeApp({ apiKey: 'demo', projectId: 'demo-cateringapp' });
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8080);

let fails = 0;
const check = (name, cond, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? `  → ${extra}` : ''}`);
};

let token = null;
const call = async (path, { method = 'GET', body, auth: useAuth = true, rawToken } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  const t = rawToken ?? (useAuth ? token : null);
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
};
const loginAs = async (email) => {
  await signOut(auth);
  const { user } = await signInWithEmailAndPassword(auth, email, 'Demo1234!');
  token = await user.getIdToken();
  return user.uid;
};
const stockOf = async (id) => (await getDoc(doc(db, 'products', id))).data().stock;

// Fecha futura única por corrida para no chocar con cupos de corridas anteriores.
const day = String(1 + (Date.now() % 27)).padStart(2, '0');
const month = String(1 + (Math.floor(Date.now() / 1000) % 12)).padStart(2, '0');
const DATE = `2031-${month}-${day}`;
const P = 'demo-almuerzo-ejecutivo';     // precio 12990
const P2 = 'demo-limonada-menta';        // precio 2990
const NO_STOCK = 'demo-cheesecake';

// --- autenticación ---
check('sin token → 401', (await call('/cart', { auth: false })).status === 401);
check('token inválido → 401', (await call('/cart', { rawToken: 'basura' })).status === 401);

// --- cliente ---
const uid = await loginAs('demo@cateringapp.test');
for (const line of (await call('/cart')).body) await call(`/cart/${line.id}`, { method: 'DELETE' });
check('carrito vacío al inicio', (await call('/cart')).body.length === 0);

await call('/cart', { method: 'POST', body: { productId: P, quantity: 1 } });
await call('/cart', { method: 'POST', body: { productId: P, quantity: 1 } });
let cart = (await call('/cart')).body;
check('POST /cart suma (1+1=2)', cart.length === 1 && cart[0].quantity === 2, JSON.stringify(cart));
check('GET /cart incluye el producto', cart[0]?.product?.price === 12990);
check('PUT /cart/:id fija cantidad', (await call(`/cart/${P}`, { method: 'PUT', body: { quantity: 3 } })).body.quantity === 3);
check('PUT cantidad 0 → 400', (await call(`/cart/${P}`, { method: 'PUT', body: { quantity: 0 } })).status === 400);
check('producto sin stock → 409', (await call('/cart', { method: 'POST', body: { productId: NO_STOCK, quantity: 1 } })).status === 409);
check('producto inexistente → 404', (await call('/cart', { method: 'POST', body: { productId: 'no-existe' } })).status === 404);
await call('/cart', { method: 'POST', body: { productId: P2, quantity: 2 } });

check('horarios fecha pasada → []', (await call('/available-times?date=2020-01-01')).body.length === 0);
check('horarios fecha inválida → 400', (await call('/available-times?date=2031-02-30')).status === 400);
const slots = (await call(`/available-times?date=${DATE}`)).body;
check('horarios fecha futura → 6', Array.isArray(slots) && slots.length === 6, JSON.stringify(slots));

const stockBefore = await stockOf(P);
const tampered = await call('/orders', {
  method: 'POST',
  body: {
    eventDate: DATE, deliveryTime: '12:00', address: 'Av. Demo 123, Santiago', peopleCount: 10,
    total: 1, items: [{ productId: P, price: 1, quantity: 99 }], userId: 'otro-usuario', status: 'Delivered',
  },
});
check('POST /orders → 201', tampered.status === 201, JSON.stringify(tampered.body));
check('total calculado en servidor (ignora total=1)', tampered.body.total === 3 * 12990 + 2 * 2990, tampered.body.total);
check('userId del token (ignora el enviado)', tampered.body.userId === uid);
check('status inicial Pending (ignora el enviado)', tampered.body.status === 'Pending');
check('stock descontado', (await stockOf(P)) === stockBefore - 3);
check('carrito vacío tras el pedido', (await call('/cart')).body.length === 0);
check('pedido con carrito vacío → 400', (await call('/orders', { method: 'POST', body: { eventDate: DATE, deliveryTime: '14:00', address: 'Av. Demo 123', peopleCount: 2 } })).status === 400);
check('horario inválido → 400', (await call('/orders', { method: 'POST', body: { eventDate: DATE, deliveryTime: '03:00', address: 'Av. Demo 123', peopleCount: 2 } })).status === 400);

// cupo por horario (máx 2)
await call('/cart', { method: 'POST', body: { productId: P2, quantity: 1 } });
check('2º pedido mismo horario → 201', (await call('/orders', { method: 'POST', body: { eventDate: DATE, deliveryTime: '12:00', address: 'Av. Demo 123', peopleCount: 2 } })).status === 201);
check('horario lleno desaparece de la lista', !(await call(`/available-times?date=${DATE}`)).body.includes('12:00'));
await call('/cart', { method: 'POST', body: { productId: P2, quantity: 1 } });
check('3er pedido horario lleno → 409', (await call('/orders', { method: 'POST', body: { eventDate: DATE, deliveryTime: '12:00', address: 'Av. Demo 123', peopleCount: 2 } })).status === 409);
await call(`/cart/${P2}`, { method: 'DELETE' });

const mine = await call(`/users/${uid}/orders`);
check('cliente ve sus pedidos', mine.status === 200 && mine.body.some((o) => o.id === tampered.body.id));
check('cliente NO ve pedidos de otro → 403', (await call('/users/otro-uid/orders')).status === 403);
check('cliente NO lista todos los pedidos → 403', (await call('/orders')).status === 403);
check('cliente NO cambia estado → 403', (await call(`/orders/${tampered.body.id}`, { method: 'PUT', body: { status: 'Delivered' } })).status === 403);
check('cliente NO crea productos → 403', (await call('/products', { method: 'POST', body: { name: 'x', price: 1, stock: 1, category: 'x' } })).status === 403);
check('cliente NO sube imágenes → 403', (await call('/upload-image', { method: 'POST', body: { image: 'x' } })).status === 403);

// --- admin ---
await loginAs('admin.demo@cateringapp.test');
const all = await call('/orders');
check('admin lista pedidos', all.status === 200 && all.body.some((o) => o.id === tampered.body.id));
check('admin cambia estado', (await call(`/orders/${tampered.body.id}`, { method: 'PUT', body: { status: 'Confirmed' } })).status === 200);
check('estado inválido → 400', (await call(`/orders/${tampered.body.id}`, { method: 'PUT', body: { status: 'Hackeado' } })).status === 400);
check('producto con precio inválido → 400', (await call('/products', { method: 'POST', body: { name: 'x', price: -5, stock: 1, category: 'Lunch' } })).status === 400);
const created = await call('/products', { method: 'POST', body: { name: 'Producto Test API', price: 1000, stock: 5, category: 'Lunch', description: 'temporal' } });
check('admin crea producto', created.status === 201);
check('admin edita producto', (await call(`/products/${created.body.id}`, { method: 'PUT', body: { price: 1500 } })).status === 200);
check('admin borra producto', (await call(`/products/${created.body.id}`, { method: 'DELETE' })).status === 200);
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const up = await call('/upload-image', { method: 'POST', body: { image: png } });
check('admin sube imagen PNG', up.status === 201 && /^http/.test(up.body.imageUrl), JSON.stringify(up.body));
check('archivo no-imagen → 400', (await call('/upload-image', { method: 'POST', body: { image: 'data:text/html;base64,PGh0bWw+' } })).status === 400);
check('ruta inexistente → 404', (await call('/nada')).status === 404);

console.log(fails ? `\n${fails} FALLAS` : '\nAPI OK: todas las pruebas pasaron');
process.exit(fails ? 1 : 0);
