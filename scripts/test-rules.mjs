/**
 * Prueba las reglas de Firestore contra el emulador.
 *   npm run emulators   (terminal 1)
 *   npm run seed:demo && npm run test:rules   (terminal 2)
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { initializeApp } = require('firebase/app');
const { getAuth, connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } = require('firebase/auth');
const { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, updateDoc, addDoc, deleteDoc, collection } = require('firebase/firestore');
const app = initializeApp({ apiKey: 'demo', projectId: 'demo-cateringapp' });
const auth = getAuth(app); connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app); connectFirestoreEmulator(db, '127.0.0.1', 8080);
let fails = 0;
const expect = async (name, shouldAllow, fn) => {
  let ok; try { await fn(); ok = true; } catch (e) { ok = false; }
  const pass = ok === shouldAllow; if (!pass) fails++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${shouldAllow ? 'permite' : 'bloquea'}: ${name}`);
};
await expect('anónimo lee products', true, () => getDocs(collection(db, 'products')));
await expect('anónimo lee users', false, () => getDocs(collection(db, 'users')));
// registro nuevo
const email = `nuevo${Date.now()}@cateringapp.test`;
const { user: nu } = await createUserWithEmailAndPassword(auth, email, 'Demo1234!');
await expect('registro con role "admin"', false, () => setDoc(doc(db, 'users', nu.uid), { email, role: 'admin' }));
await expect('registro con role "user" (flujo de la app)', true, () => setDoc(doc(db, 'users', nu.uid), { email, name: 'N', role: 'user' }));
await expect('crear users/{otro uid}', false, () => setDoc(doc(db, 'users', 'otro-uid'), { role: 'user' }));
await signOut(auth);
const { user } = await signInWithEmailAndPassword(auth, 'demo@cateringapp.test', 'Demo1234!');
await expect('user lee su perfil', true, () => getDoc(doc(db, 'users', user.uid)));
await expect('user edita su nombre', true, () => updateDoc(doc(db, 'users', user.uid), { name: 'Cliente Demo' }));
await expect('user se auto-asciende a admin', false, () => updateDoc(doc(db, 'users', user.uid), { role: 'admin' }));
await expect('user borra campo role', false, async () => { const s = (await getDoc(doc(db, 'users', user.uid))).data(); delete s.role; await setDoc(doc(db, 'users', user.uid), s); });
await expect('user lista todos los users', false, () => getDocs(collection(db, 'users')));
await expect('user crea producto', false, () => addDoc(collection(db, 'products'), { name: 'x', price: 1 }));
await expect('user lee orders', false, () => getDocs(collection(db, 'orders')));
await signOut(auth);
await signInWithEmailAndPassword(auth, 'admin.demo@cateringapp.test', 'Demo1234!');
await expect('admin lista users', true, () => getDocs(collection(db, 'users')));
await expect('admin crea y borra producto', true, async () => { const r = await addDoc(collection(db, 'products'), { name: 'x', price: 1 }); await deleteDoc(r); });
console.log(fails ? `\n${fails} FALLAS` : '\nTodas las reglas OK');
process.exit(fails ? 1 : 0);
