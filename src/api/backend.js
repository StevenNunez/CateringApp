/**
 * Capa de datos de CateringApp sobre Supabase (Postgres + Storage).
 * Los componentes usan SOLO estas funciones (en `npm run dev:mock` se cambian
 * por src/mock/backend.js). Las reglas de acceso viven en supabase/schema.sql.
 */
import { supabase } from './supabaseClient.js';
import { normalizePolicy, DEFAULT_CANCELLATION } from '../shared/cancellation.js';

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** true si el error significa que no hay sesión válida. */
export const isAuthError = (error) =>
  ['28000', 'PGRST301', 'PGRST302'].includes(error?.code) || /JWT|not authenticated|Inicia sesión/i.test(error?.message || '');

/** { data, error } de Supabase → data o un ApiError con mensaje en español. */
function unwrap({ data, error }) {
  if (error) {
    let message = error.message || 'Error en el servidor';
    if (error.code === '42501' || /row-level security|permission denied/i.test(message)) {
      message = 'No tienes permiso para realizar esta acción';
    } else if (error.code === 'PGRST116') {
      message = 'No se encontró el registro o no tienes permiso para cambiarlo';
    } else if (/Failed to fetch|NetworkError/i.test(message)) {
      message = 'Sin conexión. Revisa tu internet.';
    }
    throw new ApiError(message, error.code);
  }
  return data;
}

/** Como unwrap, pero un dato fuera de rango (check de la tabla) se explica con `message`. */
const unwrapCheck = (res, message) => {
  if (res.error?.code === '23514') throw new ApiError(message, '23514');
  return unwrap(res);
};

