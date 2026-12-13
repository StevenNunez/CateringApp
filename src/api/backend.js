/**
 * Capa de datos de CateringApp sobre Supabase (Postgres + Storage).
 * Los componentes usan SOLO estas funciones (en `npm run dev:mock` se cambian
 * por src/mock/backend.js). Las reglas de acceso viven en supabase/schema.sql.
 */
import { supabase } from './supabaseClient.js';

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
  waiters: r.waiters || 0,
  waiterPrice: r.waiter_price || 0,
  amountPaid: r.amount_paid || 0,
  transferReportedAt: r.transfer_reported_at || null,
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
/** Horarios con lugar para `people` personas en esa fecha (cupos por personas y por pedidos). */
export async function getAvailableTimes(date, people = 1) {
  return unwrap(await supabase.rpc('available_times', { p_date: date, p_people: Math.max(1, people || 1) })) || [];
}

/** Garzones que quedan libres en una fecha. */
export async function getWaitersLeft(date) {
  return unwrap(await supabase.rpc('waiters_left', { p_date: date })) ?? 0;
}

/**
 * Pedido por menú. La base recalcula precios y total, descuenta el stock de los
 * extras, ocupa el cupo del horario y reserva los garzones. Devuelve { id, total, dueNow, ... }.
 *   extras: [{ productId, quantity }]   paymentPlan: 'deposit' | 'full'   waiters: número (0 = sin garzones)
 */
export async function placeOrder({ menuId, peopleCount, eventDate, deliveryTime, address, extras = [], paymentPlan = 'deposit', waiters = 0 }) {
  return unwrap(
    await supabase.rpc('place_menu_order', {
      p_menu_id: menuId,
      p_people_count: peopleCount,
      p_event_date: eventDate,
      p_delivery_time: deliveryTime,
      p_address: address,
      p_extras: extras,
      p_payment_plan: paymentPlan,
      p_waiters: waiters,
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

/** Admin: registra cuánto lleva pagado el cliente (en pesos, entre 0 y el total). */
export async function updateOrderPayment(id, amountPaid) {
  unwrap(await supabase.from('orders').update({ amount_paid: amountPaid }).eq('id', id).select('id').single());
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

// ---------- operación: cupos, garzones, hoja del día y recetas ----------
const toOpsSettings = (r) => ({
  maxOrdersPerSlot: r?.max_orders_per_slot ?? 2,
  maxPeoplePerSlot: r?.max_people_per_slot ?? 120,
  maxPeoplePerDay: r?.max_people_per_day ?? 300,
  waitersAvailable: r?.waiters_available ?? 4,
  peoplePerWaiter: r?.people_per_waiter ?? 20,
  waiterPrice: r?.waiter_price ?? 40000,
});

/** Precio de los garzones y cupos. Requiere sesión. */
export async function getOpsSettings() {
  return toOpsSettings(unwrap(await supabase.from('ops_settings').select('*').maybeSingle()));
}

/** Admin: guarda cupos y valores de los garzones. */
export async function saveOpsSettings(s) {
  const row = unwrap(
    await supabase
      .from('ops_settings')
      .update({
        max_orders_per_slot: s.maxOrdersPerSlot,
        max_people_per_slot: s.maxPeoplePerSlot,
        max_people_per_day: s.maxPeoplePerDay,
        waiters_available: s.waitersAvailable,
        people_per_waiter: s.peoplePerWaiter,
        waiter_price: s.waiterPrice,
      })
      .eq('id', true)
      .select('*')
      .single()
  );
  return toOpsSettings(row);
}

/** Admin: hoja del día (pedidos, personas, platos a preparar, faltantes y compras). */
export async function getDaySheet(date) {
  return unwrap(await supabase.rpc('day_sheet', { p_date: date }));
}

/** Admin: ingredientes por porción de un producto. */
export async function getRecipe(productId) {
  return unwrap(await supabase.from('recipe_items').select('*').eq('product_id', productId).order('ingredient')).map((r) => ({
    ingredient: r.ingredient,
    unit: r.unit,
    quantity: Number(r.quantity),
  }));
}

/** Admin: reemplaza la receta de un producto. items: [{ ingredient, unit, quantity }] */
export async function saveRecipe(productId, items) {
  unwrap(await supabase.from('recipe_items').delete().eq('product_id', productId));
  if (items?.length) {
    unwrap(
      await supabase
        .from('recipe_items')
        .insert(items.map((i) => ({ product_id: productId, ingredient: i.ingredient.trim(), unit: i.unit, quantity: i.quantity })))
    );
  }
  return getRecipe(productId);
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
