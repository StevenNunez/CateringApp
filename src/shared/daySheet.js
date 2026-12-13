/**
 * Hoja del día para el modo simulado: las mismas cuentas que day_sheet() en
 * supabase/schema.sql. Si cambias una, cambia la otra.
 */
import { DELIVERY_SLOTS } from './rules';

const TO_BASE = { g: ['kg', 1000], ml: ['l', 1000], kg: ['kg', 1], l: ['l', 1], un: ['un', 1] };

/**
 * orders: pedidos (formato de la app), products: catálogo,
 * recipes: { [productId]: [{ ingredient, unit, quantity }] }, settings: ops (camelCase).
 */
export function buildDaySheet({ date, orders, products, recipes = {}, settings }) {
  const day = orders
    .filter((o) => o.eventDate === date && o.status !== 'Cancelled')
    .sort((a, b) => a.deliveryTime.localeCompare(b.deliveryTime) || (a.createdAt || '').localeCompare(b.createdAt || ''));

  const slots = DELIVERY_SLOTS.map((t) => {
    const os = day.filter((o) => o.deliveryTime === t);
    return {
      deliveryTime: t,
      orders: os.length,
      people: os.reduce((s, o) => s + o.peopleCount, 0),
      waiters: os.reduce((s, o) => s + (o.waiters || 0), 0),
    };
  });

  const need = new Map(); // productId -> { name, menu, extra }
  const line = (id, name) => {
    if (!need.has(id)) need.set(id, { name, menu: 0, extra: 0 });
    return need.get(id);
  };
  day.forEach((o) => {
    (o.items || []).forEach((i) => (line(i.productId, i.name).menu += Number(i.portions) * o.peopleCount));
    (o.extras || []).forEach((e) => (line(e.productId, e.name).extra += e.quantity));
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const dishes = [...need]
    .map(([productId, n]) => {
      const p = byId.get(productId);
      const menuPortions = Math.ceil(n.menu);
      const stock = p ? p.stock : null;
      return {
        productId,
        name: p?.name || n.name,
        menuPortions,
        extraUnits: n.extra,
        total: menuPortions + n.extra,
        stock,
        missing: stock == null ? null : Math.max(menuPortions - stock, 0),
        hasRecipe: Boolean(recipes[productId]?.length),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const shop = new Map();
  dishes.forEach((d) =>
    (recipes[d.productId] || []).forEach((r) => {
      const [unit, div] = TO_BASE[r.unit] || [r.unit, 1];
      const key = `${r.ingredient}#${unit}`;
      const prev = shop.get(key) || { ingredient: r.ingredient, unit, quantity: 0 };
      prev.quantity += (r.quantity * d.total) / div;
      shop.set(key, prev);
    })
  );
  const ingredients = [...shop.values()]
    .map((i) => ({ ...i, quantity: Math.round(i.quantity * 100) / 100 }))
    .sort((a, b) => a.ingredient.localeCompare(b.ingredient, 'es'));

  return {
    date,
    totals: {
      orders: day.length,
      people: day.reduce((s, o) => s + o.peopleCount, 0),
      waiters: day.reduce((s, o) => s + (o.waiters || 0), 0),
    },
    limits: {
      maxPeoplePerDay: settings.maxPeoplePerDay,
      maxPeoplePerSlot: settings.maxPeoplePerSlot,
      maxOrdersPerSlot: settings.maxOrdersPerSlot,
      waitersAvailable: settings.waitersAvailable,
    },
    slots,
    orders: day.map((o) => ({
      id: o.id,
      deliveryTime: o.deliveryTime,
      status: o.status,
      menuName: o.menuName,
      serviceType: o.serviceType,
      peopleCount: o.peopleCount,
      waiters: o.waiters || 0,
      address: o.address,
      userName: o.userName,
      userEmail: o.userEmail,
      items: o.items,
      extras: o.extras,
    })),
    dishes,
    ingredients,
  };
}
