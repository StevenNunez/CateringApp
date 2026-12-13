# CateringApp

App web para pedidos de catering. Los clientes eligen un menú por servicio (desayuno, almuerzo, cena…), indican personas, extras, fecha, hora y dirección, pagan el abono del 50% (o el total) con Mercado Pago o transferencia, y siguen el estado del pedido. Los administradores gestionan productos, menús, pagos y pedidos desde un panel con calendario.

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

**Vercel:** `npm run build:vercel` compila la app real en producción (rama `master`) si existen las variables de Supabase. Las vistas previas de las demás ramas, o un proyecto sin variables, se compilan en modo demo, con un aviso visible en todas las páginas. **Las pruebas se hacen en el demo**: sus pedidos quedan solo en el navegador y nunca tocan los datos reales.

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
  schema.sql             tablas (productos, menús, pedidos), reglas RLS, place_menu_order, available_times, day_sheet y cupos
  storage.sql            bucket de imágenes y sus permisos
  seed.sql               catálogo inicial (14 productos)
  notifications.sql      avisos por correo (bienvenida, pedidos, cambios de estado)
  functions/notify/      Edge Function que envía esos correos por SMTP
  test/                  pruebas de la base y de la API
src/
  api/backend.js         ÚNICA capa de datos del frontend
  api/auth.js            login, registro con verificación, sesión y rol
  mock/                  versiones simuladas de las dos anteriores (npm run dev:mock)
  shared/rules.js        horarios, cupos y anticipación (iguales a schema.sql)
  shared/pricing.js      precio por persona, abono del 50% y estado de pago
  utils/cart.js          pedido en armado (menú, personas y extras), guardado en el navegador
  components/ pages/     pantallas
docs/SUPABASE.md         guía de puesta en marcha
```

**Cómo se pide:**
1. El cliente elige un **menú** (desayuno, almuerzo, cena, coffee break o cóctel). Cada menú trae productos con sus porciones por persona, y el precio por persona es la suma de precio × porciones.
2. En su pedido indica las **personas** (con el mínimo del menú), la fecha, la hora y la dirección, y puede sumar **extras** (bebidas, jugos, agua o cualquier producto que el menú no trae) y **garzones** (se sugiere 1 cada 20 personas, con precio por garzón por evento).
3. **Pago:** abono del 50% al reservar y el saldo el día de la entrega, o el total por adelantado. Por ahora el admin registra los pagos en el panel.
4. El total lo recalcula la base (`place_menu_order`). El stock se descuenta solo de los extras: los platos del menú se cocinan por pedido.

**Reglas del negocio:**
- Horarios de entrega de 10:00 a 20:00, cada 2 horas.
- Cupos por **personas**: 120 por horario y 300 por día, además de un máximo de 2 pedidos por horario. Un horario solo se ofrece si el pedido completo cabe.
- Garzones: 4 disponibles por día, a $40.000 cada uno por evento.
- Cancelar un pedido libera su cupo, sus garzones y el stock de sus extras. Un pedido cancelado no se reabre: el cliente hace uno nuevo.
- Para el mismo día, 2 horas de anticipación.

Los cupos y los garzones se cambian en el panel → **Operación** (tabla `ops_settings`). Los horarios, en `supabase/schema.sql` (`delivery_slots`) y en `src/shared/rules.js`.

**Hoja del día (panel → Hoja del día):** para una fecha muestra los pedidos por horario, las personas y garzones contra el cupo, los platos a preparar con el stock de hoy y lo que falta, y la lista de compras. La lista de compras sale de las **recetas**: en Productos → Editar se anotan los ingredientes de una porción (g, kg, ml, l o unidades).

**Fechas:** `eventDate` es `"YYYY-MM-DD"`. Nunca uses `new Date("YYYY-MM-DD")`, porque lo interpreta en UTC y en Chile muestra el día anterior. Usa `parseLocalDate`, `formatDate` o `isSameDay` de `src/utils/format.js`.

## Crear un administrador

Agrega el correo a la lista `admin_emails` en `public.app_settings` (ver `docs/SUPABASE.md`, paso 4). La cuenta pasa a admin cuando confirma su correo.

## Correos

Los correos de la cuenta los envía Supabase Auth con el SMTP configurado en el panel. Los de la app (bienvenida, pedido recibido, aviso al admin y cambios de estado) los envía la Edge Function `notify`. La configuración está en `docs/SUPABASE.md`, paso 5.

## Pagos

Mercado Pago (Checkout Pro, Edge Function `payments`) y transferencia bancaria con los datos que el admin carga en **Panel → Pagos**. La configuración está en `docs/SUPABASE.md`, paso 6.
