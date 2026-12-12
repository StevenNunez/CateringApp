/**
 * Versión simulada de src/api/backend.js (mismas funciones y mismas reglas de
 * negocio que la Lambda placeOrder), para `npm run dev:mock`.
 */
import { db, save, delay, currentUser } from './store';
import { DELIVERY_SLOTS, MAX_ORDERS_PER_SLOT, MIN_LEAD_MINUTES } from '../../amplify/functions/shared/config';
import { nowInBusinessTz, slotToMinutes, isValidDateString } from '../../amplify/functions/shared/time';

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}
export const isAuthError = (e) => e?.code === 'NoValidAuthTokens';

const clone = (x) => JSON.parse(JSON.stringify(x));
function requireUser() {
  const u = currentUser();
  if (!u) throw new ApiError('No hay sesión', 'NoValidAuthTokens');
  return u;
}
function requireAdmin() {
  const u = requireUser();
  if (u.role !== 'admin') throw new ApiError('No tienes permiso para realizar esta acción', 'Unauthorized');
  return u;
}
const touch = (o) => ({ ...o, updatedAt: new Date().toISOString() });

// ---------- productos ----------
export async function listProducts() {
  await delay();
  return clone(db().products).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export async function createProduct(input) {
  await delay();
  requireAdmin();
  const now = new Date().toISOString();
  const p = { id: crypto.randomUUID(), ...input, createdAt: now, updatedAt: now };
  db().products.push(p);
  save();
  return clone(p);
}
export async function updateProduct(id, input) {
  await delay();
  requireAdmin();
  const list = db().products;
  const i = list.findIndex((p) => p.id === id);
  if (i < 0) throw new ApiError('Producto no encontrado');
  list[i] = touch({ ...list[i], ...input });
  save();
  return clone(list[i]);
}
export async function deleteProduct(id) {
  await delay();
  requireAdmin();
  db().products = db().products.filter((p) => p.id !== id);
  save();
}

// ---------- carrito ----------
const myLines = (u) => db().cart.filter((l) => l.owner === u.uid);
export async function getCart() {
  await delay();
  const u = requireUser();
  const byId = new Map(db().products.map((p) => [p.id, p]));
  return myLines(u).map((l) => ({ id: l.id, productId: l.productId, quantity: l.quantity, product: clone(byId.get(l.productId) || null) }));
}
export async function getCartCount() {
  await delay(100);
  return myLines(requireUser()).reduce((s, l) => s + l.quantity, 0);
}
export async function addToCart(productId, quantity = 1) {
  await delay();
  const u = requireUser();
  const line = myLines(u).find((l) => l.productId === productId);
  if (line) line.quantity += quantity;
  else db().cart.push({ id: crypto.randomUUID(), owner: u.uid, productId, quantity });
  save();
}
export async function setCartQuantity(id, quantity) {
  await delay();
  const u = requireUser();
  const line = myLines(u).find((l) => l.id === id);
  if (line) line.quantity = quantity;
  save();
}
export async function removeFromCart(id) {
  await delay();
  const u = requireUser();
  db().cart = db().cart.filter((l) => !(l.id === id && l.owner === u.uid));
  save();
}

// ---------- horarios y pedidos ----------
export async function getAvailableTimes(date) {
  await delay();
  requireUser();
  if (!isValidDateString(date)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  const today = nowInBusinessTz();
  if (date < today.date) return [];
  return DELIVERY_SLOTS.filter((slot) => {
    if ((db().slots[`${date}#${slot}`] || 0) >= MAX_ORDERS_PER_SLOT) return false;
    if (date === today.date && slotToMinutes(slot) < today.minutes + MIN_LEAD_MINUTES) return false;
    return true;
  });
}

export async function placeOrder({ eventDate, deliveryTime, address, peopleCount }) {
  await delay(700);
  const u = requireUser();
  if (!isValidDateString(eventDate)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  if (!DELIVERY_SLOTS.includes(deliveryTime)) throw new ApiError('Horario inválido');
  const addr = (address || '').trim();
  if (addr.length < 5 || addr.length > 300) throw new ApiError('Dirección inválida');
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 10000) throw new ApiError('Número de personas inválido');
  if (!(await getAvailableTimes(eventDate)).includes(deliveryTime)) throw new ApiError('Ese horario ya no está disponible, elige otro');
  const lines = myLines(u);
  if (!lines.length) throw new ApiError('Tu carrito está vacío');
  const items = lines.map((l) => {
    const p = db().products.find((x) => x.id === l.productId);
    if (!p) throw new ApiError('Un producto de tu carrito ya no existe');
    if (p.stock < l.quantity) throw new ApiError(`No hay stock suficiente de "${p.name}"`);
    return { productId: p.id, name: p.name, price: p.price, quantity: l.quantity, imageUrl: p.imageUrl };
  });
  items.forEach((it) => (db().products.find((x) => x.id === it.productId).stock -= it.quantity));
  const key = `${eventDate}#${deliveryTime}`;
  db().slots[key] = (db().slots[key] || 0) + 1;
  db().cart = db().cart.filter((l) => l.owner !== u.uid);
  const now = new Date().toISOString();
  const order = {
    id: crypto.randomUUID(),
    userId: u.uid,
    userEmail: u.email,
    userName: u.name,
    eventDate,
    deliveryTime,
    address: addr,
    peopleCount,
    items,
    total: items.reduce((s, it) => s + it.price * it.quantity, 0),
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  db().orders.push(order);
  save();
  return { id: order.id, total: order.total, status: order.status, eventDate, deliveryTime };
}

export async function listOrders() {
  await delay();
  const u = requireUser();
  const list = u.role === 'admin' ? db().orders : db().orders.filter((o) => o.userId === u.uid);
  return clone(list).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function updateOrderStatus(id, status) {
  await delay();
  requireAdmin();
  const o = db().orders.find((x) => x.id === id);
  if (!o) throw new ApiError('Pedido no encontrado');
  Object.assign(o, touch({ status }));
  save();
  return clone(o);
}

// ---------- imágenes ----------
export async function uploadProductImage(file) {
  await delay(500);
  requireAdmin();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new ApiError('La imagen debe ser JPG, PNG o WEBP');
  if (file.size > 5 * 1024 * 1024) throw new ApiError('La imagen supera los 5 MB');
  return await new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result); // data URL: se guarda tal cual en el modo simulado
    r.readAsDataURL(file);
  });
}
export async function resolveImageUrl(src) {
  if (!src) return null;
  return /^(https?:|data:)/.test(src) ? src : null;
}
