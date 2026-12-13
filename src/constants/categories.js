/** Categorías de productos: el valor guardado (en inglés) y su nombre en pantalla. */
export const CATEGORIES = ['Breakfast', 'Lunch', 'Dinner', 'Beverages', 'Desserts', 'Combos', 'Service'];

const LABELS = {
  All: 'Todos',
  Breakfast: 'Desayuno',
  Lunch: 'Almuerzo',
  Dinner: 'Cena',
  Beverages: 'Bebidas',
  Desserts: 'Postres',
  Combos: 'Combos',
  Service: 'Servicios (garzones)',
};

export const categoryLabel = (category) => LABELS[category] || category || 'Sin categoría';
