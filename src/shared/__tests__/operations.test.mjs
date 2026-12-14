/** Cuentas de la lista de compras y de la ganancia real (npm run test:unit). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoppingList, finances, orderCost, productUnitCost, quickRanges, formatQuantity } from '../operations.js';

const ingredients = [
  { id: 'carne', name: 'Carne de vacuno', unit: 'kg', costPerUnit: 15000 },
  { id: 'papa', name: 'Papa', unit: 'kg', costPerUnit: 1000 },
  { id: 'aceite', name: 'Aceite', unit: 'l', costPerUnit: 3000 },
  { id: 'pan', name: 'Pan', unit: 'un', costPerUnit: 300 },
];
const recipes = {
  lomo: [{ ingredientId: 'carne', quantity: 150 }, { ingredientId: 'papa', quantity: 200 }, { ingredientId: 'aceite', quantity: 20 }],
  sandwich: [{ ingredientId: 'carne', quantity: 100 }, { ingredientId: 'pan', quantity: 1 }],
};
const order = (o) => ({ status: 'Pending', deliveryTime: '13:00', amountPaid: 0, extras: [], ...o });
const orders = [
  // 20 personas × 1 lomo saltado + 2 garzones
  order({ id: 'a', eventDate: '2027-01-10', peopleCount: 20, total: 400000, amountPaid: 200000, menuName: 'Almuerzo',
    items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }],
    extras: [{ productId: 'garzon', name: 'Garzón', quantity: 2, category: 'Service' }, { productId: 'sandwich', name: 'Sándwich', quantity: 5, category: 'Breakfast' }] }),
  // 10 personas × ½ lomo + 1 bebida sin receta
  order({ id: 'b', eventDate: '2027-01-11', peopleCount: 10, total: 120000, menuName: 'Menú a tu medida',
    items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 0.5 }, { productId: 'bebida', name: 'Bebida', portions: 1 }] }),
  order({ id: 'c', eventDate: '2027-01-10', peopleCount: 50, total: 900000, status: 'Cancelled',
    items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }] }),
  order({ id: 'd', eventDate: '2027-02-01', peopleCount: 10, total: 100000, items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }] }),
];

test('lista de compras: suma porciones × personas, extras, sin cancelados ni fuera de fecha', () => {
  const l = shoppingList({ orders, ingredients, recipes, from: '2027-01-10', to: '2027-01-11' });
  assert.deepEqual(l.orders.map((o) => o.id), ['a', 'b']);
  assert.equal(l.people, 30);
  assert.equal(l.waiters, 2);
  assert.deepEqual(l.dishes.map((d) => [d.name, d.portions]), [['Bebida', 10], ['Lomo saltado', 25], ['Sándwich', 5]]);
  assert.deepEqual(l.withoutRecipe, ['Bebida']);
  const q = Object.fromEntries(l.items.map((i) => [i.name, [i.quantity, i.unit, i.cost]]));
  // carne: 25 × 150 g + 5 × 100 g = 4,25 kg
  assert.deepEqual(q['Carne de vacuno'], [4.25, 'kg', 63750]);
  assert.deepEqual(q.Papa, [5, 'kg', 5000]);
  assert.deepEqual(q.Aceite, [0.5, 'l', 1500]);
  assert.deepEqual(q.Pan, [5, 'un', 1500]);
  assert.equal(l.total, 63750 + 5000 + 1500 + 1500);
});

test('las unidades se compran enteras', () => {
  const l = shoppingList({
    orders: [order({ id: 'x', eventDate: '2027-01-10', peopleCount: 3, total: 1, items: [{ productId: 'h', name: 'H', portions: 1 }] })],
    ingredients: [{ id: 'huevo', name: 'Huevo', unit: 'un', costPerUnit: 200 }],
    recipes: { h: [{ ingredientId: 'huevo', quantity: 0.5 }] },
  });
  assert.equal(l.items[0].quantity, 2); // 1,5 huevos → 2
});

test('costo por porción y por pedido', () => {
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  // 0,15 × 15000 + 0,2 × 1000 + 0,02 × 3000 = 2250 + 200 + 60
  assert.equal(productUnitCost('lomo', recipes, byId), 2510);
  assert.equal(productUnitCost('bebida', recipes, byId), null);
  const c = orderCost(orders[0], { recipes, ingredientsById: byId, waiterCost: 25000 });
  // 20 × 2510 + 5 × (1500 + 300) + 2 garzones
  assert.deepEqual(c, { ingredients: 50200 + 9000, waiters: 50000, total: 109200, withoutRecipe: [] });
});

test('finanzas: vendido, cobrado, costos, gastos y lo que queda', () => {
  const f = finances({
    orders, ingredients, recipes, waiterCost: 25000, from: '2027-01-01', to: '2027-01-31',
    expenses: [{ id: 'g', spentOn: '2027-01-05', description: 'Gas', amount: 20000 }, { id: 'h', spentOn: '2027-02-05', description: 'Fuera', amount: 999 }],
  });
  assert.equal(f.rows.length, 2);
  assert.equal(f.revenue, 520000);
  assert.equal(f.collected, 200000);
  assert.equal(f.ingredientCost, 59200 + 12550); // pedido b: 5 porciones de lomo
  assert.equal(f.waitersCost, 50000);
  assert.equal(f.otherCost, 20000);
  assert.equal(f.profit, 520000 - 71750 - 50000 - 20000);
  assert.deepEqual(f.missingRecipes, ['Bebida']);
});

test('rangos rápidos y formato de cantidades', () => {
  const r = Object.fromEntries(quickRanges(new Date(2027, 0, 13)).map((x) => [x.id, [x.from, x.to]])); // miércoles
  assert.deepEqual(r.today, ['2027-01-13', '2027-01-13']);
  assert.deepEqual(r.week, ['2027-01-11', '2027-01-17']);
  assert.deepEqual(r.month, ['2027-01-01', '2027-01-31']);
  assert.equal(formatQuantity(0.25, 'kg'), '250 g');
  assert.equal(formatQuantity(4.25, 'kg'), '4,25 kg');
  assert.equal(formatQuantity(3, 'un'), '3 un');
});

test('vajilla y manteles: van a "qué llevar", con costo si tienen receta y sin avisos de receta', () => {
  const o = order({
    id: 'v', eventDate: '2027-03-01', peopleCount: 40, total: 1, items: [{ productId: 'lomo', name: 'Lomo saltado', portions: 1 }],
    extras: [
      { productId: 'desech', name: 'Desechables', quantity: 40, category: 'Tableware' },
      { productId: 'mantel', name: 'Mantel', quantity: 5, category: 'Rental' },
      { productId: 'garzon', name: 'Garzón', quantity: 3, category: 'Service' },
    ],
  });
  const ings = [...ingredients, { id: 'plato', name: 'Plato desechable', unit: 'un', costPerUnit: 120 }];
  const rec = { ...recipes, desech: [{ ingredientId: 'plato', quantity: 1 }] };
  const l = shoppingList({ orders: [o], ingredients: ings, recipes: rec });
  assert.deepEqual(l.dishes.map((d) => d.name), ['Lomo saltado']);
  assert.deepEqual(l.equipment.map((e) => [e.name, e.quantity]), [['Desechables', 40], ['Mantel', 5]]);
  assert.equal(l.waiters, 3);
  assert.deepEqual(l.withoutRecipe, []); // el mantel no tiene receta y no se avisa
  assert.deepEqual(l.items.find((i) => i.name === 'Plato desechable').quantity, 40);
  const c = orderCost(o, { recipes: rec, ingredientsById: new Map(ings.map((i) => [i.id, i])) });
  assert.equal(c.ingredients, 40 * 2510 + 40 * 120);
  assert.deepEqual(c.withoutRecipe, []);
});