// ---------- conversión filas (snake_case) ↔ app (camelCase) ----------
const toProduct = (r) =>
  r && {
    id: r.id,
    name: r.name,
    description: r.description,
    price: r.price,
    stock: r.stock,
    category: r.category,
    isVegetarian: r.is_vegetarian,
    isCombo: r.is_combo,
    returnable: Boolean(r.returnable),
    imageUrl: r.image_url,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
const fromProduct = (p) => {
  const row = {
    name: p.name,
    description: p.description,
    price: p.price,
    stock: p.stock,
    category: p.category,
    is_vegetarian: p.isVegetarian,
    is_combo: p.isCombo,
    returnable: p.returnable,
    image_url: p.imageUrl,
  };
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return row;
};
const toMenu = (r) =>
  r && {
    id: r.id,
    name: r.name,
    serviceType: r.service_type,
    description: r.description,
    imageUrl: r.image_url,
    minPeople: r.min_people,
    active: r.active,
    items: (r.menu_items || [])
      .map((i) => ({ productId: i.product_id, portions: Number(i.portions), product: toProduct(i.products) || null }))
      .sort((a, b) => (a.product?.name || '').localeCompare(b.product?.name || '', 'es')),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
const fromMenu = (m) => {
  const row = {
    name: m.name,
    service_type: m.serviceType,
    description: m.description,
    image_url: m.imageUrl,
    min_people: m.minPeople,
    active: m.active,
  };
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return row;
};
const toOrder = (r) => ({
  id: r.id,
  userId: r.user_id,
  userEmail: r.user_email,
  userName: r.user_name,
  eventDate: r.event_date,
  deliveryTime: r.delivery_time,
  address: r.address,
  peopleCount: r.people_count,
  items: r.items || [],
  total: r.total,
  menuId: r.menu_id,
  menuName: r.menu_name,
  serviceType: r.service_type,
  pricePerPerson: r.price_per_person,
  extras: r.extras || [],
  paymentPlan: r.payment_plan,
  amountPaid: r.amount_paid || 0,
  transferReportedAt: r.transfer_reported_at || null,
  contactPhone: r.contact_phone || '',
  notes: r.notes || '',
  travelMinutes: r.travel_minutes ?? null,
  pickupStatus: r.pickup_status || null,
  pickupNotes: r.pickup_notes || '',
  lossCharge: r.loss_charge || 0,
  cancelledAt: r.cancelled_at || null,
  cancelledBy: r.cancelled_by || null,
  refundAmount: r.refund_amount || 0,
  refundedAt: r.refunded_at || null,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

// ---------- productos ----------
export async function listProducts() {
  return unwrap(await supabase.from('products').select('*').order('name')).map(toProduct);
}

export async function createProduct(input) {
  return toProduct(unwrap(await supabase.from('products').insert(fromProduct(input)).select().single()));
}

export async function updateProduct(id, input) {
  return toProduct(unwrap(await supabase.from('products').update(fromProduct(input)).eq('id', id).select().single()));
}

export async function deleteProduct(id) {
  unwrap(await supabase.from('products').delete().eq('id', id));
}

// ---------- menús ----------
const MENU_SELECT = '*, menu_items(product_id, portions, products(*))';

/** Menús con sus productos. Un cliente ve los activos; el admin, todos (lo decide RLS). */
export async function listMenus() {
  return unwrap(await supabase.from('menus').select(MENU_SELECT).order('name')).map(toMenu);
}

async function replaceMenuItems(menuId, items) {
  unwrap(await supabase.from('menu_items').delete().eq('menu_id', menuId));
  if (items?.length) {
    unwrap(
      await supabase
        .from('menu_items')
        .insert(items.map((i) => ({ menu_id: menuId, product_id: i.productId, portions: i.portions })))
    );
  }
}

/** input: { name, serviceType, description, imageUrl, minPeople, active, items: [{ productId, portions }] } */
export async function createMenu(input) {
  const row = unwrap(await supabase.from('menus').insert(fromMenu(input)).select('id').single());
  await replaceMenuItems(row.id, input.items);
  return toMenu(unwrap(await supabase.from('menus').select(MENU_SELECT).eq('id', row.id).single()));
}

export async function updateMenu(id, input) {
  unwrap(await supabase.from('menus').update(fromMenu(input)).eq('id', id).select('id').single());
  if (input.items) await replaceMenuItems(id, input.items);
  return toMenu(unwrap(await supabase.from('menus').select(MENU_SELECT).eq('id', id).single()));
}

export async function deleteMenu(id) {
  unwrap(await supabase.from('menus').delete().eq('id', id));
}

// ---------- horarios y pedidos ----------
/** Horarios libres para esa fecha y ese número de personas (cupo por horario). */
export async function getAvailableTimes(date, people = 1) {
  return unwrap(await supabase.rpc('available_times', { p_date: date, p_people: Math.max(1, Math.round(people || 1)) })) || [];
}

/**
 * Pedido por menú. La base recalcula precios y total, descuenta el stock de los
 * extras y ocupa el cupo del horario. Devuelve { id, total, dueNow, ... }.
 *   extras: [{ productId, quantity }]   paymentPlan: 'deposit' | 'full'
 */
export async function placeOrder({ menuId, peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit', contactPhone, notes }) {
  return unwrap(
    await supabase.rpc('place_menu_order', {
      p_menu_id: menuId,
      p_people_count: peopleCount,
      p_event_date: eventDate,
      p_delivery_time: deliveryTime,
      p_address: address,
      p_extras: extras,
      p_payment_plan: paymentPlan,
      p_contact_phone: contactPhone ?? null,
      p_notes: notes ?? null,
    })
  );
}

/** Pedido de un menú armado por el cliente. items: [{ productId, portions }] */
export async function placeCustomOrder({ serviceType, items, peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit', contactPhone, notes }) {
  return unwrap(
    await supabase.rpc('place_custom_order', {
      p_service_type: serviceType,
      p_items: items,
      p_people_count: peopleCount,
      p_event_date: eventDate,
      p_delivery_time: deliveryTime,
      p_address: address,
      p_extras: extras,
      p_payment_plan: paymentPlan,
      p_contact_phone: contactPhone ?? null,
      p_notes: notes ?? null,
    })
  );
}

/** Pedidos visibles: los propios para un cliente, todos para un admin (lo decide RLS). */
export async function listOrders() {
  return unwrap(await supabase.from('orders').select('*').order('created_at', { ascending: false })).map(toOrder);
}

export async function updateOrderStatus(id, status) {
  unwrap(await supabase.from('orders').update({ status }).eq('id', id));
}

/**
 * Admin: cancela el pedido anotando quién canceló ('customer' | 'business') y
 * cuánto se devuelve de lo pagado. Libera el horario y el stock (trigger).
 */
export async function cancelOrder(id, { cancelledBy, refundAmount }) {
  return toOrder(
    unwrapCheck(
      await supabase
        .from('orders')
        .update({ status: 'Cancelled', cancelled_by: cancelledBy, refund_amount: Math.round(refundAmount) || 0 })
        .eq('id', id)
        .select()
        .single(),
      'La devolución no puede ser mayor que lo pagado'
    )
  );
}

/** Admin: anota que ya hizo la devolución (y el monto devuelto). */
export async function markRefunded(id, refundAmount) {
  return toOrder(
    unwrapCheck(
      await supabase
        .from('orders')
        .update({ refund_amount: Math.round(refundAmount) || 0, refunded_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single(),
      'La devolución no puede ser mayor que lo pagado'
    )
  );
}

/** Admin: registra cuánto lleva pagado el cliente (en pesos, entre 0 y el total). */
export async function updateOrderPayment(id, amountPaid) {
  unwrap(await supabase.from('orders').update({ amount_paid: amountPaid }).eq('id', id).select('id').single());
}

/**
 * Admin: datos para el servicio. Solo se cambian las claves que vienen.
 *   travelMinutes: minutos de viaje (null = sin anotar)
 *   pickupStatus: null (pendiente) | 'done' (retirado completo) | 'missing' (faltó algo)
 *   pickupNotes: qué faltó o se rompió · lossCharge: cuánto cobrar por eso
 */
export async function updateOrderService(id, { travelMinutes, pickupStatus, pickupNotes, lossCharge }) {
  const row = {
    travel_minutes: travelMinutes,
    pickup_status: pickupStatus,
    pickup_notes: pickupNotes === undefined ? undefined : pickupNotes.trim() || null,
    loss_charge: lossCharge === undefined ? undefined : Math.round(lossCharge),
  };
  Object.keys(row).forEach((k) => row[k] === undefined && delete row[k]);
  return toOrder(
    unwrapCheck(
      await supabase.from('orders').update(row).eq('id', id).select().single(),
      'Revisa los datos: viaje de 0 a 600 minutos, nota de hasta 300 caracteres y cobro de 0 o más'
    )
  );
}

// ---------- pagos ----------
const toPaymentSettings = (r) => ({
  bankName: r?.bank_name || '',
  accountType: r?.account_type || '',
  accountNumber: r?.account_number || '',
  holderName: r?.holder_name || '',
  holderRut: r?.holder_rut || '',
  transferEmail: r?.transfer_email || '',
  mercadopagoEnabled: Boolean(r?.mercadopago_enabled),
});

/** Datos de pago (transferencia y si Mercado Pago está activo). Requiere sesión. */
export async function getPaymentSettings() {
  return toPaymentSettings(unwrap(await supabase.from('payment_settings').select('*').maybeSingle()));
}

/** Admin: guarda los datos bancarios y activa/desactiva Mercado Pago. */
export async function savePaymentSettings(s) {
  const row = unwrap(
    await supabase
      .from('payment_settings')
      .update({
        bank_name: s.bankName?.trim() || null,
        account_type: s.accountType?.trim() || null,
        account_number: s.accountNumber?.trim() || null,
        holder_name: s.holderName?.trim() || null,
        holder_rut: s.holderRut?.trim() || null,
        transfer_email: s.transferEmail?.trim() || null,
        mercadopago_enabled: Boolean(s.mercadopagoEnabled),
      })
      .eq('id', true)
      .select('*')
      .single()
  );
  return toPaymentSettings(row);
}

/** Política de cancelación { fullDays, partialDays, partialPercent }. Pública. */
export async function getCancellationPolicy() {
  return normalizePolicy(unwrap(await supabase.rpc('get_cancellation_policy')) || DEFAULT_CANCELLATION);
}

/** Admin: guarda la política de cancelación. */
export async function saveCancellationPolicy(p) {
  const n = normalizePolicy(p);
  const row = unwrapCheck(
    await supabase
      .from('payment_settings')
      .update({ cancel_full_days: n.fullDays, cancel_partial_days: n.partialDays, cancel_partial_percent: n.partialPercent })
      .eq('id', true)
      .select('cancel_full_days, cancel_partial_days, cancel_partial_percent')
      .single(),
    'Revisa la política: días de 0 a 60 y porcentaje de 0 a 100'
  );
  return { fullDays: row.cancel_full_days, partialDays: row.cancel_partial_days, partialPercent: row.cancel_partial_percent };
}

/** Llama a la Edge Function "payments" y devuelve su respuesta o un ApiError. */
async function paymentsFn(body) {
  const { data, error } = await supabase.functions.invoke('payments', { body });
  if (error) {
    let message = 'No se pudo conectar con el sistema de pagos';
    try {
      message = (await error.context?.json())?.error || message;
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(message);
  }
  return data;
}

/**
 * Inicia el pago con Mercado Pago. mode: 'due' (abono o lo que corresponde) o
 * 'all' (todo el saldo). Devuelve { url } para redirigir al checkout.
 */
export async function payWithMercadoPago(orderId, mode = 'due') {
  return paymentsFn({ op: 'checkout', orderId, mode });
}

/** Al volver de Mercado Pago: revisa el pago y lo registra si está aprobado. */
export async function confirmMercadoPago(paymentId) {
  return paymentsFn({ op: 'confirm', paymentId: String(paymentId) });
}

/** El cliente avisa que hizo la transferencia (le llega un correo al admin). */
export async function reportTransfer(orderId) {
  return unwrap(await supabase.rpc('report_transfer', { p_order_id: orderId }));
}

// ---------- costos: ingredientes, recetas, garzones y gastos (solo admin) ----------
const toIngredient = (r) => ({ id: r.id, name: r.name, unit: r.unit, costPerUnit: r.cost_per_unit });
/** Como unwrap, pero un nombre repetido se explica en español. */
const unwrapIngredient = (res) => {
  if (res.error?.code === '23505') throw new ApiError('Ya existe un ingrediente con ese nombre', '23505');
  return toIngredient(unwrap(res));
};

export async function listIngredients() {
  return unwrap(await supabase.from('ingredients').select('*').order('name')).map(toIngredient);
}

/** input: { name, unit: 'kg'|'l'|'un', costPerUnit } */
export async function createIngredient(input) {
  return unwrapIngredient(
    await supabase
      .from('ingredients')
      .insert({ name: input.name.trim(), unit: input.unit, cost_per_unit: Math.round(input.costPerUnit) })
      .select()
      .single()
  );
}

export async function updateIngredient(id, input) {
  return unwrapIngredient(
    await supabase
      .from('ingredients')
      .update({ name: input.name.trim(), unit: input.unit, cost_per_unit: Math.round(input.costPerUnit) })
      .eq('id', id)
      .select()
      .single()
  );
}

export async function deleteIngredient(id) {
  unwrap(await supabase.from('ingredients').delete().eq('id', id));
}

/** { [productId]: [{ ingredientId, quantity }] } (quantity por porción en g, ml o un). */
export async function listRecipes() {
  const rows = unwrap(await supabase.from('recipe_items').select('product_id, ingredient_id, quantity'));
  const out = {};
  rows.forEach((r) => (out[r.product_id] ||= []).push({ ingredientId: r.ingredient_id, quantity: Number(r.quantity) }));
  return out;
}

export async function saveRecipe(productId, items) {
  unwrap(await supabase.rpc('save_recipe', { p_product_id: productId, p_items: items }));
}

const COST_COLUMNS = 'waiter_cost, setup_minutes, max_people_per_day, max_people_per_slot';
const toCostSettings = (r) => ({
  waiterCost: r?.waiter_cost || 0,
  setupMinutes: r?.setup_minutes ?? 30,
  maxPeoplePerDay: r?.max_people_per_day || 0,
  maxPeoplePerSlot: r?.max_people_per_slot || 0,
});

/** { waiterCost, setupMinutes (llegar antes para montar), maxPeoplePerDay y maxPeoplePerSlot (0 = sin límite) } */
export async function getCostSettings() {
  return toCostSettings(unwrap(await supabase.from('cost_settings').select(COST_COLUMNS).maybeSingle()));
}

/** Guarda solo las claves que vienen. */
export async function saveCostSettings({ waiterCost, setupMinutes, maxPeoplePerDay, maxPeoplePerSlot }) {
  const row = {
    waiter_cost: waiterCost,
    setup_minutes: setupMinutes,
    max_people_per_day: maxPeoplePerDay,
    max_people_per_slot: maxPeoplePerSlot,
  };
  Object.keys(row).forEach((k) => (row[k] === undefined ? delete row[k] : (row[k] = Math.round(row[k]))));
  return toCostSettings(
    unwrapCheck(
      await supabase.from('cost_settings').update(row).eq('id', true).select(COST_COLUMNS).single(),
      'Revisa los datos: montaje de 0 a 600 minutos y máximo de personas de 0 a 100.000'
    )
  );
}

const toExpense = (r) => ({ id: r.id, spentOn: r.spent_on, description: r.description, amount: r.amount });

export async function listExpenses() {
  return unwrap(await supabase.from('expenses').select('*').order('spent_on', { ascending: false })).map(toExpense);
}

/** input: { spentOn: 'YYYY-MM-DD', description, amount } */
export async function createExpense(input) {
  return toExpense(
    unwrap(
      await supabase
        .from('expenses')
        .insert({ spent_on: input.spentOn, description: input.description.trim(), amount: Math.round(input.amount) })
        .select()
        .single()
    )
  );
}

export async function deleteExpense(id) {
  unwrap(await supabase.from('expenses').delete().eq('id', id));
}

// ---------- personal (solo admin) ----------
const toStaff = (r) => ({ id: r.id, name: r.name, phone: r.phone || '', role: r.role, active: r.active });
const STAFF_INVALID = 'Escribe el nombre (máximo 80 caracteres); el teléfono puede tener hasta 30';
const fromStaff = (p) => ({ name: (p.name || '').trim(), phone: (p.phone || '').trim(), role: p.role, active: p.active ?? true });

export async function listStaff() {
  return unwrap(await supabase.from('staff').select('*').order('name')).map(toStaff);
}

/** input: { name, phone, role: 'waiter'|'driver'|'kitchen'|'setup'|'other', active } */
export async function createStaff(input) {
  return toStaff(unwrapCheck(await supabase.from('staff').insert(fromStaff(input)).select().single(), STAFF_INVALID));
}

export async function updateStaff(id, input) {
  return toStaff(unwrapCheck(await supabase.from('staff').update(fromStaff(input)).eq('id', id).select().single(), STAFF_INVALID));
}

export async function deleteStaff(id) {
  unwrap(await supabase.from('staff').delete().eq('id', id));
}

/** { [orderId]: [staffId] } */
export async function listAssignments() {
  const rows = unwrap(await supabase.from('order_staff').select('order_id, staff_id'));
  const out = {};
  rows.forEach((r) => (out[r.order_id] ||= []).push(r.staff_id));
  return out;
}

/** Reemplaza quién va a un servicio. */
export async function setOrderStaff(orderId, staffIds) {
  unwrap(await supabase.rpc('set_order_staff', { p_order_id: orderId, p_staff_ids: staffIds }));
}

// ---------- imágenes ----------
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const BUCKET = 'product-images';

/** Sube la imagen al bucket público y devuelve su URL. */
export async function uploadProductImage(file) {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError('La imagen debe ser JPG, PNG o WEBP');
  if (file.size > MAX_IMAGE_BYTES) throw new ApiError('La imagen supera los 5 MB');
  const path = `products/${crypto.randomUUID()}.${ext}`;
  unwrap(await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000' }));
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Las imágenes se guardan como URL pública: se usan tal cual. */
export async function resolveImageUrl(src) {
  return src && /^(https?:|data:)/.test(src) ? src : null;
}
