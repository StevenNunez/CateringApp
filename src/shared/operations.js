/**
 * Números del negocio para el admin: lista de compras y ganancia real.
 * Se calcula en el navegador con los pedidos, las recetas y los costos, igual
 * en la app real y en el demo.
 *
 * Recetas: { [productId]: [{ ingredientId, quantity }] } donde quantity es lo
 * que lleva UNA porción, en gramos (ingrediente por kg), ml (por litro) o
 * unidades.
 *
 * Vajilla ('Tableware') y montaje ('Rental') también pueden tener receta
 * (p. ej. el kit desechable: plato, cubiertos, vaso y servilleta); si no la
 * tienen, no se avisa: puede ser vajilla propia que se lleva y se retira.
 */

export const INGREDIENT_UNITS = [
  { value: 'kg', label: 'Kilo (kg)', recipe: 'g', per: 1000 },
  { value: 'l', label: 'Litro (l)', recipe: 'ml', per: 1000 },
  { value: 'un', label: 'Unidad', recipe: 'un', per: 1 },
];
const UNIT = Object.fromEntries(INGREDIENT_UNITS.map((u) => [u.value, u]));

/** Unidad en que se escribe la receta ('g', 'ml' o 'un'). */
export const recipeUnit = (unit) => UNIT[unit]?.recipe || unit;
/** Pasa la cantidad de la receta (g/ml/un) a la unidad de compra (kg/l/un). */
export const toPurchaseUnit = (quantity, unit) => Number(quantity) / (UNIT[unit]?.per || 1);

const isService = (line) => line.category === 'Service';
const NON_FOOD_EQUIPMENT = ['Tableware', 'Rental'];
/** Las líneas del menú no traen categoría: son comida. */
const isFoodLine = (line) => !line.category || !['Service', ...NON_FOOD_EQUIPMENT].includes(line.category);
const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);

/** Pedidos que cuentan: los no cancelados con fecha del evento en el rango. */
export function ordersInRange(orders, from, to) {
  return orders.filter((o) => o.status !== 'Cancelled' && inRange(o.eventDate, from, to));
}

/** Porciones de cada producto que hay que preparar en un pedido. */
export function orderPortions(order) {
  const out = new Map();
  const add = (id, name, n, food) => {
    const prev = out.get(id) || { productId: id, name, portions: 0, food };
    prev.portions += n;
    out.set(id, prev);
  };
  (order.items || []).forEach((i) => add(i.productId, i.name, Number(i.portions) * order.peopleCount, true));
  (order.extras || []).filter((e) => !isService(e)).forEach((e) => add(e.productId, e.name, Number(e.quantity), isFoodLine(e)));
  return [...out.values()];
}

/** Garzones contratados en un pedido. */
export const orderWaiters = (order) =>
  (order.extras || []).filter(isService).reduce((s, e) => s + Number(e.quantity), 0);

/** Costo de ingredientes de UNA porción de un producto (null si no tiene receta). */
export function productUnitCost(productId, recipes, ingredientsById) {
  const recipe = recipes[productId];
  if (!recipe?.length) return null;
  return recipe.reduce((s, r) => {
    const ing = ingredientsById.get(r.ingredientId);
    return ing ? s + toPurchaseUnit(r.quantity, ing.unit) * ing.costPerUnit : s;
  }, 0);
}

/** Costo estimado de un pedido: ingredientes + garzones. */
export function orderCost(order, { recipes, ingredientsById, waiterCost = 0 }) {
  let ingredients = 0;
  const withoutRecipe = [];
  orderPortions(order).forEach((p) => {
    const unit = productUnitCost(p.productId, recipes, ingredientsById);
    if (unit != null) ingredients += unit * p.portions;
    else if (p.food) withoutRecipe.push(p.name);
  });
  const waiters = orderWaiters(order) * waiterCost;
  return {
    ingredients: Math.round(ingredients),
    waiters: Math.round(waiters),
    total: Math.round(ingredients + waiters),
    withoutRecipe,
  };
}

/**
 * Lista de compras de los pedidos de un rango de fechas.
 * Devuelve qué preparar (porciones por plato), qué llevar (vajilla, manteles,
 * garzones), qué comprar (cantidades en kg/l/un con su costo) y los platos que
 * todavía no tienen receta.
 */
