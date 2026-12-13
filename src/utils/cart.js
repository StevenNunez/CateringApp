/**
 * Pedido en armado (el "carrito"): el menú elegido, las personas y los extras.
 * Vive en el navegador; los precios los recalcula la base al confirmar.
 *   { menuId, peopleCount, extras: { [productId]: cantidad } }
 */
const KEY = 'cateringapp-cart-v2';

export function readCart() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    return c && c.menuId ? { peopleCount: '', extras: {}, ...c } : null;
  } catch {
    return null;
  }
}

export function writeCart(cart) {
  if (cart?.menuId) localStorage.setItem(KEY, JSON.stringify(cart));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event('cartUpdated'));
}

export const clearCart = () => writeCart(null);

/** Elige un menú: conserva personas y extras si ya había un pedido en armado. */
export function chooseMenu(menu) {
  const prev = readCart();
  const people = Number(prev?.peopleCount) || 0;
  writeCart({
    menuId: menu.id,
    peopleCount: Math.max(people, menu.minPeople || 1),
    extras: prev?.extras || {},
  });
}

export const cartCount = () => (readCart() ? 1 : 0);
