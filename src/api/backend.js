/**
 * Capa de datos de CateringApp sobre AWS Amplify (AppSync + DynamoDB + S3).
 * Los componentes usan SOLO estas funciones; así el backend se puede cambiar
 * sin tocar las pantallas.
 */
import { generateClient } from 'aws-amplify/data';
import { fetchAuthSession } from 'aws-amplify/auth';
import { uploadData, getUrl } from 'aws-amplify/storage';

const client = generateClient();

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** true si el error significa que no hay sesión válida. */
export const isAuthError = (error) =>
  ['NoValidAuthTokens', 'UserUnAuthenticatedException', 'NotAuthorizedException'].includes(error?.code || error?.name) ||
  /no current user|not authenticated|Unauthorized/i.test(error?.message || '');

/** Convierte la respuesta { data, errors } de Amplify en data o un ApiError. */
function unwrap({ data, errors }) {
  if (errors && errors.length > 0) {
    const e = errors[0];
    const code = e.errorType || '';
    let message = e.message || 'Error en el servidor';
    if (code.includes('Unauthorized')) message = 'No tienes permiso para realizar esta acción';
    throw new ApiError(message, code);
  }
  return data;
}

async function listAll(model, options = {}) {
  const items = [];
  let nextToken = null;
  do {
    const page = await model.list({ ...options, limit: 1000, nextToken });
    items.push(...unwrap(page));
    nextToken = page.nextToken;
  } while (nextToken);
  return items;
}

/** Con sesión se usa Cognito; sin sesión, el acceso de invitado (Identity Pool). */
async function readAuthMode() {
  try {
    const session = await fetchAuthSession();
    return session.tokens ? 'userPool' : 'identityPool';
  } catch {
    return 'identityPool';
  }
}

// ---------- productos ----------

export async function listProducts() {
  const products = await listAll(client.models.Product, { authMode: await readAuthMode() });
  return products.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
}

export async function createProduct(input) {
  return unwrap(await client.models.Product.create(input));
}

export async function updateProduct(id, input) {
  return unwrap(await client.models.Product.update({ id, ...input }));
}

export async function deleteProduct(id) {
  return unwrap(await client.models.Product.delete({ id }));
}

// ---------- carrito ----------

/** [{ id, productId, quantity, product }] — product es null si ya no existe. */
export async function getCart() {
  const [lines, products] = await Promise.all([listAll(client.models.CartItem), listProducts()]);
  const byId = new Map(products.map((p) => [p.id, p]));
  return lines.map((l) => ({ id: l.id, productId: l.productId, quantity: l.quantity, product: byId.get(l.productId) || null }));
}

/** Cantidad total de unidades en el carrito (para el ícono del navbar). */
export async function getCartCount() {
  const lines = await listAll(client.models.CartItem);
  return lines.reduce((sum, l) => sum + (l.quantity || 0), 0);
}

/** Suma unidades del producto (crea la línea si no existe). */
export async function addToCart(productId, quantity = 1) {
  const existing = await listAll(client.models.CartItem, { filter: { productId: { eq: productId } } });
  if (existing.length > 0) {
    const line = existing[0];
    return unwrap(await client.models.CartItem.update({ id: line.id, quantity: line.quantity + quantity }));
  }
  return unwrap(await client.models.CartItem.create({ productId, quantity }));
}

/** Fija la cantidad de una línea del carrito. */
export async function setCartQuantity(cartItemId, quantity) {
  return unwrap(await client.models.CartItem.update({ id: cartItemId, quantity }));
}

export async function removeFromCart(cartItemId) {
  return unwrap(await client.models.CartItem.delete({ id: cartItemId }));
}

// ---------- horarios y pedidos ----------

export async function getAvailableTimes(date) {
  return (unwrap(await client.queries.availableTimes({ date })) || []).filter(Boolean);
}

/** El servidor arma el pedido desde el carrito y calcula precios y total. */
export async function placeOrder({ eventDate, deliveryTime, address, peopleCount }) {
  return unwrap(await client.mutations.placeOrder({ eventDate, deliveryTime, address, peopleCount }));
}

const byCreatedAtDesc = (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '');

/**
 * Pedidos visibles para el usuario actual: las reglas de AppSync devuelven
 * solo los propios a un cliente y todos a un admin.
 */
export async function listOrders() {
  return (await listAll(client.models.Order)).sort(byCreatedAtDesc);
}

export async function updateOrderStatus(id, status) {
  return unwrap(await client.models.Order.update({ id, status }));
}

// ---------- imágenes ----------

const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Sube la imagen a S3 y devuelve su ruta ("products/…"). */
export async function uploadProductImage(file) {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError('La imagen debe ser JPG, PNG o WEBP');
  if (file.size > MAX_IMAGE_BYTES) throw new ApiError('La imagen supera los 5 MB');
  const path = `products/${crypto.randomUUID()}.${ext}`;
  await uploadData({ path, data: file, options: { contentType: file.type } }).result;
  return path;
}

const urlCache = new Map();
/** Devuelve una URL mostrable: URLs http se usan tal cual; rutas de S3 se firman. */
export async function resolveImageUrl(src) {
  if (!src) return null;
  if (/^https?:\/\//.test(src)) return src;
  if (!src.startsWith('products/')) return null;
  const cached = urlCache.get(src);
  if (cached && cached.expires > Date.now()) return cached.url;
  const { url, expiresAt } = await getUrl({ path: src, options: { expiresIn: 3600 } });
  const expires = (expiresAt instanceof Date ? expiresAt.getTime() : Date.now() + 3_600_000) - 60_000;
  urlCache.set(src, { url: url.toString(), expires });
  return url.toString();
}
