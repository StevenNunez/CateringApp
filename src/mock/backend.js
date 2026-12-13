/**
 * Versión simulada de src/api/backend.js (mismas funciones y mismas reglas de
 * negocio que place_menu_order en supabase/schema.sql), para el modo demo.
 */
import { db, save, delay, currentUser } from './store';
import { DELIVERY_SLOTS, MAX_ORDERS_PER_SLOT, MIN_LEAD_MINUTES } from '../shared/rules';
import { nowInBusinessTz, slotToMinutes, isValidDateString } from '../shared/rules';
import { menuPricePerPerson, dueNow, amountDue, SERVICE_TYPES, CUSTOM_MIN_PEOPLE } from '../shared/pricing';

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

function requireCustomer() {
  const u = requireUser();
  if (u.role === 'admin') throw new ApiError('Los administradores no hacen pedidos. Usa una cuenta de cliente.');
  return u;
}

/** Igual que create_order_internal en supabase/schema.sql. */
async function createOrder(u, { menuId, menuName, serviceType, lines, pricePerPerson, peopleCount, eventDate, deliveryTime, address, extras, paymentPlan }) {
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 10000) throw new ApiError('Número de personas inválido');
  if (!isValidDateString(eventDate)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  if (!DELIVERY_SLOTS.includes(deliveryTime)) throw new ApiError('Horario inválido');
  const addr = (address || '').trim();
  if (addr.length < 5 || addr.length > 300) throw new ApiError('Dirección inválida');
  if (!['deposit', 'full'].includes(paymentPlan)) throw new ApiError('Forma de pago inválida');
  if (!Array.isArray(extras) || extras.length > 30) throw new ApiError('Extras inválidos');
  if (!(await getAvailableTimes(eventDate)).includes(deliveryTime)) throw new ApiError('Ese horario ya no está disponible, elige otro');

  const qty = new Map();
  extras.forEach((e) => qty.set(e.productId, (qty.get(e.productId) || 0) + e.quantity));
  const extraLines = [...qty].map(([productId, quantity]) => {
    const p = db().products.find((x) => x.id === productId);
    if (!p) throw new ApiError('Un extra ya no existe');
    const service = p.category === 'Service';
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > (service ? 100 : 1000)) throw new ApiError(`Cantidad inválida para "${p.name}"`);
    if (!service && p.stock < quantity) throw new ApiError(`No hay stock suficiente de "${p.name}"`);
    return { productId: p.id, name: p.name, price: p.price, quantity, imageUrl: p.imageUrl, category: p.category };
  });
  extraLines
    .filter((l) => l.category !== 'Service')
    .forEach((l) => (db().products.find((x) => x.id === l.productId).stock -= l.quantity));
  const key = `${eventDate}#${deliveryTime}`;
  db().slots[key] = (db().slots[key] || 0) + 1;

  const total = pricePerPerson * peopleCount + extraLines.reduce((s, l) => s + l.price * l.quantity, 0);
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
    items: lines,
    total,
    menuId,
    menuName,
    serviceType,
    pricePerPerson,
    extras: extraLines,
    paymentPlan,
    amountPaid: 0,
    transferReportedAt: null,
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  db().orders.push(order);
  save();
  return { id: order.id, total, status: order.status, eventDate, deliveryTime, paymentPlan, dueNow: dueNow(total, paymentPlan) };
}

export async function placeOrder({ menuId, peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit' }) {
  await delay(700);
  const u = requireCustomer();
  const stored = db().menus.find((m) => m.id === menuId && m.active);
  if (!stored) throw new ApiError('Ese menú ya no está disponible');
  const menu = withProducts(stored);
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 10000) throw new ApiError('Número de personas inválido');
  if (peopleCount < menu.minPeople) throw new ApiError(`Este menú es para ${menu.minPeople} personas o más`);
  if (!menu.items.length) throw new ApiError('Ese menú no tiene productos');
  return createOrder(u, {
    menuId: menu.id,
    menuName: menu.name,
    serviceType: menu.serviceType,
    lines: menu.items.map((i) => ({ productId: i.productId, name: i.product.name, price: i.product.price, portions: i.portions, imageUrl: i.product.imageUrl })),
    pricePerPerson: menuPricePerPerson(menu),
    peopleCount, eventDate, deliveryTime, address, extras, paymentPlan,
  });
}

/** Menú armado por el cliente. items: [{ productId, portions }] */
export async function placeCustomOrder({ serviceType, items = [], peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit' }) {
  await delay(700);
  const u = requireCustomer();
  if (!SERVICE_TYPES.includes(serviceType)) throw new ApiError('Tipo de servicio inválido');
  if (!Array.isArray(items) || items.length === 0) throw new ApiError('Elige al menos un plato para tu menú');
  if (items.length > 15) throw new ApiError('Tu menú puede tener hasta 15 platos');
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 10000) throw new ApiError('Número de personas inválido');
  if (peopleCount < CUSTOM_MIN_PEOPLE) throw new ApiError(`Los menús a tu medida son para ${CUSTOM_MIN_PEOPLE} personas o más`);
  if (new Set(items.map((i) => i.productId)).size !== items.length) throw new ApiError('Hay platos repetidos en tu menú');
  if (items.some((i) => !(i.portions > 0 && i.portions <= 10 && Number.isInteger(i.portions * 2)))) {
    throw new ApiError('Las porciones van de ½ en ½, hasta 10 por persona');
  }
  const lines = items.map((i) => {
    const p = db().products.find((x) => x.id === i.productId && x.category !== 'Service');
    if (!p) throw new ApiError('Un plato de tu menú ya no está disponible');
    return { productId: p.id, name: p.name, price: p.price, portions: i.portions, imageUrl: p.imageUrl };
  });
  const pricePerPerson = Math.round(lines.reduce((s, l) => s + l.price * l.portions, 0));
  return createOrder(u, {
    menuId: null, menuName: 'Menú a tu medida', serviceType, lines, pricePerPerson,
    peopleCount, eventDate, deliveryTime, address, extras, paymentPlan,
  });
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
