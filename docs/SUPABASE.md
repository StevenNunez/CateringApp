# CateringApp con Supabase: puesta en marcha

La app usa Supabase para todo el backend:

| Pieza | En Supabase |
|---|---|
| Login y registro | **Auth** (correo y contraseña, con verificación por correo) |
| Productos, carrito y pedidos | **Postgres** con reglas de acceso por fila (RLS) |
| Crear el pedido y calcular horarios | **Funciones SQL** `place_order` y `available_times`, que corren dentro de la base |
| Imágenes de productos | **Storage**, en el bucket `product-images` |

Vercel publica el frontend. Mientras Vercel no tenga las claves, publica el **modo demostración** con su aviso; cuando las tenga, publica la app real.

> **Nunca pegues claves en el chat.** Van solo en Vercel y, si quieres probar en tu computador, en el archivo `.env.local`.

---

## Paso 1. Crear las tablas (5 minutos)

En tu proyecto de Supabase, abre **SQL Editor** y pulsa **New query**. Luego, en este orden:

1. Abre [`supabase/schema.sql`](../supabase/schema.sql) en GitHub, pulsa **Copy raw file**, pégalo en el editor y pulsa **Run**.
2. Haz lo mismo con [`supabase/storage.sql`](../supabase/storage.sql). Crea el bucket de imágenes y sus permisos.
3. Haz lo mismo con [`supabase/seed.sql`](../supabase/seed.sql). Carga los 14 productos del catálogo (sin fotos) y 5 menús de ejemplo, solo si esas tablas están vacías.

Los tres scripts **se pueden volver a correr** sin borrar datos.

> Si tu proyecto ya tenía tablas llamadas `products`, `orders`, `cart_items` o `profiles` con otras columnas, el script no las modifica y la app puede fallar. En ese caso avísale a Claude antes de seguir.

## Paso 2. Ajustar el login (2 minutos)

En **Authentication → URL Configuration**:

- **Site URL:** `https://catering-app-xi.vercel.app`
- **Redirect URLs:** agrega `https://catering-app-xi.vercel.app/**` y `http://localhost:5173/**`

Así, el enlace del correo de verificación vuelve a la app y no a una página que no existe.

**Opcional, pero recomendado:** en **Authentication → Emails → Confirm signup**, agrega al texto del correo la línea `Tu código: {{ .Token }}`. Así el cliente puede verificar su cuenta escribiendo el código, sin salir de la app. Con o sin código, el enlace del correo funciona igual.

## Paso 3. Darle las claves a Vercel (3 minutos)

1. En Supabase, abre **Project Settings → API** (o el botón **Connect** de arriba) y copia:
   - **Project URL**
   - **anon public key**. Es pública por diseño: la seguridad está en las reglas RLS del paso 1. **No uses la `service_role` key**, que es secreta y daría acceso total.
2. En Vercel, entra al proyecto `catering-app` y ve a **Settings → Environment Variables**. Agrega las dos, marcando *Production* y *Preview*:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | la Project URL |
   | `VITE_SUPABASE_ANON_KEY` | la anon public key |

3. Ve a **Deployments**, abre el último, pulsa **⋯ → Redeploy**. Al terminar, el aviso de "Versión de demostración" desaparece y la app ya usa Supabase.

## Paso 4. Cuentas demo y administrador

1. En la app publicada, **regístrate** con tu cuenta de administrador y con una cuenta demo de cliente. Las contraseñas las eliges tú.
2. Para que tu cuenta sea admin, pon tu correo en la lista de administradores. En **SQL Editor**:

   ```sql
   insert into public.app_settings (key, value) values ('admin_emails', 'tu-correo@ejemplo.com')
   on conflict (key) do update set value = excluded.value;
   ```

   Separa varios correos con comas. La cuenta pasa a admin cuando **confirma su correo**: registrarse con un correo ajeno sin confirmarlo no da permisos. Si la cuenta ya estaba confirmada, vuelve a ejecutar `schema.sql` o cambia el rol a mano con `update public.profiles set role = 'admin' where email = '...'`. Cierra sesión y vuelve a entrar: aparece el **Panel de Administración**.
3. Sube las fotos de los productos desde el panel. Las de Firebase no se pueden recuperar.

---

## Paso 5. Correos (bienvenida, pedidos y avisos)

Hay dos tipos de correo y los dos salen por el mismo servidor SMTP (por ejemplo Zoho, puerto 465):

**A. Correos de la cuenta** (confirmar el registro, recuperar la contraseña). Los envía Supabase Auth. Sin un SMTP propio, Supabase solo envía unos pocos correos por hora y solo a los miembros de tu equipo, así que configúralo:

1. **Authentication → Emails → SMTP Settings → Enable custom SMTP**:
   - Sender email: tu correo remitente. Sender name: `Catering Apps`.
   - Host `smtp.zoho.com`, Port `465`, Username: el mismo correo, Password: su contraseña.
   Si tu cuenta de Zoho tiene verificación en dos pasos, usa una **contraseña de aplicación** de Zoho.
2. En **Authentication → Emails → Templates** puedes traducir los textos. En *Confirm signup*, agrega `Tu código: {{ .Token }}` si quieres que el correo traiga además un código.

