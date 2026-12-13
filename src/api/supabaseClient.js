import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    'Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY. En local van en .env.local; en Vercel, en Settings → Environment Variables. Para probar sin Supabase: npm run dev:mock'
  );
}

/** Cliente único de Supabase (la anon key es pública: la seguridad está en las reglas RLS). */
export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
