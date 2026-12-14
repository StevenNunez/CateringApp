/**
 * Estado del modo simulado (`npm run dev:mock`): vive en localStorage para que
 * sobreviva a recargas. Solo para probar la interfaz sin Supabase.
 */
import catalog from './products.json';
import sampleMenus from './menus.json';

const KEY = 'cateringapp-mock-v5';

export const MOCK_PASSWORD = 'Demo1234';
const SEED_USERS = [
  { uid: 'u-demo', email: 'demo@cateringapp.test', name: 'Cliente Demo', role: 'user', password: MOCK_PASSWORD, confirmed: true },
  { uid: 'u-admin', email: 'admin-demo@cateringapp.test', name: 'Admin Demo', role: 'admin', password: MOCK_PASSWORD, confirmed: true },
];

function seed() {
  const now = new Date().toISOString();
  const products = catalog.map((p) => ({
      id: p.sourceId,
      name: p.name,
      description: p.description,
      price: p.price,
      stock: p.stock,
      category: p.category,
      isVegetarian: p.isVegetarian,
      isCombo: p.isCombo,
      returnable: Boolean(p.returnable),
      imageUrl: null, // las fotos antiguas (Firebase) ya no existen
      createdAt: now,
      updatedAt: now,
    }));
  const byName = (name) => products.filter((p) => p.name === name).sort((a, b) => a.price - b.price)[0];
  const menus = sampleMenus.map((m, i) => ({
    id: `menu-${i + 1}`,
    name: m.name,
    serviceType: m.serviceType,
    description: m.description,
    imageUrl: null,
    minPeople: m.minPeople,
    active: true,
    items: m.items.filter(([n]) => byName(n)).map(([n, portions]) => ({ productId: byName(n).id, portions })),
    createdAt: now,
    updatedAt: now,
  }));
  return { users: SEED_USERS, session: null, products, menus, orders: [], slots: {}, staff: [], assignments: {} };
}

let state;
export function db() {
  if (!state) {
    try {
      state = JSON.parse(localStorage.getItem(KEY)) || seed();
    } catch {
      state = seed();
    }
  }
  return state;
}
export function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}
export function reset() {
  state = seed();
  save();
}

/** Latencia simulada para ver los estados de carga. */
const LATENCY = Number(new URLSearchParams(location.search).get('latency') ?? 350);
export const delay = (ms = LATENCY) => new Promise((r) => setTimeout(r, ms));

export function currentUser() {
  const s = db().session;
  return s ? db().users.find((u) => u.uid === s) || null : null;
}

export function mockError(name, message) {
  const e = new Error(message || name);
  e.name = name;
  return e;
}

if (typeof window !== 'undefined') window.__mockReset = () => { reset(); location.reload(); };
