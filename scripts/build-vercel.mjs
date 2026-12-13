/**
 * Build de Vercel:
 *  - Producción (master) con las variables de Supabase → la app real.
 *  - Vistas previas (cualquier otra rama) o sin variables → el modo demo, con
 *    datos de prueba guardados en el navegador. Así las pruebas nunca tocan los
 *    datos reales y el sitio nunca queda caído por falta de configuración.
 */
import { execSync } from 'node:child_process';

const hasSupabase = Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY);
const isPreview = process.env.VERCEL_ENV === 'preview';
const real = hasSupabase && !isPreview;
console.log(
  real ? '→ Build con Supabase' : isPreview ? '→ Vista previa: build en modo demo' : '→ Sin variables de Supabase: build en modo demo'
);
execSync(real ? 'npx vite build' : 'npx vite build --mode mock', { stdio: 'inherit' });
