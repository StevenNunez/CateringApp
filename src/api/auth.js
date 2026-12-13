/**
 * Autenticación con Supabase Auth. El AuthContext usa SOLO estas funciones
 * (en `npm run dev:mock` se cambian por src/mock/auth.js).
 * Los errores se lanzan con `name` = código de Supabase (ver utils/authErrors.js).
 */
import { supabase } from './supabaseClient.js';

function fail(error) {
  const e = new Error(error.message);
  e.name = error.code || error.name || 'AuthError';
  throw e;
}

/** Usuario de la app ({ uid, email, displayName, role }) o null si no hay sesión. */
export async function loadUser() {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const { data: profile } = await supabase.from('profiles').select('name, role').eq('id', user.id).maybeSingle();
  return {
    uid: user.id,
    email: user.email,
    displayName: profile?.name || user.user_metadata?.name || '',
    role: profile?.role === 'admin' ? 'admin' : 'user',
  };
}

/** Avisa cuando la sesión cambia. Devuelve la función para dejar de escuchar. */
export function onAuthChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    // Se difiere: llamar a Supabase dentro del callback puede bloquear el cliente.
    if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) setTimeout(callback, 0);
  });
  return () => data.subscription.unsubscribe();
}

export async function login(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) fail(error);
}

/** Paso 1: crea la cuenta; Supabase manda un correo con enlace (y código, si la plantilla lo incluye). */
export async function register(email, password, name) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { name: (name || '').trim() }, emailRedirectTo: `${window.location.origin}/` },
  });
  if (error) fail(error);
  // Con confirmación activada, un correo ya registrado "funciona" pero sin identidades.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    fail({ code: 'user_already_exists', message: 'User already registered' });
  }
  return { needsCode: !data.session };
}

/** Paso 2: valida el código del correo y deja la sesión iniciada. */
export async function confirmRegistration(email, code) {
  const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
  if (error) fail(error);
}

export async function resendCode(email) {
  const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
  if (error) fail(error);
}

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) fail(error);
}
