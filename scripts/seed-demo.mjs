/**
 * Crea las cuentas demo y productos de ejemplo en Firebase Emulator Suite.
 *
 *   npm run emulators   # en una terminal
 *   npm run seed:demo   # en otra
 *
 * Por seguridad SOLO corre contra los emuladores: si las variables
 * FIREBASE_AUTH_EMULATOR_HOST / FIRESTORE_EMULATOR_HOST no apuntan a localhost,
 * el script se detiene sin tocar nada.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

const isLocal = (h) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h);
if (!isLocal(process.env.FIREBASE_AUTH_EMULATOR_HOST) || !isLocal(process.env.FIRESTORE_EMULATOR_HOST)) {
  console.error('✋ seed-demo solo corre contra los emuladores locales. Abortando.');
  process.exit(1);
}

const projectId = process.env.GCLOUD_PROJECT || process.env.VITE_FIREBASE_PROJECT_ID || 'demo-cateringapp';
initializeApp({ projectId });
const auth = getAuth();
const db = getFirestore();

export const DEMO_PASSWORD = 'Demo1234!';
const ACCOUNTS = [
  { email: 'demo@cateringapp.test', name: 'Cliente Demo', role: 'user' },
  { email: 'admin.demo@cateringapp.test', name: 'Admin Demo', role: 'admin' },
];

const img = (text) => `https://placehold.co/400x300?text=${encodeURIComponent(text)}`;
const PRODUCTS = [
  { id: 'demo-desayuno-continental', name: 'Desayuno Continental', price: 8990, category: 'Breakfast', stock: 50, isVegetarian: true, isCombo: false, description: 'Café, jugo natural, croissants, frutas de estación y yogurt.' },
  { id: 'demo-almuerzo-ejecutivo', name: 'Almuerzo Ejecutivo', price: 12990, category: 'Lunch', stock: 40, isVegetarian: false, isCombo: false, description: 'Pollo al romero con arroz primavera y ensalada.' },
  { id: 'demo-lasana-verduras', name: 'Lasaña de Verduras', price: 11490, category: 'Dinner', stock: 25, isVegetarian: true, isCombo: false, description: 'Lasaña casera de zapallo italiano, espinaca y ricota.' },
  { id: 'demo-limonada-menta', name: 'Limonada Menta Jengibre', price: 2990, category: 'Beverages', stock: 100, isVegetarian: true, isCombo: false, description: 'Jarra de 1 litro, endulzada con miel.' },
  { id: 'demo-cheesecake', name: 'Cheesecake de Frambuesa', price: 4490, category: 'Desserts', stock: 0, isVegetarian: true, isCombo: false, description: 'Porción individual. (Producto demo SIN stock, para probar ese estado.)' },
  { id: 'demo-combo-cumpleanos', name: 'Combo Cumpleaños 20 personas', price: 89990, category: 'Combos', stock: 10, isVegetarian: false, isCombo: true, description: 'Selección de canapés, mini sándwiches, bebidas y torta.' },
];

async function upsertUser({ email, name, role }) {
  let user;
  try {
    user = await auth.getUserByEmail(email);
    await auth.updateUser(user.uid, { password: DEMO_PASSWORD, displayName: name });
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    user = await auth.createUser({ email, password: DEMO_PASSWORD, displayName: name, emailVerified: true });
  }
  await db.doc(`users/${user.uid}`).set(
    { email, name, role, isDemo: true, createdAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
  return user;
}

for (const account of ACCOUNTS) {
  const user = await upsertUser(account);
  console.log(`👤 ${account.role.padEnd(5)} ${account.email} / ${DEMO_PASSWORD} (uid ${user.uid})`);
}

const batch = db.batch();
for (const { id, ...product } of PRODUCTS) {
  batch.set(db.doc(`products/${id}`), { ...product, imageUrl: img(product.name), isDemo: true });
}
await batch.commit();
console.log(`🍽️  ${PRODUCTS.length} productos demo listos.`);
process.exit(0);
