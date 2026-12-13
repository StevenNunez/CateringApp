/**
 * Versión simulada de src/api/backend.js (mismas funciones y mismas reglas de
 * negocio que place_menu_order en supabase/schema.sql), para el modo demo.
 */
import { db, save, delay, currentUser } from './store';
import { DELIVERY_SLOTS, MIN_LEAD_MINUTES, OPS_DEFAULTS } from '../shared/rules';
import { nowInBusinessTz, slotToMinutes, isValidDateString } from '../shared/rules';
import { menuPricePerPerson, dueNow, amountDue } from '../shared/pricing';
import { buildDaySheet } from '../shared/daySheet';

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

// ---------- menús ----------
function withProducts(m) {
  const byId = new Map(db().products.map((p) => [p.id, p]));
  return {
    ...m,
    items: m.items
      .map((i) => ({ ...i, product: byId.get(i.productId) || null }))
      .filter((i) => i.product)
      .sort((a, b) => a.product.name.localeCompare(b.product.name, 'es')),
  };
}
const cleanItems = (items) =>
  (items || []).map((i) => ({ productId: i.productId, portions: Number(i.portions) })).filter((i) => i.portions > 0);

export async function listMenus() {
  await delay();
  const u = currentUser();
  const list = db().menus.filter((m) => m.active || u?.role === 'admin');
  return clone(list.map(withProducts)).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export async function createMenu(input) {
  await delay();
  requireAdmin();
  if (!input.name?.trim()) throw new ApiError('El menú necesita un nombre');
  const now = new Date().toISOString();
  const m = { id: crypto.randomUUID(), active: true, minPeople: 1, description: '', ...input, items: cleanItems(input.items), createdAt: now, updatedAt: now };
  db().menus.push(m);
  save();
  return clone(withProducts(m));
}
export async function updateMenu(id, input) {
  await delay();
  requireAdmin();
  const list = db().menus;
  const i = list.findIndex((m) => m.id === id);
  if (i < 0) throw new ApiError('Menú no encontrado');
  list[i] = touch({ ...list[i], ...input, items: input.items ? cleanItems(input.items) : list[i].items });
  save();
  return clone(withProducts(list[i]));
}
export async function deleteMenu(id) {
  await delay();
  requireAdmin();
  db().menus = db().menus.filter((m) => m.id !== id);
  save();
}

// ---------- horarios y pedidos ----------
const ops = () => (db().ops ||= { ...OPS_DEFAULTS });
const activeOrders = (date) => db().orders.filter((o) => o.eventDate === date && o.status !== 'Cancelled');

function freeSlots(date, people) {
  const cfg = ops();
  const need = Math.max(1, people || 1);
  const today = nowInBusinessTz();
  if (date < today.date) return [];
  const day = activeOrders(date);
  if (day.reduce((s, o) => s + o.peopleCount, 0) + need > cfg.maxPeoplePerDay) return [];
  return DELIVERY_SLOTS.filter((slot) => {
    const inSlot = day.filter((o) => o.deliveryTime === slot);
    if (inSlot.length >= cfg.maxOrdersPerSlot) return false;
    if (inSlot.reduce((s, o) => s + o.peopleCount, 0) + need > cfg.maxPeoplePerSlot) return false;
    if (date === today.date && slotToMinutes(slot) < today.minutes + MIN_LEAD_MINUTES) return false;
    return true;
  });
}
const waitersLeft = (date) => Math.max(0, ops().waitersAvailable - activeOrders(date).reduce((s, o) => s + (o.waiters || 0), 0));

export async function getAvailableTimes(date, people = 1) {
  await delay();
  requireUser();
  if (!isValidDateString(date)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  return freeSlots(date, people);
}

export async function getWaitersLeft(date) {
  await delay();
  requireUser();
  return waitersLeft(date);
}

export async function placeOrder({ menuId, peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit', waiters = 0 }) {
  await delay(700);
  const u = requireUser();
  const stored = db().menus.find((m) => m.id === menuId && m.active);
  if (!stored) throw new ApiError('Ese menú ya no está disponible');
  const menu = withProducts(stored);
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 10000) throw new ApiError('Número de personas inválido');
  if (peopleCount < menu.minPeople) throw new ApiError(`Este menú es para ${menu.minPeople} personas o más`);
  if (!isValidDateString(eventDate)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  if (!DELIVERY_SLOTS.includes(deliveryTime)) throw new ApiError('Horario inválido');
  const addr = (address || '').trim();
  if (addr.length < 5 || addr.length > 300) throw new ApiError('Dirección inválida');
  if (!['deposit', 'full'].includes(paymentPlan)) throw new ApiError('Forma de pago inválida');
  if (!Array.isArray(extras) || extras.length > 30) throw new ApiError('Extras inválidos');
  if (!Number.isInteger(waiters) || waiters < 0 || waiters > 1000) throw new ApiError('Cantidad de garzones inválida');
  const cfg = ops();
  if (!freeSlots(eventDate, peopleCount).includes(deliveryTime)) {
    if (peopleCount > cfg.maxPeoplePerSlot) throw new ApiError(`Para más de ${cfg.maxPeoplePerSlot} personas escríbenos y lo coordinamos`);
    throw new ApiError('Ese horario ya no está disponible, elige otro');
  }
  if (waiters > 0) {
    const free = waitersLeft(eventDate);
    if (waiters > free) {
      if (free === 0) throw new ApiError('Ya no quedan garzones disponibles para esa fecha');
      throw new ApiError(free === 1 ? 'Para esa fecha queda 1 garzón disponible' : `Para esa fecha quedan ${free} garzones disponibles`);
    }
  }
  if (!menu.items.length) throw new ApiError('Ese menú no tiene productos');

  const qty = new Map();
  extras.forEach((e) => qty.set(e.productId, (qty.get(e.productId) || 0) + e.quantity));
  const extraLines = [...qty].map(([productId, quantity]) => {
    const p = db().products.find((x) => x.id === productId);
    if (!p) throw new ApiError('Un extra ya no existe');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new ApiError(`Cantidad inválida para "${p.name}"`);
    if (p.stock < quantity) throw new ApiError(`No hay stock suficiente de "${p.name}"`);
    return { productId: p.id, name: p.name, price: p.price, quantity, imageUrl: p.imageUrl };
  });
  extraLines.forEach((l) => (db().products.find((x) => x.id === l.productId).stock -= l.quantity));

  const pricePerPerson = menuPricePerPerson(menu);
  const waiterPrice = waiters > 0 ? cfg.waiterPrice : 0;
  const total = pricePerPerson * peopleCount + extraLines.reduce((s, l) => s + l.price * l.quantity, 0) + waiters * waiterPrice;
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
    items: menu.items.map((i) => ({ productId: i.productId, name: i.product.name, price: i.product.price, portions: i.portions, imageUrl: i.product.imageUrl })),
    total,
    menuId: menu.id,
    menuName: menu.name,
    serviceType: menu.serviceType,
    pricePerPerson,
    extras: extraLines,
    paymentPlan,
    waiters,
    waiterPrice,
    amountPaid: 0,
    transferReportedAt: null,
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  db().orders.push(order);
  save();
  return { id: order.id, total, status: order.status, eventDate, deliveryTime, paymentPlan, waiters, dueNow: dueNow(total, paymentPlan) };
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
  if (status === o.status) return clone(o);
  if (o.status === 'Cancelled') throw new ApiError('Un pedido cancelado no se puede reabrir: el cliente debe hacer uno nuevo');
  // Al cancelar vuelve el stock de los extras; el horario y los garzones se liberan solos (se cuentan los vigentes).
  if (status === 'Cancelled') {
    (o.extras || []).forEach((e) => {
      const p = db().products.find((x) => x.id === e.productId);
      if (p) p.stock += e.quantity;
    });
  }
  Object.assign(o, touch({ status }));
  save();
  return clone(o);
}
export async function updateOrderPayment(id, amountPaid) {
  await delay();
  requireAdmin();
  const o = db().orders.find((x) => x.id === id);
  if (!o) throw new ApiError('Pedido no encontrado');
  if (!Number.isInteger(amountPaid) || amountPaid < 0 || amountPaid > o.total) throw new ApiError('Monto pagado inválido');
  Object.assign(o, touch({ amountPaid, transferReportedAt: amountPaid > o.amountPaid ? null : o.transferReportedAt }));
  save();
  return clone(o);
}

// ---------- pagos ----------
const DEMO_PAYMENT_SETTINGS = {
  bankName: 'Banco Demo',
  accountType: 'Cuenta corriente',
  accountNumber: '00-000-00000-0',
  holderName: 'Catering Demo SpA',
  holderRut: '11.111.111-1',
  transferEmail: 'pagos@cateringapp.test',
  mercadopagoEnabled: true,
};
const paymentSettings = () => (db().paymentSettings ||= { ...DEMO_PAYMENT_SETTINGS });

export async function getPaymentSettings() {
  await delay();
  requireUser();
  return clone(paymentSettings());
}
export async function savePaymentSettings(s) {
  await delay();
  requireAdmin();
  const trim = (v) => (v || '').trim();
  db().paymentSettings = {
    bankName: trim(s.bankName),
    accountType: trim(s.accountType),
    accountNumber: trim(s.accountNumber),
    holderName: trim(s.holderName),
    holderRut: trim(s.holderRut),
    transferEmail: trim(s.transferEmail),
    mercadopagoEnabled: Boolean(s.mercadopagoEnabled),
  };
  save();
  return clone(db().paymentSettings);
}
function ownOrder(orderId) {
  const u = requireUser();
  const o = db().orders.find((x) => x.id === orderId);
  if (!o || o.userId !== u.uid) throw new ApiError('Pedido no encontrado');
  if (o.status === 'Cancelled') throw new ApiError('Este pedido está cancelado');
  if (o.amountPaid >= o.total) throw new ApiError('Este pedido ya está pagado');
  return o;
}
/** Demo: no hay Mercado Pago de verdad; el pago se aprueba al instante. */
export async function payWithMercadoPago(orderId, mode = 'due') {
  await delay(600);
  if (!['due', 'all'].includes(mode)) throw new ApiError('Monto a pagar inválido');
  if (!paymentSettings().mercadopagoEnabled) throw new ApiError('El pago con Mercado Pago no está disponible');
  const o = ownOrder(orderId);
  const amount = amountDue(o, mode);
  Object.assign(o, touch({ amountPaid: Math.min(o.total, o.amountPaid + amount), transferReportedAt: null }));
  save();
  return { simulated: true, amount };
}
export async function confirmMercadoPago() {
  await delay();
  return { status: 'approved', recorded: false };
}
export async function reportTransfer(orderId) {
  await delay();
  const o = ownOrder(orderId);
  const now = new Date().toISOString();
  Object.assign(o, touch({ transferReportedAt: now }));
  save();
  return now;
}

// ---------- operación: cupos, garzones, hoja del día y recetas ----------
export async function getOpsSettings() {
  await delay();
  requireUser();
  return clone(ops());
}
export async function saveOpsSettings(s) {
  await delay();
  requireAdmin();
  const int = (v, min, max, label) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(`Valor inválido: ${label}`);
    return n;
  };
  db().ops = {
    maxOrdersPerSlot: int(s.maxOrdersPerSlot, 1, 100, 'pedidos por horario'),
    maxPeoplePerSlot: int(s.maxPeoplePerSlot, 1, 100000, 'personas por horario'),
    maxPeoplePerDay: int(s.maxPeoplePerDay, 1, 100000, 'personas por día'),
    waitersAvailable: int(s.waitersAvailable, 0, 1000, 'garzones'),
    peoplePerWaiter: int(s.peoplePerWaiter, 1, 1000, 'personas por garzón'),
    waiterPrice: int(s.waiterPrice, 0, 100000000, 'precio por garzón'),
  };
  save();
  return clone(db().ops);
}
const recipes = () => (db().recipes ||= {});
export async function getDaySheet(date) {
  await delay();
  requireAdmin();
  if (!isValidDateString(date)) throw new ApiError('Fecha inválida');
  return clone(buildDaySheet({ date, orders: db().orders, products: db().products, recipes: recipes(), settings: ops() }));
}
export async function getRecipe(productId) {
  await delay();
  requireAdmin();
  return clone(recipes()[productId] || []);
}
export async function saveRecipe(productId, items) {
  await delay();
  requireAdmin();
  const seen = new Set();
  const clean = (items || []).map((i) => {
    const ingredient = (i.ingredient || '').trim();
    if (!ingredient || ingredient.length > 80) throw new ApiError('Cada ingrediente necesita un nombre');
    if (seen.has(ingredient)) throw new ApiError(`"${ingredient}" está repetido`);
    seen.add(ingredient);
    if (!['g', 'kg', 'ml', 'l', 'un'].includes(i.unit)) throw new ApiError('Unidad inválida');
    const quantity = Number(i.quantity);
    if (!(quantity > 0 && quantity <= 100000)) throw new ApiError(`Cantidad inválida para "${ingredient}"`);
    return { ingredient, unit: i.unit, quantity };
  });
  recipes()[productId] = clean.sort((a, b) => a.ingredient.localeCompare(b.ingredient, 'es'));
  save();
  return clone(recipes()[productId]);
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
