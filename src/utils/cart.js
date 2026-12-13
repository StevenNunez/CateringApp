/**
 * Pedido en armado (el "carrito"). Vive en el navegador; los precios los
 * recalcula la base al confirmar. Es un menú de la carta o uno armado por el cliente:
 *   { menuId, peopleCount, extras: { [productId]: cantidad } }
 *   { custom: { serviceType, items: { [productId]: porciones } }, peopleCount, extras }
 * Los garzones van como extras (productos de la categoría 'Service').
 */
import { CUSTOM_MIN_PEOPLE } from '../shared/pricing';

const KEY = 'cateringapp-cart-v2';

const isCustom = (c) => Boolean(c?.custom && c.custom.serviceType);

export function readCart() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (!c || (!c.menuId && !isCustom(c))) return null;
    return { peopleCount: '', extras: {}, ...c, ...(isCustom(c) ? { custom: { items: {}, ...c.custom } } : {}) };
  } catch {
    return null;
  }
}

export function writeCart(cart) {
  if (cart?.menuId || isCustom(cart)) localStorage.setItem(KEY, JSON.stringify(cart));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event('cartUpdated'));
}

export const clearCart = () => writeCart(null);

/** Elige un menú de la carta: conserva personas y extras si ya había un pedido en armado. */
export function chooseMenu(menu) {
  const prev = readCart();
  const people = Number(prev?.peopleCount) || 0;
  writeCart({
    menuId: menu.id,
    peopleCount: Math.max(people, menu.minPeople || 1),
    extras: prev?.extras || {},
  });
}

/** Guarda el menú armado por el cliente: { serviceType, items: { [productId]: porciones } }. */
export function chooseCustomMenu(custom) {
  const prev = readCart();
  const people = Number(prev?.peopleCount) || 0;
  writeCart({
    custom,
    peopleCount: Math.max(people, CUSTOM_MIN_PEOPLE),
    extras: prev?.extras || {},
  });
}

export const cartCount = () => (readCart() ? 1 : 0);