export function shoppingList({ orders, ingredients, recipes, from, to }) {
  const day = ordersInRange(orders, from, to);
  const ingredientsById = new Map(ingredients.map((i) => [i.id, i]));

  const dishes = new Map();
  day.forEach((o) =>
    orderPortions(o).forEach((p) => {
      const prev = dishes.get(p.productId) || { productId: p.productId, name: p.name, portions: 0, food: p.food };
      prev.portions += p.portions;
      dishes.set(p.productId, prev);
    })
  );

  const buy = new Map();
  const withoutRecipe = [];
  dishes.forEach((d) => {
    const recipe = recipes[d.productId];
    if (!recipe?.length) {
      if (d.food) withoutRecipe.push(d.name);
      return;
    }
    recipe.forEach((r) => {
      const ing = ingredientsById.get(r.ingredientId);
      if (!ing) return;
      const prev = buy.get(ing.id) || { ingredientId: ing.id, name: ing.name, unit: ing.unit, quantity: 0, usedIn: [] };
      prev.quantity += toPurchaseUnit(r.quantity, ing.unit) * d.portions;
      if (!prev.usedIn.includes(d.name)) prev.usedIn.push(d.name);
      buy.set(ing.id, prev);
    });
  });

  const items = [...buy.values()]
    .map((b) => {
      const ing = ingredientsById.get(b.ingredientId);
      // Por unidad se compra entero; por kilo/litro se redondea a 2 decimales.
      const quantity = b.unit === 'un' ? Math.ceil(b.quantity - 1e-9) : Math.round(b.quantity * 100) / 100;
      return { ...b, quantity, cost: Math.round(quantity * ing.costPerUnit) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  return {
    orders: day,
    people: day.reduce((s, o) => s + o.peopleCount, 0),
    waiters: day.reduce((s, o) => s + orderWaiters(o), 0),
    dishes: [...dishes.values()]
      .filter((d) => d.food)
      .map((d) => ({ ...d, portions: Math.round(d.portions * 10) / 10 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    equipment: [...dishes.values()]
      .filter((d) => !d.food)
      .map((d) => ({ productId: d.productId, name: d.name, quantity: d.portions }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    items,
    total: items.reduce((s, i) => s + i.cost, 0),
    withoutRecipe: withoutRecipe.sort((a, b) => a.localeCompare(b, 'es')),
  };
}

/**
 * Finanzas del periodo: lo vendido, lo cobrado, lo que costó y lo que queda.
 * Cuenta los pedidos no cancelados por fecha del evento y los gastos por fecha.
 */
export function finances({ orders, ingredients, recipes, waiterCost = 0, expenses = [], from, to }) {
  const ingredientsById = new Map(ingredients.map((i) => [i.id, i]));
  const rows = ordersInRange(orders, from, to)
    .map((o) => {
      const cost = orderCost(o, { recipes, ingredientsById, waiterCost });
      const profit = o.total - cost.total;
      return { order: o, cost, profit, margin: o.total ? profit / o.total : 0 };
    })
    .sort((a, b) => a.order.eventDate.localeCompare(b.order.eventDate) || a.order.deliveryTime.localeCompare(b.order.deliveryTime));

  const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
  const periodExpenses = expenses.filter((e) => inRange(e.spentOn, from, to));
  const revenue = sum((r) => r.order.total);
  const ingredientCost = sum((r) => r.cost.ingredients);
  const waitersCost = sum((r) => r.cost.waiters);
  const otherCost = periodExpenses.reduce((s, e) => s + e.amount, 0);
  const profit = revenue - ingredientCost - waitersCost - otherCost;

  return {
    rows,
    expenses: periodExpenses,
    revenue,
    collected: sum((r) => Math.min(r.order.amountPaid || 0, r.order.total)),
    ingredientCost,
    waitersCost,
    otherCost,
    profit,
    margin: revenue ? profit / revenue : 0,
    missingRecipes: [...new Set(rows.flatMap((r) => r.cost.withoutRecipe))].sort((a, b) => a.localeCompare(b, 'es')),
  };
}

/** Date → "YYYY-MM-DD" con la fecha local. */
const toLocalDateString = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** Rangos rápidos para los filtros. */
export function quickRanges(today = new Date()) {
  const d = (offset) => toLocalDateString(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  const dow = (today.getDay() + 6) % 7; // lunes = 0
  return [
    { id: 'today', label: 'Hoy', from: d(0), to: d(0) },
    { id: 'tomorrow', label: 'Mañana', from: d(1), to: d(1) },
    { id: 'week', label: 'Esta semana', from: d(-dow), to: d(6 - dow) },
    { id: 'next7', label: 'Próximos 7 días', from: d(0), to: d(6) },
    {
      id: 'month',
      label: 'Este mes',
      from: toLocalDateString(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: toLocalDateString(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
    },
  ];
}

/** "12,5 kg" / "250 g" / "3 un" con formato chileno. */
export function formatQuantity(quantity, unit) {
  const n = Number(quantity);
  if (unit === 'kg' && n < 1) return `${Math.round(n * 1000).toLocaleString('es-CL')} g`;
  if (unit === 'l' && n < 1) return `${Math.round(n * 1000).toLocaleString('es-CL')} ml`;
  return `${n.toLocaleString('es-CL', { maximumFractionDigits: 2 })} ${unit}`;
}

// ---------- agenda de servicios ----------
const NON_FOOD_ALL = ['Service', 'Tableware', 'Rental'];
const due = (o) => (o.paymentPlan === 'full' ? o.total : Math.ceil(o.total / 2));

/**
 * Avisos de un pedido para que el servicio salga bien.
 * now: Date (para saber si el evento es pronto).
 */
export function orderAlerts(order, now = new Date()) {
  if (order.status === 'Cancelled' || order.status === 'Delivered') return [];
  const out = [];
  const start = new Date(`${order.eventDate}T${order.deliveryTime || '00:00'}:00`);
  const hours = (start - now) / 3600000;
  const soon = hours <= 48;
  if ((order.amountPaid || 0) < due(order)) {
    out.push({ level: soon ? 'danger' : 'warn', text: order.paymentPlan === 'full' ? 'Sin pagar' : 'Sin abono pagado' });
  }
  if (order.status === 'Pending') out.push({ level: soon ? 'danger' : 'warn', text: 'Pendiente de confirmar' });
  if (!order.contactPhone) out.push({ level: 'warn', text: 'Sin teléfono de contacto' });
  if (hours < 0 && ['Confirmed', 'Pending', 'InProgress', 'Shipped'].includes(order.status)) {
    out.push({ level: 'warn', text: 'Ya pasó la hora: actualiza el estado' });
  }
  return out;
}

/**
 * Servicios por día con lo necesario para salir: totales, saldo a cobrar en la
 * entrega, avisos y faltantes de lo que tienes (garzones, vajilla, manteles):
 * si el producto tiene "Stock" mayor que 0 en esas categorías, se toma como lo
 * que tienes disponible por día.
 */
export function agenda({ orders, products = [], from, to, now = new Date() }) {
  const list = ordersInRange(orders, from, to).sort(
    (a, b) => a.eventDate.localeCompare(b.eventDate) || a.deliveryTime.localeCompare(b.deliveryTime)
  );
  const capacity = new Map(products.filter((p) => NON_FOOD_ALL.includes(p.category) && p.stock > 0).map((p) => [p.id, p]));
  const days = new Map();
  list.forEach((o) => {
    if (!days.has(o.eventDate)) days.set(o.eventDate, []);
    days.get(o.eventDate).push(o);
  });
  return [...days].map(([date, services]) => {
    const use = new Map();
    services.forEach((o) =>
      (o.extras || []).forEach((e) => capacity.has(e.productId) && use.set(e.productId, (use.get(e.productId) || 0) + Number(e.quantity)))
    );
    const shortages = [...use]
      .filter(([id, n]) => n > capacity.get(id).stock)
      .map(([id, n]) => ({ productId: id, name: capacity.get(id).name, needed: n, have: capacity.get(id).stock }));
    return {
      date,
      services: services.map((o) => ({ order: o, alerts: orderAlerts(o, now), toCollect: Math.max(o.total - (o.amountPaid || 0), 0) })),
      people: services.reduce((s, o) => s + o.peopleCount, 0),
      waiters: services.reduce((s, o) => s + orderWaiters(o), 0),
      toCollect: services.reduce((s, o) => s + Math.max(o.total - (o.amountPaid || 0), 0), 0),
      shortages,
    };
  });
}

/** Lo que hay que llevar a UN servicio, para la hoja del servicio. */
export function serviceSheet(order) {
  const food = (order.items || []).map((i) => ({ name: i.name, portions: Math.round(Number(i.portions) * order.peopleCount * 10) / 10 }));
  const extras = order.extras || [];
  const by = (pred) => extras.filter(pred).map((e) => ({ name: e.name, quantity: Number(e.quantity) }));
  return {
    food,
    extraFood: by((e) => isFoodLine(e) && e.category !== 'Beverages'),
    drinks: by((e) => e.category === 'Beverages'),
    serving: extras.find((e) => e.category === 'Tableware') || null,
    rentals: by((e) => e.category === 'Rental'),
    waiters: orderWaiters(order),
    toCollect: Math.max(order.total - (order.amountPaid || 0), 0),
  };
}

/** Enlaces útiles: llamar, WhatsApp y cómo llegar. */
export function contactLinks(order) {
  const digits = (order.contactPhone || '').replace(/\D/g, '');
  // Chile: un celular de 9 dígitos sin código de país se completa con 56.
  const intl = digits.length === 9 && digits.startsWith('9') ? `56${digits}` : digits;
  return {
    tel: digits ? `tel:+${intl}` : null,
    whatsapp: digits ? `https://wa.me/${intl}` : null,
    maps: order.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}` : null,
  };
}
