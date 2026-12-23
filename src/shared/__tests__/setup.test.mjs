/** Lista "deja tu app lista para operar" (npm run test:unit). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupChecklist, duplicateNames } from '../setup.js';

const byId = (items) => Object.fromEntries(items.map((i) => [i.id, i]));

test('nombres repetidos sin importar mayúsculas ni espacios', () => {
  assert.deepEqual(duplicateNames([{ name: 'Pollo Crispy' }, { name: ' pollo crispy ' }, { name: 'Empanadas' }]), ['Pollo Crispy']);
  assert.deepEqual(duplicateNames([{ name: 'A' }, { name: 'B' }]), []);
});

test('app recién creada: todo pendiente y con la sección donde se arregla', () => {
  const items = byId(
    setupChecklist({
      paySettings: { bankName: 'Banco', mercadopagoEnabled: false },
      costSettings: { waiterCost: 0, maxPeoplePerDay: 0, maxPeoplePerSlot: 0 },
      products: [
        { id: 1, name: 'Pollo Crispy', category: 'Lunch' },
        { id: 2, name: 'pollo crispy', category: 'Lunch', imageUrl: 'x.jpg' },
        { id: 3, name: 'Garzón', category: 'Service' },
      ],
      recipes: {},
      staff: [{ name: 'Inactivo', active: false }],
    })
  );
  assert.equal(Object.values(items).filter((i) => i.done).length, 0);
  assert.equal(items.payments.tab, 'payments');
  assert.match(items.photos.detail, /^1 producto sin foto/);
  assert.match(items.duplicates.detail, /"Pollo Crispy"/);
  assert.match(items.recipes.detail, /^2 productos sin receta/);
  assert.equal(items.capacity.tab, 'agenda');
  assert.equal(items.staff.tab, 'staff');
});

test('todo configurado: nada pendiente; lo no cargado se omite', () => {
  const items = setupChecklist({
    paySettings: { mercadopagoEnabled: true },
    costSettings: { waiterCost: 25000, maxPeoplePerDay: 0, maxPeoplePerSlot: 80 },
    products: [{ id: 1, name: 'Empanadas', category: 'Lunch', imageUrl: 'e.jpg' }],
    recipes: { 1: [{ ingredientId: 9, quantity: 1 }] },
    staff: [{ name: 'Ana' }],
  });
  assert.equal(items.length, 7);
  assert.ok(items.every((i) => i.done));
  assert.deepEqual(
    setupChecklist({ products: [] }).map((i) => i.id),
    ['photos', 'duplicates']
  );
});
