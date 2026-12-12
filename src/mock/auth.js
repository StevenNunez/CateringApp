/** Versión simulada de src/api/auth.js (mismas funciones). */
import { db, save, delay, currentUser, mockError } from './store';

const listeners = new Set();
const notify = () => listeners.forEach((cb) => cb());
const toAppUser = (u) => (u ? { uid: u.uid, email: u.email, displayName: u.name, role: u.role } : null);
const find = (email) => db().users.find((u) => u.email === email.trim().toLowerCase());
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export async function loadUser() {
  await delay(150);
  return toAppUser(currentUser());
}

export function onAuthChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export async function login(email, password) {
  await delay();
  if (!email) throw mockError('EmptySignInUsername');
  const u = find(email);
  if (!u || u.password !== password) throw mockError('NotAuthorizedException', 'Incorrect username or password.');
  if (!u.confirmed) throw mockError('UserNotConfirmedException');
  db().session = u.uid;
  save();
  notify();
}

export async function register(email, password, name) {
  await delay();
  if (find(email)) throw mockError('UsernameExistsException');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) throw mockError('InvalidParameterException', 'Invalid email address format.');
  if (!PASSWORD_RE.test(password)) throw mockError('InvalidPasswordException');
  db().users.push({
    uid: `u-${crypto.randomUUID().slice(0, 8)}`,
    email: email.trim().toLowerCase(),
    name: (name || '').trim(),
    role: 'user',
    password,
    confirmed: false,
  });
  save();
  console.info('[mock] Código de verificación: 123456');
  return { needsCode: true };
}

export async function confirmRegistration(email, code, password) {
  await delay();
  const u = find(email);
  if (!u) throw mockError('UserNotFoundException');
  if (code.trim() !== '123456') throw mockError('CodeMismatchException');
  u.confirmed = true;
  if (!password || password === u.password) db().session = u.uid;
  save();
  notify();
}

export async function resendCode() {
  await delay();
  console.info('[mock] Código de verificación: 123456');
}

export async function logout() {
  await delay(100);
  db().session = null;
  save();
  notify();
}