**B. Correos de la app** (bienvenida al confirmar la cuenta, confirmación del pedido al cliente, aviso de pedido nuevo a los admins y aviso al cliente cuando cambia el estado). Los envía la Edge Function `notify`:

1. Ejecuta [`supabase/notifications.sql`](../supabase/notifications.sql) en el SQL Editor.
2. Despliega la función [`supabase/functions/notify`](../supabase/functions/notify/index.ts) (`supabase functions deploy notify --no-verify-jwt`, o pídeselo a Claude).
3. Carga los ajustes del correo en el SQL Editor:

   ```sql
   insert into public.app_settings (key, value) values
     ('notify_url', 'https://<tu-proyecto>.supabase.co/functions/v1/notify'),
     ('site_url', 'https://catering-app-xi.vercel.app'),
     ('smtp_host', 'smtp.zoho.com'), ('smtp_port', '465'),
     ('smtp_user', 'tu-correo-remitente@ejemplo.com'),
     ('mail_from_name', 'Catering Apps')
   on conflict (key) do update set value = excluded.value;
   ```

   Los avisos de pedido nuevo van a los correos de `admin_emails`.
4. Guarda la contraseña del correo remitente en uno de estos dos lugares (nunca en el código):
   - **Edge Functions → Secrets → Add new secret**: nombre `SMTP_PASS`.
   - O cifrada en Supabase Vault, desde el SQL Editor: `select vault.create_secret('<contraseña>', 'smtp_pass');`. Para cambiarla, usa `vault.update_secret`.
5. Prueba: `select public.notify_event('test', now()::text);` envía un correo de prueba a los admins.

Para revisar los envíos: `select * from public.notification_log order by id desc;`. La columna `error` dice por qué falló un correo. Cada aviso se envía una sola vez: si falló y quieres reintentarlo, borra su fila.

---

## Paso 6. Pagos: Mercado Pago y transferencia bancaria

Cada pedido se paga con un abono del 50% al pedir y el saldo el día de la entrega (o todo de una vez, si el cliente quiere). El cliente paga desde **Mis pedidos**.

**Transferencia bancaria.** En la app, entra como admin → **Panel → Pagos** y completa banco, tipo y número de cuenta, titular, RUT y correo. Los clientes ven esos datos en sus pedidos y tienen un botón **Ya transferí**, que te manda un correo. Cuando veas el dinero en tu cuenta, registra el pago en **Pedidos** (abono, total o monto a mano). Los datos bancarios se guardan en la base, nunca en el código.

**Mercado Pago (Checkout Pro).** La función `payments` crea el cobro y registra sola los pagos aprobados.

1. En [mercadopago.cl/developers](https://www.mercadopago.cl/developers/panel/app), entra con tu cuenta de Mercado Pago y crea una aplicación: tipo **Pagos online**, producto **Checkout Pro**.
2. En la aplicación, abre **Credenciales de producción** y copia el **Access Token** (empieza con `APP_USR-`). Para probar primero sin cobrar de verdad, usa el Access Token de **Credenciales de prueba** (empieza con `TEST-`).
3. En Supabase, ve a **Edge Functions → Secrets → Add new secret**: nombre `MP_ACCESS_TOKEN`, valor el Access Token. No lo pegues en ningún chat ni archivo.
4. Recomendado: en la aplicación de Mercado Pago, abre **Webhooks → Configurar notificaciones**, pon la URL
   `https://<tu-proyecto>.supabase.co/functions/v1/payments?source=mp`, marca el evento **Pagos** y guarda. Copia la **clave secreta** que aparece y guárdala en Supabase como el secreto `MP_WEBHOOK_SECRET` (así la función valida la firma de cada aviso).
5. En la app, **Panel → Pagos**, activa **Aceptar pagos con Mercado Pago**.

La app nunca decide el monto ni si un pago se aprobó: la base calcula cuánto cobrar y la función consulta cada pago en Mercado Pago antes de sumarlo al pedido. Un mismo pago no se suma dos veces. Cada pago recibido le llega por correo al cliente.

Para revisar los pagos: `select * from public.payments order by created_at desc;`. Si algo falla, mira los registros de la función `payments` en **Edge Functions → payments → Logs**.

---

## Opcional: que Claude aplique los cambios de la base por ti

Si más adelante cambia el esquema, Claude puede aplicarlo desde GitHub sin que copies y pegues nada. Para eso:

1. En Supabase, abre **Connect → Connection string → URI**. Elige el modo **Session pooler** y copia la URI, reemplazando `[YOUR-PASSWORD]` por la contraseña de la base.
2. En GitHub, ve a **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `SUPABASE_DB_URL`
   - Value: esa URI

Desde ahí, **Actions → "Supabase · aplicar esquema" → Run workflow** aplica los scripts. Si escribes un correo en el campo del formulario, además deja admin a ese usuario.

## Probar sin Supabase (modo demo)

Las pruebas se hacen en el demo, no en la app real: las vistas previas de Vercel (cualquier rama que no sea `master`) se publican en modo demo, y sus pedidos y datos quedan solo en el navegador de quien prueba.


`npm run dev:mock` corre la app completa con datos en el navegador. Las cuentas son `demo@cateringapp.test` y `admin-demo@cateringapp.test`, con la contraseña `Demo1234`. El código de registro es `123456`.
