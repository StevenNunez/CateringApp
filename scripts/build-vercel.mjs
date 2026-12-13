/**
 * Build de Vercel: si el proyecto tiene las variables de Supabase, publica la
 * app real; si no, publica el modo demostración (con su aviso). Así el sitio
 * nunca queda caído por falta de configuración.
 */
import { execSync } from 'node:child_process';

const hasSupabase = Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY);
console.log(hasSupabase ? '→ Build con Supabase' : '→ Sin variables de Supabase: build en modo demostración');
execSync(hasSupabase ? 'npx vite build' : 'npx vite build --mode mock', { stdio: 'inherit' });
