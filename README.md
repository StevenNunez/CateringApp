# CateringApp

App web para pedidos de catering. Los clientes navegan el menú, arman su carrito, agendan el evento (fecha, hora, dirección y personas) y siguen el estado del pedido. Los administradores gestionan productos y pedidos desde un panel con calendario.

**Stack:** React 18, Vite, Tailwind y React Router, con **Supabase** (Auth, Postgres con RLS, funciones SQL y Storage). Se publica en **Vercel**.

La puesta en marcha de Supabase está en [`docs/SUPABASE.md`](docs/SUPABASE.md).

## Desarrollo local

```bash
npm install
cp .env.example .env.local   # completa VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev
```

**Sin Supabase (modo simulado):** la app completa funciona con datos de prueba guardados en el navegador.

```bash
npm run dev:mock        # http://localhost:5173
npm run test:ui:mock    # en otra terminal: recorre la app en un navegador (13 pruebas)
```

- Cuentas: `demo@cateringapp.test` (cliente) y `admin-demo@cateringapp.test` (admin), contraseña `Demo1234`. Solo existen en el modo simulado.
- El código de registro es `123456`.
- `window.__mockReset()` en la consola reinicia los datos.
- `?latency=0` en la URL quita la demora simulada.

**Vercel:** `npm run build:vercel` compila la app real si existen las variables de Supabase; si no, compila el modo demostración, con un aviso visible en todas las páginas.

## Pruebas

| Comando | Qué prueba |
|---|---|
| `npm run test:db` | `supabase/schema.sql` en un Postgres real: reglas de acceso (RLS), pedido atómico, stock, cupos por horario y concurrencia. Necesita `DATABASE_URL`. |
| `npm run test:api` | La capa de datos de la app (`src/api/backend.js` con supabase-js) contra PostgREST, el motor de API de Supabase. Necesita `DATABASE_URL` y `POSTGREST_BIN`. |
| `npm run test:ui:mock` | La interfaz completa en un navegador, en modo simulado. |

GitHub Actions (`.github/workflows/ci.yml`) corre las tres en cada push.

## Estructura

```
supabase/
  schema.sql             tablas, reglas RLS, place_order y available_times
  storage.sql            bucket de imágenes y sus permisos
  seed.sql               catálogo inicial (14 productos)
  test/                  pruebas de la base y de la API
src/
  api/backend.js         ÚNICA capa de datos del frontend
  api/auth.js            login, registro con verificación, sesión y rol
  mock/                  versiones simuladas de las dos anteriores (npm run dev:mock)
  shared/rules.js        horarios, cupos y anticipación (iguales a schema.sql)
  components/ pages/     pantallas
docs/SUPABASE.md         guía de puesta en marcha
```

**Reglas del negocio:**
- Horarios de entrega de 10:00 a 20:00, cada 2 horas.
- Máximo 2 pedidos por horario.
- Para el mismo día, 2 horas de anticipación.

Se cambian en `supabase/schema.sql` (`delivery_slots`, `available_times`) y en `src/shared/rules.js`.

**Fechas:** `eventDate` es `"YYYY-MM-DD"`. Nunca uses `new Date("YYYY-MM-DD")`, porque lo interpreta en UTC y en Chile muestra el día anterior. Usa `parseLocalDate`, `formatDate` o `isSameDay` de `src/utils/format.js`.

## Crear un administrador

Regístrate en la app y luego, en Supabase → SQL Editor:

```sql
update public.profiles set role = 'admin' where email = 'tu-correo@ejemplo.com';
```
