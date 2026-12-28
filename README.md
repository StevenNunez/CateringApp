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
| `npm run test:unit` | Cuentas de la lista de compras y de la ganancia real (`src/shared/operations.js`). |
| `npm run test:db` | `supabase/schema.sql` en un Postgres real: reglas de acceso (RLS), pedido atómico, stock, cupos por horario y concurrencia. Necesita `DATABASE_URL`. |
| `npm run test:api` | La capa de datos de la app (`src/api/backend.js` con supabase-js) contra PostgREST, el motor de API de Supabase. Necesita `DATABASE_URL` y `POSTGREST_BIN`. |
| `npm run test:ui:mock` | La interfaz completa en un navegador, en modo simulado. |

GitHub Actions (`.github/workflows/ci.yml`) corre todas en cada push.

## Estructura

```
supabase/
  schema.sql             tablas (productos, menús, pedidos), reglas RLS, place_menu_order y available_times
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
2. En su pedido indica las **personas** (con el mínimo del menú), la fecha, la hora y la dirección, y puede sumar **extras** (bebidas, jugos, agua o cualquier producto que el menú no trae).
3. **Pago:** abono del 50% al reservar y el saldo el día de la entrega, o el total por adelantado. Por ahora el admin registra los pagos en el panel.
4. El total lo recalcula la base (`place_menu_order`). El stock se descuenta solo de los extras: los platos del menú se cocinan por pedido.

**Reglas del negocio:**
- Horarios de entrega de 10:00 a 20:00, cada 2 horas.
- Máximo 2 pedidos por horario y, si se fija, un máximo de personas por horario: un horario donde el pedido no cabe no se ofrece.
- Cancelar un pedido libera su horario y devuelve el stock de sus extras. Un pedido cancelado no se puede reabrir (el cliente hace uno nuevo).
- Para el mismo día, 2 horas de anticipación.

Se cambian en `supabase/schema.sql` (`delivery_slots`, `available_times`) y en `src/shared/rules.js`.

**Fechas:** `eventDate` es `"YYYY-MM-DD"`. Nunca uses `new Date("YYYY-MM-DD")`, porque lo interpreta en UTC y en Chile muestra el día anterior. Usa `parseLocalDate`, `formatDate` o `isSameDay` de `src/utils/format.js`.

## Diseño

Colores, tipografía y componentes (`.btn-primary`, `.card`, `.input`, `.price`…) están en
`tailwind.config.js` y `src/index.css`. Las reglas de uso están en [docs/DESIGN.md](docs/DESIGN.md).
Los datos de contacto y las redes sociales se cambian en `src/constants/contact.js`.

## Crear un administrador

Agrega el correo a la lista `admin_emails` en `public.app_settings` (ver `docs/SUPABASE.md`, paso 4). La cuenta pasa a admin cuando confirma su correo.

## Correos

Los correos de la cuenta los envía Supabase Auth con el SMTP configurado en el panel. Los de la app (bienvenida, pedido recibido, aviso al admin y cambios de estado) los envía la Edge Function `notify`. La configuración está en `docs/SUPABASE.md`, paso 5.

## Avisos al cliente (WhatsApp, app y correo)

- **WhatsApp de un toque:** en *Panel → Pedidos* cada pedido tiene "Avisar por WhatsApp", con el mensaje del estado actual ya escrito. También hay "Enviar comprobante por WhatsApp" en los pagos y "Enviar recordatorio por WhatsApp" en la Agenda para los servicios de mañana. Los textos están en `src/shared/whatsapp.js`; el número del negocio es `BUSINESS_WHATSAPP` en el mismo archivo.
- **App:** *Mis pedidos* se actualiza sola cada 30 segundos y al volver a la pestaña, y avisa si cambió el estado o se registró un pago. Hay un botón flotante para que el cliente escriba por WhatsApp.
- **Correo:** además de los avisos de arriba, todos los días a las 10:00 de Chile (`pg_cron`) sale el recordatorio "Mañana llega tu pedido" a cada cliente, y al admin un resumen de los servicios de mañana con los enlaces de WhatsApp listos.

## Política de cancelación

El admin la define en Panel → Pagos: con cuántos días de anticipación se devuelve todo, desde cuántos días una parte y qué porcentaje (parte en 7 días / 3 días / 50%). Si cancela el negocio, siempre se devuelve todo. El cliente la ve antes de confirmar, en Contacto y en Mis pedidos, donde también ve cuánto le devolverían si cancela hoy y puede pedir la cancelación por WhatsApp. Al cancelar, el admin indica quién cancela y el panel propone la devolución; después marca "devolución hecha". Finanzas suma lo retenido de los cancelados y avisa las devoluciones pendientes. Reglas en `src/shared/cancellation.js`; columnas `cancel_*` de `payment_settings` y `cancelled_at`, `cancelled_by`, `refund_amount`, `refunded_at` de `orders`.

## Pagos

Mercado Pago (Checkout Pro, Edge Function `payments`) y transferencia bancaria con los datos que el admin carga en **Panel → Pagos**. La configuración está en `docs/SUPABASE.md`, paso 6.

## Agenda y personal (admin)

- **Agenda** (pestaña inicial del panel): los servicios por día con avisos (sin abono, sin confirmar, sin teléfono, garzones sin asignar), el saldo a cobrar en la entrega, llamar/WhatsApp/cómo llegar, las indicaciones del cliente y listas para cargar (comida y qué llevar). Con los **minutos de viaje** de cada servicio calcula **a qué hora salir** (entrega − viaje − minutos para montar). Avisa si en un día no alcanzan la vajilla, los manteles o los garzones que tienes (su *Stock*), si se pasa del **máximo de personas por día** o si una persona está en dos servicios. Se imprime una hoja por servicio o por día.
- **Ajustes del servicio** (en la Agenda): minutos para montar y máximo de personas por día y por horario (0 = sin límite). Un día o un horario lleno ya no se ofrece y un pedido que lo pase se rechaza (`day_people_left` y `slot_people_left` en `create_order_internal`; `available_times` recibe las personas del pedido).
- **Retiros pendientes**: la vajilla y los manteles marcados *“Se retira después del evento”* (Panel → Productos) de eventos ya hechos, hasta marcarlos como retirados o registrar lo que faltó y cuánto cobrar (suma en Finanzas).
- **Personal**: tu equipo (garzones, choferes, cocina…) con su teléfono; se asigna a cada servicio desde la Agenda y cada persona tiene su hoja con sus servicios y horas de salida. Tablas `staff` y `order_staff`, solo para el admin.

## Compras y finanzas (admin)

- **Recetas y costos**: ingredientes con su precio (por kilo, litro o unidad), la receta de cada plato (cuánto lleva una porción, en g, ml o unidades) y cuánto se le paga a cada garzón. Muestra el costo y lo que queda de cada plato.
- **Compras**: para los pedidos de unas fechas (sin cancelados), qué comprar (kilos de carne, papas, aceite, arroz…) con costo aproximado, qué preparar (porciones por plato) y qué pedidos entran. Se puede copiar (para WhatsApp) o imprimir.
- **Finanzas**: vendido, cobrado, ingredientes, garzones, otros gastos (gas, transporte…) y lo que **queda realmente**, en total y por pedido.

Las cuentas están en `src/shared/operations.js` (mismas en la app real y en el demo; pruebas: `npm run test:unit`). Los costos usan los precios actuales de los ingredientes. Las tablas (`ingredients`, `recipe_items`, `cost_settings`, `expenses`) solo las ve el admin.

## Pedidos

**Cómo se sirve.** Al pedir, el cliente elige si es *solo la comida* o una vajilla por persona (categoría “Vajilla (por persona)”, p. ej. desechables o vajilla completa; una por pedido y se cobra por cada persona). Puede sumar montaje por unidad (categoría “Montaje”, p. ej. manteles: se sugiere uno por mesa de 8), bebidas (se avisa si el menú ya trae) y garzones, y ve una lista de **qué incluye su pedido**. Vajilla, montaje y garzones no usan stock. En el panel, **Compras** muestra además *qué llevar al servicio*. Los productos de ejemplo (Desechables, Vajilla completa, Mantel) se editan en Panel → Productos.

El cliente elige un menú de la casa o **arma su propio menú** (`/arma-tu-menu`: platos y porciones por persona, desde 10 personas). En el pedido indica personas, fecha, hora y dirección, y puede sumar extras (bebidas, jugos, agua) y **garzones** (productos de la categoría “Servicios”, sin stock; se sugiere 1 cada 15 personas). Los administradores no hacen pedidos. Sin foto, menús y productos muestran una ilustración de su servicio o categoría (`public/img/ilustraciones`).
