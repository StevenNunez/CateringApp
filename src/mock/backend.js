/**
 * Versión simulada de src/api/backend.js (mismas funciones y mismas reglas de
 * negocio que place_menu_order en supabase/schema.sql), para el modo demo.
 */
import { db, save, delay, currentUser } from './store';
import { DELIVERY_SLOTS, MAX_ORDERS_PER_SLOT, MIN_LEAD_MINUTES } from '../shared/rules';
import { nowInBusinessTz, slotToMinutes, isValidDateString } from '../shared/rules';
import demoCosts from './costs.json';
import { SERVICE, TABLEWARE, usesStock, isFood } from '../shared/catalog';
import { normalizePolicy, DEFAULT_CANCELLATION } from '../shared/cancellation';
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
export async function getAvailableTimes(date, people = 1) {
  await delay();
  requireUser();
  if (!isValidDateString(date)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  const today = nowInBusinessTz();
  if (date < today.date) return [];
  if (dayPeopleLeft(date) === 0) return [];
  return DELIVERY_SLOTS.filter((slot) => {
    if ((db().slots[`${date}#${slot}`] || 0) >= MAX_ORDERS_PER_SLOT) return false;
    const slotLeft = slotPeopleLeft(date, slot);
    if (slotLeft !== null && slotLeft < Math.max(Math.round(people || 1), 1)) return false;
    if (date === today.date && slotToMinutes(slot) < today.minutes + MIN_LEAD_MINUTES) return false;
    return true;
  });
}

/** Igual que day_people_left: personas que aún se pueden atender ese día (null = sin límite). */
function dayPeopleLeft(date) {
  const max = costs().maxPeoplePerDay || 0;
  if (!max) return null;
  const used = db().orders.filter((o) => o.eventDate === date && o.status !== 'Cancelled').reduce((s, o) => s + o.peopleCount, 0);
  return Math.max(max - used, 0);
}

/** Igual que slot_people_left: personas que aún caben en ese horario (null = sin límite). */
function slotPeopleLeft(date, slot) {
  const max = costs().maxPeoplePerSlot || 0;
  if (!max) return null;
  const used = db()
    .orders.filter((o) => o.eventDate === date && o.deliveryTime === slot && o.status !== 'Cancelled')
    .reduce((s, o) => s + o.peopleCount, 0);
  return Math.max(max - used, 0);
}

function requireCustomer() {
  const u = requireUser();
  if (u.role === 'admin') throw new ApiError('Los administradores no hacen pedidos. Usa una cuenta de cliente.');
  return u;
}

/** Igual que create_order_internal en supabase/schema.sql. */
async function createOrder(u, { menuId, menuName, serviceType, lines, pricePerPerson, peopleCount, eventDate, deliveryTime, address, extras, paymentPlan, contactPhone, notes }) {
  const phone = (contactPhone || '').trim();
  const note = (notes || '').trim() || null;
  if (phone.replace(/\D/g, '').length < 8 || phone.replace(/\D/g, '').length > 15 || phone.length > 30) {
    throw new ApiError('Escribe un teléfono de contacto válido (ej: +56 9 1234 5678)');
  }
  if (note && note.length > 500) throw new ApiError('Las indicaciones pueden tener hasta 500 caracteres');
  if (!Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 10000) throw new ApiError('Número de personas inválido');
  if (!isValidDateString(eventDate)) throw new ApiError('Fecha inválida (YYYY-MM-DD)');
  if (!DELIVERY_SLOTS.includes(deliveryTime)) throw new ApiError('Horario inválido');
  const addr = (address || '').trim();
  if (addr.length < 5 || addr.length > 300) throw new ApiError('Dirección inválida');
  if (!['deposit', 'full'].includes(paymentPlan)) throw new ApiError('Forma de pago inválida');
  if (!Array.isArray(extras) || extras.length > 30) throw new ApiError('Extras inválidos');
  if (!(await getAvailableTimes(eventDate, peopleCount)).includes(deliveryTime)) {
    if (dayPeopleLeft(eventDate) === 0) throw new ApiError('Ese día ya está completo. Elige otra fecha.');
    const slotLeft = slotPeopleLeft(eventDate, deliveryTime);
    if (slotLeft !== null && peopleCount > slotLeft) {
      if (slotLeft === costs().maxPeoplePerSlot) {
        throw new ApiError(`Cada horario recibe hasta ${slotLeft} personas. Escríbenos para coordinar un evento más grande.`);
      }
      if (slotLeft > 0) throw new ApiError(`A esa hora solo podemos atender ${slotLeft} personas más. Elige otro horario.`);
    }
    throw new ApiError('Ese horario ya no está disponible, elige otro');
  }

  const left = dayPeopleLeft(eventDate);
  if (left !== null && peopleCount > left) {
    throw new ApiError(left === 0 ? 'Ese día ya está completo. Elige otra fecha.' : `Ese día solo podemos atender ${left} personas más. Elige otra fecha o menos personas.`);
  }

  const qty = new Map();
  extras.forEach((e) => qty.set(e.productId, (qty.get(e.productId) || 0) + e.quantity));
  let tableware = 0;
  const extraLines = [...qty].map(([productId, requested]) => {
    const p = db().products.find((x) => x.id === productId);
    if (!p) throw new ApiError('Un extra ya no existe');
    let quantity = requested;
    if (p.category === TABLEWARE && quantity >= 1) {
      if (++tableware > 1) throw new ApiError('Elige una sola forma de servir (vajilla)');
      quantity = peopleCount; // se cobra por cada persona
    } else if (!Number.isInteger(quantity) || quantity < 1 || quantity > (p.category === SERVICE ? 100 : 1000)) {
      throw new ApiError(`Cantidad inválida para "${p.name}"`);
    }
    if (usesStock(p) && p.stock < quantity) throw new ApiError(`No hay stock suficiente de "${p.name}"`);
    return { productId: p.id, name: p.name, price: p.price, quantity, imageUrl: p.imageUrl, category: p.category };
  });
  extraLines
    .filter(usesStock)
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
    contactPhone: phone,
    notes: note || '',
    travelMinutes: null,
    pickupStatus: null,
    pickupNotes: '',
    lossCharge: 0,
    status: 'Pending',
    createdAt: now,
    updatedAt: now,
  };
  db().orders.push(order);
  save();
  return { id: order.id, total, status: order.status, eventDate, deliveryTime, paymentPlan, dueNow: dueNow(total, paymentPlan) };
}

