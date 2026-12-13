// node --import ./supabase/test/use-test-client.mjs …  → la app usa test-client.mjs
import { register } from 'node:module';
register(
  'data:text/javascript,' +
    encodeURIComponent(`
      export async function resolve(spec, ctx, next) {
        const r = await next(spec, ctx);
        if (r.url.endsWith('/src/api/supabaseClient.js')) {
          return { ...r, url: new URL('./test-client.mjs', ${JSON.stringify(import.meta.url)}).href };
        }
        return r;
      }`)
);
