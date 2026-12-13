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

// ---------- carrito ----------
/** [{ id, productId, quantity, product }] — product es null si ya no existe. */
export async function getCart() {
  const rows = unwrap(
    await supabase.from('cart_items').select('id, product_id, quantity, products(*)').order('created_at')
  );
  return rows.map((r) => ({ id: r.id, productId: r.product_id, quantity: r.quantity, product: toProduct(r.products) || null }));
}

export async function getCartCount() {
  const rows = unwrap(await supabase.from('cart_items').select('quantity'));
  return rows.reduce((sum, r) => sum + r.quantity, 0);
}

/** Suma unidades del producto (crea la línea si no existe). */
export async function addToCart(productId, quantity = 1) {
  const existing = unwrap(await supabase.from('cart_items').select('id, quantity').eq('product_id', productId).maybeSingle());
  if (existing) {
    unwrap(await supabase.from('cart_items').update({ quantity: existing.quantity + quantity }).eq('id', existing.id));
  } else {
    unwrap(await supabase.from('cart_items').insert({ product_id: productId, quantity }));
  }
}

export async function setCartQuantity(cartItemId, quantity) {
  unwrap(await supabase.from('cart_items').update({ quantity }).eq('id', cartItemId));
}

export async function removeFromCart(cartItemId) {
  unwrap(await supabase.from('cart_items').delete().eq('id', cartItemId));
}

// ---------- horarios y pedidos ----------
export async function getAvailableTimes(date) {
  return unwrap(await supabase.rpc('available_times', { p_date: date })) || [];
}

/** La base arma el pedido desde el carrito y calcula precios, total, stock y cupo. */
export async function placeOrder({ eventDate, deliveryTime, address, peopleCount }) {
  return unwrap(
    await supabase.rpc('place_order', {
      p_event_date: eventDate,
      p_delivery_time: deliveryTime,
      p_address: address,
      p_people_count: peopleCount,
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