export async function placeOrder({ menuId, peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit', contactPhone, notes }) {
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
    peopleCount, eventDate, deliveryTime, address, extras, paymentPlan, contactPhone, notes,
  });
}

/** Menú armado por el cliente. items: [{ productId, portions }] */
export async function placeCustomOrder({ serviceType, items = [], peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit', contactPhone, notes }) {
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
    const p = db().products.find((x) => x.id === i.productId && isFood(x));
    if (!p) throw new ApiError('Un plato de tu menú ya no está disponible');
    return { productId: p.id, name: p.name, price: p.price, portions: i.portions, imageUrl: p.imageUrl };
  });
  const pricePerPerson = Math.round(lines.reduce((s, l) => s + l.price * l.portions, 0));
  return createOrder(u, {
    menuId: null, menuName: 'Menú a tu medida', serviceType, lines, pricePerPerson,
    peopleCount, eventDate, deliveryTime, address, extras, paymentPlan, contactPhone, notes,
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
  if (o.status === status) return clone(o);
  // Igual que el trigger orders_cancel: un cancelado no se reabre, y cancelar
  // libera el horario y devuelve el stock de los extras.
  if (o.status === 'Cancelled') throw new ApiError('Un pedido cancelado no se puede reabrir: el cliente debe hacer uno nuevo');
  if (status === 'Cancelled') {
    const key = `${o.eventDate}#${o.deliveryTime}`;
    db().slots[key] = Math.max((db().slots[key] || 0) - 1, 0);
    (o.extras || []).forEach((e) => {
      const p = db().products.find((x) => x.id === e.productId);
      if (p && usesStock({ ...p, category: e.category || p.category })) p.stock += e.quantity;
    });
  }
  Object.assign(o, touch({ status, ...(status === 'Cancelled' ? { cancelledAt: new Date().toISOString() } : {}) }));
  save();
  return clone(o);
}
const checkRefund = (o, refund) => {
  if (!Number.isInteger(refund) || refund < 0 || refund > (o.amountPaid || 0))
    throw new ApiError('La devolución no puede ser mayor que lo pagado', '23514');
};
export async function cancelOrder(id, { cancelledBy, refundAmount }) {
  requireAdmin();
  const o = db().orders.find((x) => x.id === id);
  if (!o) throw new ApiError('Pedido no encontrado');
  const refund = Math.round(refundAmount) || 0;
  checkRefund(o, refund);
  if (!['customer', 'business'].includes(cancelledBy)) throw new ApiError('Indica quién cancela', '23514');
  await updateOrderStatus(id, 'Cancelled');
  Object.assign(o, touch({ cancelledBy, refundAmount: refund }));
  save();
  return clone(o);
}
export async function markRefunded(id, refundAmount) {
  await delay();
  requireAdmin();
  const o = db().orders.find((x) => x.id === id);
  if (!o) throw new ApiError('Pedido no encontrado');
  const refund = Math.round(refundAmount) || 0;
  checkRefund(o, refund);
  Object.assign(o, touch({ refundAmount: refund, refundedAt: new Date().toISOString() }));
  save();
  return clone(o);
}
export async function updateOrderPayment(id, amountPaid) {
  await delay();
  requireAdmin();
  const o = db().orders.find((x) => x.id === id);
  if (!o) throw new ApiError('Pedido no encontrado');
  if (!Number.isInteger(amountPaid) || amountPaid < 0 || amountPaid > o.total) throw new ApiError('Monto pagado inválido');
  if (amountPaid < (o.refundAmount || 0)) throw new ApiError('Lo pagado no puede quedar bajo la devolución anotada');
  Object.assign(o, touch({ amountPaid, transferReportedAt: amountPaid > o.amountPaid ? null : o.transferReportedAt }));
  save();
  return clone(o);
}

export async function updateOrderService(id, { travelMinutes, pickupStatus, pickupNotes, lossCharge }) {
  await delay();
  requireAdmin();
  const o = db().orders.find((x) => x.id === id);
  if (!o) throw new ApiError('No se encontró el registro o no tienes permiso para cambiarlo');
  const next = {};
  if (travelMinutes !== undefined) next.travelMinutes = travelMinutes;
  if (pickupStatus !== undefined) next.pickupStatus = pickupStatus;
  if (pickupNotes !== undefined) next.pickupNotes = pickupNotes.trim();
  if (lossCharge !== undefined) next.lossCharge = Math.round(lossCharge);
  const bad =
    (next.travelMinutes != null && !(Number.isInteger(next.travelMinutes) && next.travelMinutes >= 0 && next.travelMinutes <= 600)) ||
    (next.pickupStatus != null && !['done', 'missing'].includes(next.pickupStatus)) ||
    (next.pickupNotes && next.pickupNotes.length > 300) ||
    (next.lossCharge !== undefined && !(next.lossCharge >= 0 && next.lossCharge <= 100000000));
  if (bad) throw new ApiError('Revisa los datos: viaje de 0 a 600 minutos, nota de hasta 300 caracteres y cobro de 0 o más', '23514');
  Object.assign(o, touch(next));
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

export async function getCancellationPolicy() {
  await delay();
  return normalizePolicy(db().cancellationPolicy || DEFAULT_CANCELLATION);
}
export async function saveCancellationPolicy(p) {
  await delay();
  requireAdmin();
  const n = normalizePolicy(p);
  if (Number(p.partialDays) > Number(p.fullDays)) throw new ApiError('Revisa la política: días de 0 a 60 y porcentaje de 0 a 100', '23514');
  db().cancellationPolicy = n;
  save();
  return clone(n);
}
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

// ---------- costos: ingredientes, recetas, garzones y gastos ----------
/** Datos de ejemplo del demo (src/mock/costs.json), creados la primera vez. */
function costs() {
  const d = db();
  if (!d.costs) {
    const ingredients = demoCosts.ingredients.map(([name, unit, costPerUnit], i) => ({ id: `ing-${i + 1}`, name, unit, costPerUnit }));
    const ingId = new Map(ingredients.map((i) => [i.name, i.id]));
    const recipes = {};
    d.products.forEach((p) => {
      const r = demoCosts.recipes[p.name];
      if (r) recipes[p.id] = r.map(([name, quantity]) => ({ ingredientId: ingId.get(name), quantity }));
    });
    d.costs = { ingredients, recipes, waiterCost: demoCosts.waiterCost, expenses: [] };
    save();
  }
  return d.costs;
}
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function validIngredient(input, exceptId) {
  const name = (input.name || '').trim();
  if (!name || name.length > 80) throw new ApiError('El nombre es obligatorio (máximo 80 caracteres)');
  if (!['kg', 'l', 'un'].includes(input.unit)) throw new ApiError('Unidad inválida');
  const cost = Math.round(Number(input.costPerUnit));
  if (!Number.isFinite(cost) || cost < 0 || cost > 100000000) throw new ApiError('Precio inválido');
  if (costs().ingredients.some((i) => i.id !== exceptId && sameName(i.name, name))) {
    throw new ApiError('Ya existe un ingrediente con ese nombre', '23505');
  }
  return { name, unit: input.unit, costPerUnit: cost };
}

export async function listIngredients() {
  await delay();
  requireAdmin();
  return clone(costs().ingredients).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export async function createIngredient(input) {
  await delay();
  requireAdmin();
  const ing = { id: `ing-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...validIngredient(input) };
  costs().ingredients.push(ing);
  save();
  return clone(ing);
}
export async function updateIngredient(id, input) {
  await delay();
  requireAdmin();
  const ing = costs().ingredients.find((i) => i.id === id);
  if (!ing) throw new ApiError('No se encontró el registro o no tienes permiso para cambiarlo');
  Object.assign(ing, validIngredient(input, id));
  save();
  return clone(ing);
}
export async function deleteIngredient(id) {
  await delay();
  requireAdmin();
  const c = costs();
  c.ingredients = c.ingredients.filter((i) => i.id !== id);
  Object.keys(c.recipes).forEach((p) => (c.recipes[p] = c.recipes[p].filter((r) => r.ingredientId !== id)));
  save();
}
export async function listRecipes() {
  await delay();
  requireAdmin();
  const c = costs();
  const products = new Set(db().products.map((p) => p.id));
  return clone(Object.fromEntries(Object.entries(c.recipes).filter(([p, r]) => products.has(p) && r.length)));
}
export async function saveRecipe(productId, items) {
  await delay();
  requireAdmin();
  if (!db().products.some((p) => p.id === productId)) throw new ApiError('Producto no encontrado');
  if (!Array.isArray(items) || items.length > 40) throw new ApiError('Receta inválida (máximo 40 ingredientes)');
  const ids = new Set(costs().ingredients.map((i) => i.id));
  const merged = new Map();
  items.forEach((i) => {
    const q = Number(i.quantity);
    if (!ids.has(i.ingredientId) || !(q > 0) || q > 100000) throw new ApiError('Cantidad inválida en la receta');
    merged.set(i.ingredientId, (merged.get(i.ingredientId) || 0) + q);
  });
  costs().recipes[productId] = [...merged].map(([ingredientId, quantity]) => ({ ingredientId, quantity }));
  save();
}
const costSettings = () => {
  const c = costs();
  return {
    waiterCost: c.waiterCost,
    setupMinutes: c.setupMinutes ?? 30,
    maxPeoplePerDay: c.maxPeoplePerDay || 0,
    maxPeoplePerSlot: c.maxPeoplePerSlot || 0,
  };
};
export async function getCostSettings() {
  await delay();
  requireAdmin();
  return costSettings();
}
export async function saveCostSettings({ waiterCost, setupMinutes, maxPeoplePerDay, maxPeoplePerSlot }) {
  await delay();
  requireAdmin();
  const next = {};
  const check = (key, value, max, message) => {
    if (value === undefined) return;
    const v = Math.round(Number(value));
    if (!Number.isFinite(v) || v < 0 || v > max) throw new ApiError(message);
    next[key] = v;
  };
  check('waiterCost', waiterCost, 10000000, 'Monto inválido');
  check('setupMinutes', setupMinutes, 600, 'Revisa los datos: montaje de 0 a 600 minutos y máximo de personas de 0 a 100.000');
  check('maxPeoplePerDay', maxPeoplePerDay, 100000, 'Revisa los datos: montaje de 0 a 600 minutos y máximo de personas de 0 a 100.000');
  check('maxPeoplePerSlot', maxPeoplePerSlot, 100000, 'Revisa los datos: montaje de 0 a 600 minutos y máximo de personas de 0 a 100.000');
  Object.assign(costs(), next);
  save();
  return costSettings();
}
export async function listExpenses() {
  await delay();
  requireAdmin();
  return clone(costs().expenses).sort((a, b) => b.spentOn.localeCompare(a.spentOn));
}
export async function createExpense(input) {
  await delay();
  requireAdmin();
  const description = (input.description || '').trim();
  const amount = Math.round(Number(input.amount));
  if (!description || description.length > 120) throw new ApiError('Describe el gasto (máximo 120 caracteres)');
  if (!(amount >= 1) || amount > 1000000000) throw new ApiError('Monto inválido');
  if (!isValidDateString(input.spentOn)) throw new ApiError('Fecha inválida');
  const e = { id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, spentOn: input.spentOn, description, amount };
  costs().expenses.push(e);
  save();
  return clone(e);
}
export async function deleteExpense(id) {
  await delay();
  requireAdmin();
  costs().expenses = costs().expenses.filter((e) => e.id !== id);
  save();
}

// ---------- personal ----------
const STAFF_ROLES = ['waiter', 'driver', 'kitchen', 'setup', 'other'];
const staffList = () => (db().staff ||= []);
const assignments = () => (db().assignments ||= {});
function validStaff(input) {
  const name = (input.name || '').trim();
  const phone = (input.phone || '').trim();
  if (!name || name.length > 80 || phone.length > 30 || !STAFF_ROLES.includes(input.role)) {
    throw new ApiError('Escribe el nombre (máximo 80 caracteres); el teléfono puede tener hasta 30', '23514');
  }
  return { name, phone, role: input.role, active: input.active ?? true };
}

export async function listStaff() {
  await delay();
  requireAdmin();
  return clone(staffList()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export async function createStaff(input) {
  await delay();
  requireAdmin();
  const s = { id: crypto.randomUUID(), ...validStaff(input) };
  staffList().push(s);
  save();
  return clone(s);
}
export async function updateStaff(id, input) {
  await delay();
  requireAdmin();
  const s = staffList().find((x) => x.id === id);
  if (!s) throw new ApiError('No se encontró el registro o no tienes permiso para cambiarlo');
  Object.assign(s, validStaff(input));
  save();
  return clone(s);
}
export async function deleteStaff(id) {
  await delay();
  requireAdmin();
  db().staff = staffList().filter((s) => s.id !== id);
  const a = assignments();
  Object.keys(a).forEach((o) => (a[o] = a[o].filter((s) => s !== id)));
  save();
}
export async function listAssignments() {
  await delay();
  requireAdmin();
  return clone(Object.fromEntries(Object.entries(assignments()).filter(([, ids]) => ids.length)));
}
export async function setOrderStaff(orderId, staffIds) {
  await delay();
  requireAdmin();
  if (!db().orders.some((o) => o.id === orderId)) throw new ApiError('Pedido no encontrado');
  if (staffIds.length > 50) throw new ApiError('Máximo 50 personas por servicio');
  const ids = new Set(staffList().map((s) => s.id));
  if (staffIds.some((id) => !ids.has(id))) throw new ApiError('Esa persona ya no está en tu equipo');
  assignments()[orderId] = [...new Set(staffIds)];
  save();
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
