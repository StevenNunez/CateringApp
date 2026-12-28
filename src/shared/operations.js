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
import { waNumber, waLink } from './whatsapp.js';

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
  // Lo que se cobra por vajilla o manteles que no volvieron (no es parte del total del pedido).
  const lossCharges = sum((r) => r.order.lossCharge || 0);
  // Pedidos cancelados: lo pagado que no se devuelve (política de cancelación).
  const cancelled = orders.filter((o) => o.status === 'Cancelled' && inRange(o.eventDate, from, to) && (o.amountPaid || 0) > 0);
  const cancellationsKept = cancelled.reduce((s, o) => s + Math.max(0, (o.amountPaid || 0) - (o.refundAmount || 0)), 0);
  const refundsPending = cancelled.filter((o) => !o.refundedAt && (o.refundAmount || 0) > 0).reduce((s, o) => s + o.refundAmount, 0);
  const profit = revenue + lossCharges + cancellationsKept - ingredientCost - waitersCost - otherCost;

  return {
    rows,
    expenses: periodExpenses,
    revenue,
    collected: sum((r) => Math.min(r.order.amountPaid || 0, r.order.total)),
    ingredientCost,
    waitersCost,
    otherCost,
    lossCharges,
    cancellationsKept,
    refundsPending,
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

// ---------- hora de salida, retiros y personal ----------
export const STAFF_ROLES = [
  { value: 'waiter', label: 'Garzón' },
  { value: 'driver', label: 'Chofer' },
  { value: 'kitchen', label: 'Cocina' },
  { value: 'setup', label: 'Montaje' },
  { value: 'other', label: 'Otro' },
];
export const staffRoleLabel = (role) => STAFF_ROLES.find((r) => r.value === role)?.label || role;

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return h * 60 + m;
};
const formatMinutes = (m) => {
  const d = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`;
};
const eventStart = (o) => new Date(`${o.eventDate}T${o.deliveryTime || '00:00'}:00`);

/**
 * A qué hora salir: hora de entrega − minutos de viaje − minutos para montar.
 * null si todavía no se anotó el viaje.
 */
export function departure(order, setupMinutes = 30) {
  if (order.travelMinutes == null || order.travelMinutes === '') return null;
  const minutes = toMinutes(order.deliveryTime) - Number(order.travelMinutes) - Number(setupMinutes || 0);
  return { time: formatMinutes(minutes), minutes, previousDay: minutes < 0 };
}

/** Lo que hay que ir a retirar después del evento (productos marcados "se retira"). */
export function returnables(order, products = []) {
  const byId = new Map(products.map((p) => [p.id, p]));
  return (order.extras || [])
    .filter((e) => byId.get(e.productId)?.returnable)
    .map((e) => ({ productId: e.productId, name: e.name, quantity: Number(e.quantity) }));
}

/**
 * Retiros pendientes: servicios ya hechos (entregados o con la hora pasada)
 * que tienen vajilla o manteles por retirar y todavía no se marcan.
 */
export function pendingPickups({ orders, products = [], now = new Date() }) {
  return orders
    .filter((o) => o.status !== 'Cancelled' && !o.pickupStatus && (o.status === 'Delivered' || eventStart(o) <= now))
    .map((o) => ({ order: o, items: returnables(o, products) }))
    .filter((x) => x.items.length)
    .sort((a, b) => a.order.eventDate.localeCompare(b.order.eventDate) || a.order.deliveryTime.localeCompare(b.order.deliveryTime));
}

/**
 * Servicios por día con lo necesario para salir: totales, saldo a cobrar en la
 * entrega, avisos, hora de salida, equipo asignado y faltantes de lo que
 * tienes (garzones, vajilla, manteles): si el producto tiene "Stock" mayor
 * que 0 en esas categorías, se toma como lo que tienes disponible por día.
 *
 * settings: { setupMinutes, maxPeoplePerDay } · staff: [{ id, name, role, ... }]
 * assignments: { [orderId]: [staffId] }
 */
export function agenda({ orders, products = [], from, to, now = new Date(), settings = {}, staff = [], assignments = {} }) {
  const { setupMinutes = 30, maxPeoplePerDay = 0 } = settings;
  const list = ordersInRange(orders, from, to).sort(
    (a, b) => a.eventDate.localeCompare(b.eventDate) || a.deliveryTime.localeCompare(b.deliveryTime)
  );
  const capacity = new Map(products.filter((p) => NON_FOOD_ALL.includes(p.category) && p.stock > 0).map((p) => [p.id, p]));
  const staffById = new Map(staff.map((s) => [s.id, s]));
  const days = new Map();
  list.forEach((o) => {
    if (!days.has(o.eventDate)) days.set(o.eventDate, []);
    days.get(o.eventDate).push(o);
  });
  return [...days].map(([date, orders]) => {
    const use = new Map();
    orders.forEach((o) =>
      (o.extras || []).forEach((e) => capacity.has(e.productId) && use.set(e.productId, (use.get(e.productId) || 0) + Number(e.quantity)))
    );
    const shortages = [...use]
      .filter(([id, n]) => n > capacity.get(id).stock)
      .map(([id, n]) => ({ productId: id, name: capacity.get(id).name, needed: n, have: capacity.get(id).stock }));

    const services = orders.map((o) => {
      const team = (assignments[o.id] || []).map((id) => staffById.get(id)).filter(Boolean);
      const missingWaiters = Math.max(orderWaiters(o) - team.filter((s) => s.role === 'waiter').length, 0);
      const upcoming = eventStart(o) > now && o.status !== 'Delivered';
      const alerts = orderAlerts(o, now);
      if (upcoming && missingWaiters > 0) {
        alerts.push({ level: 'warn', text: missingWaiters === 1 ? 'Falta 1 garzón por asignar' : `Faltan ${missingWaiters} garzones por asignar` });
      }
      if (upcoming && o.travelMinutes == null) alerts.push({ level: 'info', text: 'Anota los minutos de viaje' });
      return {
        order: o,
        alerts,
        toCollect: Math.max(o.total - (o.amountPaid || 0), 0),
        leave: departure(o, setupMinutes),
        team,
        missingWaiters,
        returnables: returnables(o, products),
      };
    });

    // La misma persona en más de un servicio del día.
    const byStaff = new Map();
    services.forEach((s) => s.team.forEach((p) => byStaff.set(p.id, [...(byStaff.get(p.id) || []), s.order.deliveryTime])));
    const conflicts = [...byStaff]
      .filter(([, times]) => times.length > 1)
      .map(([id, times]) => ({ staff: staffById.get(id), times }));

    const people = orders.reduce((s, o) => s + o.peopleCount, 0);
    // Primera salida del día: solo si todos los servicios tienen el viaje anotado.
    const leaves = services.every((s) => s.leave) ? services.map((s) => s.leave).sort((a, b) => a.minutes - b.minutes) : [];
    return {
      date,
      services,
      people,
      maxPeople: maxPeoplePerDay || 0,
      overCapacity: maxPeoplePerDay > 0 && people > maxPeoplePerDay,
      waiters: orders.reduce((s, o) => s + orderWaiters(o), 0),
      toCollect: orders.reduce((s, o) => s + Math.max(o.total - (o.amountPaid || 0), 0), 0),
      firstLeave: leaves[0] || null,
      shortages,
      conflicts,
    };
  });
}

/** Los servicios de cada persona del equipo en un rango (para su hoja). */
export function staffSchedule({ orders, staff = [], assignments = {}, from, to, setupMinutes = 30 }) {
  const list = ordersInRange(orders, from, to).sort(
    (a, b) => a.eventDate.localeCompare(b.eventDate) || a.deliveryTime.localeCompare(b.deliveryTime)
  );
  return staff
    .map((s) => ({
      staff: s,
      services: list.filter((o) => (assignments[o.id] || []).includes(s.id)).map((o) => ({ order: o, leave: departure(o, setupMinutes) })),
    }))
    .filter((x) => x.services.length)
    .sort((a, b) => a.staff.name.localeCompare(b.staff.name, 'es'));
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
  const intl = waNumber(order.contactPhone);
  return {
    tel: intl ? `tel:+${intl}` : null,
    whatsapp: waLink(order.contactPhone),
    maps: order.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address)}` : null,
  };
}
