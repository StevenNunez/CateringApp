/**
 * Ilustraciones de respaldo (public/img/ilustraciones) para menús y productos
 * sin foto: una por tipo de servicio y por categoría.
 */
const FILES = {
  Breakfast: 'breakfast',
  Lunch: 'lunch',
  Dinner: 'dinner',
  CoffeeBreak: 'coffeebreak',
  Cocktail: 'cocktail',
  Beverages: 'beverages',
  Desserts: 'desserts',
  Combos: 'combos',
  Service: 'service',
  Tableware: 'tableware',
  Rental: 'tableware',
};

export const illustrationFor = (kind) => `/img/ilustraciones/${FILES[kind] || 'lunch'}.svg`;

/** Portada de un menú: su foto, la de su primer plato con foto o la ilustración del servicio. */
export const menuCover = (menu) =>
  menu?.imageUrl || menu?.items?.find((i) => i.product?.imageUrl)?.product.imageUrl || null;
