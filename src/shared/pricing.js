/**
 * Precios de los pedidos por menú. Las mismas reglas que place_menu_order en
 * supabase/schema.sql (la base recalcula todo al confirmar el pedido).
 */
export const SERVICE_TYPES = ['Breakfast', 'Lunch', 'Dinner', 'CoffeeBreak', 'Cocktail'];
const SERVICE_LABELS = {
  Breakfast: 'Desayuno',
  Lunch: 'Almuerzo',
  Dinner: 'Cena',
  CoffeeBreak: 'Coffee break',
  Cocktail: 'Cóctel',
};
export const serviceLabel = (type) => SERVICE_LABELS[type] || type || 'Servicio';

/** Mínimo de personas de un menú armado por el cliente (custom_menu_min_people() en la base). */
export const CUSTOM_MIN_PEOPLE = 10;

/** Garzones sugeridos: 1 cada 15 personas. */
export const suggestedWaiters = (people) => (people > 0 ? Math.max(1, Math.ceil(people / 15)) : 0);

/** Porcentaje que se paga al hacer el pedido; el resto, el día de la entrega. */
export const DEPOSIT_PERCENT = 50;

/** Precio por persona: suma de precio × porciones de los productos del menú. */
export const menuPricePerPerson = (menu) =>
  Math.round((menu?.items || []).reduce((sum, i) => sum + (i.product?.price ?? 0) * Number(i.portions || 0), 0));

export const extrasTotal = (extras) => (extras || []).reduce((sum, e) => sum + e.price * e.quantity, 0);

export const depositAmount = (total) => Math.ceil((total * DEPOSIT_PERCENT) / 100);

/** Lo que se paga al confirmar: el abono o el total. */
export const dueNow = (total, plan) => (plan === 'full' ? total : depositAmount(total));

/** Estado de pago de un pedido. */
export function paymentSummary(order) {
  const total = order.total || 0;
  const paid = Math.min(order.amountPaid || 0, total);
  const deposit = depositAmount(total);
  const balance = total - paid;
  let state = 'unpaid';
  let label = order.paymentPlan === 'full' ? 'Pago total pendiente' : `Abono del ${DEPOSIT_PERCENT}% pendiente`;
  if (total > 0 && paid >= total) {
    state = 'paid';
    label = 'Pagado';
  } else if (paid >= deposit && paid > 0) {
    state = 'deposit';
    label = 'Abono pagado: saldo el día de la entrega';
  } else if (paid > 0) {
    state = 'partial';
    label = 'Pago parcial';
  }
  return { total, paid, deposit, balance, state, label };
}

/**
 * Monto a cobrar en línea. 'due': lo que falta del abono (o el saldo, si ya se
 * pagó el abono o eligió pago total). 'all': todo el saldo. Igual que
 * order_amount_due() en supabase/schema.sql.
 */
export function amountDue(order, mode = 'due') {
  const total = order.total || 0;
  const paid = order.amountPaid || 0;
  if (total - paid <= 0) return 0;
  const deposit = depositAmount(total);
  if (mode === 'due' && order.paymentPlan !== 'full' && paid < deposit) return deposit - paid;
  return total - paid;
}
