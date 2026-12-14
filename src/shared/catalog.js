/**
 * Tipos de producto que no son comida. Las mismas reglas que
 * create_order_internal en supabase/schema.sql.
 *
 * - Service (garzones): por unidad, sin stock.
 * - Tableware (vajilla por persona): la forma de servir (desechables, vajilla
 *   completa…). El cliente elige UNA y se cobra por cada persona del pedido.
 * - Rental (montaje): manteles y otros, por unidad. Sin stock: vuelven después.
 */
export const SERVICE = 'Service';
export const TABLEWARE = 'Tableware';
export const RENTAL = 'Rental';
export const NON_FOOD = [SERVICE, TABLEWARE, RENTAL];

/** true si el producto se come o se toma (va en menús y en recetas obligatorias). */
export const isFood = (p) => !NON_FOOD.includes(p?.category);
/** true si el producto no descuenta stock al pedirlo. */
export const usesStock = (p) => !NON_FOOD.includes(p?.category);

/** Manteles sugeridos: uno por mesa de 8 personas. */
export const suggestedTablecloths = (people) => (people > 0 ? Math.ceil(people / 8) : 0);

/** Forma de servir de un pedido: la línea de vajilla, o null si es solo la comida. */
export const servingOf = (order) => (order?.extras || []).find((e) => e.category === TABLEWARE) || null;
