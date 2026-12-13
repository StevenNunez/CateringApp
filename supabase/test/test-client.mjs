/**
 * Reemplazo de src/api/supabaseClient.js para las pruebas de la API: apunta a
 * un PostgREST local y firma tokens de usuario como lo hace Supabase Auth.
 */
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.POSTGREST_URL; // p. ej. http://localhost:3001
const SECRET = process.env.JWT_SECRET;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function signJwt(payload) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, ...payload })}`;
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}

let token = signJwt({ role: 'anon' });
/** Cambia el usuario con el que habla la app (null = visitante). */
export function actAs(uid) {
  token = uid ? signJwt({ role: 'authenticated', sub: uid }) : signJwt({ role: 'anon' });
}

// supabase-js le agrega /rest/v1 a la URL: el fetch lo quita para hablar con PostgREST directo.
async function testFetch(input, init = {}) {
  const url = String(input).replace('/rest/v1', '');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}

export const supabase = createClient(URL_, 'anon-key-de-prueba', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: testFetch },
});
