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
3. Haz lo mismo con [`supabase/seed.sql`](../supabase/seed.sql). Carga los 14 productos del catálogo, sin fotos, y solo si la tabla está vacía.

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
2. Haz admin a tu cuenta. En **SQL Editor**:

   ```sql
   update public.profiles set role = 'admin' where email = 'tu-correo@ejemplo.com';
   ```

   Cierra sesión y vuelve a entrar: aparece el **Panel de Administración**.
3. Sube las fotos de los productos desde el panel. Las de Firebase no se pueden recuperar.

---

## Opcional: que Claude aplique los cambios de la base por ti

Si más adelante cambia el esquema, Claude puede aplicarlo desde GitHub sin que copies y pegues nada. Para eso:

1. En Supabase, abre **Connect → Connection string → URI**. Elige el modo **Session pooler** y copia la URI, reemplazando `[YOUR-PASSWORD]` por la contraseña de la base.
2. En GitHub, ve a **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `SUPABASE_DB_URL`
   - Value: esa URI

Desde ahí, **Actions → "Supabase · aplicar esquema" → Run workflow** aplica los tres scripts. Si escribes un correo en el campo del formulario, además deja admin a ese usuario.

## Probar sin Supabase

`npm run dev:mock` corre la app completa con datos en el navegador. Las cuentas son `demo@cateringapp.test` y `admin-demo@cateringapp.test`, con la contraseña `Demo1234`. El código de registro es `123456`.
