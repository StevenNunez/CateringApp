# Auditoría de CateringApp — 11-12-2026

## Resumen ejecutivo

CateringApp es una SPA en React 18 + Vite + Tailwind. Usa Firebase (Auth, Firestore, Storage) y una API en Cloud Functions (`catering-app-ls`). La UI está bien cuidada: tiene skeletons, estados vacíos, toasts y buena parte de la accesibilidad (aria-labels, roles). El flujo principal (menú → carrito modal → agendar evento → pedido → panel admin) está completo.

Los problemas más serios no se ven en la interfaz:

1. **Las fechas de los eventos se muestran un día antes.** Pasa tanto en "Mis Pedidos" como en el panel admin, y también descuadra el filtro del calendario. Es un bug real que afecta a los clientes.
2. **Al cambiar la cantidad en el carrito se envía el ID equivocado** a la API.
3. **El backend (Cloud Functions) y las reglas de Firestore no están en el repo.** No se puede verificar que el servidor recalcule los precios ni que proteja los datos, y el cliente hoy envía el `total` y los `price` que él mismo calcula.

**Veredicto:** es un MVP sólido en lo visual, pero con bugs de lógica y una capa de seguridad que no se puede auditar. No está listo para clientes reales hasta cerrar la Fase 1.

> **Límite de esta auditoría:** no se pudo ejecutar contra Firebase porque falta el `.env`, y el código de las Cloud Functions no está disponible. Todo lo de abajo se verificó leyendo el código del frontend. El bug de fechas se reprodujo con Node usando la zona `America/Santiago`.

## Puntuación por dominio

| Dominio | Nota | Comentario |
|---|---|---|
| UX/UI | 7/10 | Visualmente cuidada y con buenos estados de carga y vacío. Pierde puntos por el bug de fechas, `alert()` en algunos componentes y el modal sin Escape ni foco atrapado. |
| Arquitectura | 5/10 | La URL de la API está copiada en 7 archivos, hay mucho código duplicado (`formatPrice`, `formatDate`, `getStatus*`), componentes muertos con bugs y un componente de 873 líneas. |
| Base de datos | 4/10 | No hay `firestore.rules` versionadas, las fechas se guardan como string y los totales los calcula el cliente. |
| Seguridad | 4/10 | La lógica de precios está en el cliente y no se puede verificar. Hay 3 vulnerabilidades críticas y 13 altas en dependencias, logs con datos y el token se guarda en sessionStorage sin motivo. |
| Performance | 6/10 | Un solo bundle de 808 KB, `getIdToken(true)` fuerza un refresh en cada request y las imágenes no tienen lazy loading. |

## Fortalezas (conservar)

- La configuración de Firebase sale de variables `VITE_*` y el `.env` **no** está commiteado (verificado en el historial de git).
- `PrivateRoute` maneja bien el estado `loading` y la ruta solo para admin.
- Los estados de carga (skeletons) y los estados vacíos con CTA en Productos y Pedidos están bien hechos.
- El rol se lee desde Firestore (`users/{uid}.role`) y no viene de algo que el cliente controle en el registro.
- El checkout tiene validaciones razonables en el cliente: fecha mínima, número de personas mayor que 0 y horarios disponibles consultados al servidor.

## Hallazgos

### 🔴 Críticos

**C1. Las fechas de los eventos se muestran un día antes**
- **Evidencia:**
  - `src/pages/Orders.jsx:93-96`
  - `src/components/AdminDashboard.jsx` (`formatDate` y `normalizeDate`, ~l.300-347)
  - `CartModal.jsx:212` guarda `eventDate` como `"2026-12-20"`
- **Causa:** `new Date("2026-12-20")` se interpreta como medianoche **UTC**, y en Chile (UTC-3) eso es el 19 a las 21:00. Reproducido: `TZ=America/Santiago` → `19-12-2026`.
- **Impacto:** el cliente ve una fecha equivocada en su pedido, y el admin filtra por calendario y no encuentra el pedido en el día correcto. Puede terminar en un evento atendido el día que no era.
- **Solución:** parsear `YYYY-MM-DD` como fecha local en una utilidad compartida:
  ```js
  export const parseLocalDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  ```
  Además, `CartModal.jsx:373` (`min=`) usa la fecha UTC, así que después de las 21:00 en Chile no deja elegir el día de hoy.
- **Esfuerzo:** S

**C2. Al cambiar la cantidad en el carrito se envía el ID incorrecto**
- **Evidencia:** `src/components/CartModal.jsx:140`: `body: JSON.stringify({ productId: cartItemId, ... })`. Ahí `cartItemId` es el ID del documento del carrito, no del producto (el `productId` real está en `item.productId`, l.54).
- **Impacto:** los botones +/− fallan o crean líneas fantasma en el carrito, según cómo lo maneje el backend.
- **Solución:** pasar el ítem completo y enviar `item.productId`. Además, confirmar si el `POST /cart` **suma** o **reemplaza** la cantidad: si suma, el "+" agregaría `quantity+1` unidades extra.
- **Esfuerzo:** S

**C3. Los precios y el total los define el cliente; el backend no se puede auditar**
- **Evidencia:** `CartModal.jsx:218-226` envía `items[].price`, `total`, `userId` y `status: 'Pending'` en el body. No hay carpeta `functions/` ni `firestore.rules` en el repo, aunque `firebase.json` hace rewrite a la función `api`.
- **Impacto:** si la Cloud Function guarda el body tal como llega, cualquiera puede crear un pedido de $1 o a nombre de otro `userId` editando el request desde DevTools.
- **Solución:**
  1. Subir el código de `functions/` y `firestore.rules` al repo.
  2. En el servidor, ignorar `price`, `total`, `userId` y `status` del body y recalcularlos desde `products` y desde el token verificado.
  3. Validar con un esquema (zod).
- **Esfuerzo:** M (depende del estado del backend)

### 🟠 Altos

**A1. Hay vulnerabilidades en dependencias con fix disponible**
- **Evidencia:** `npm audit` reporta 20 vulnerabilidades: 3 críticas (protobufjs, cross-spawn, websocket-driver), 13 altas (axios, react-router, postcss directas; grpc-js y form-data transitivas).
- **Solución:** correr `npm audit fix` y luego el build y una prueba manual.
- **Esfuerzo:** S

**A2. Hay código muerto con bugs que sigue en el bundle**
- **Evidencia:**
  - `src/pages/Cart.jsx`, `src/components/CartItem.jsx` y `src/components/ProductCard.jsx` usan `user.token`, que **no existe** (siempre envían `Bearer undefined`). Además usan `alert()`.
  - `src/api/axiosInstance.js` lee `localStorage.token`, que nunca se escribe, y no se importa en ningún lado.
  - `src/hooks/useFirestoreQuery.js` usa la API v8 (`query.get()`) y no se importa.
  - `src/pages/Login.jsx`, `Register.jsx` y `Admin.jsx` no se usan en las rutas.
  - `fix-image-urls.js` es un script de migración con `require` en un proyecto `"type": "module"`, así que no corre tal como está.
- **Impacto:** confunde a quien mantiene el código, y cualquier reutilización futura arrastra los bugs.
- **Solución:** borrar todo eso y eliminar `axios` y `dotenv` de las dependencias si ya no se usan.
- **Esfuerzo:** S

**A3. La URL de la API está hardcodeada en 7 lugares**
- **Evidencia:** `firebase.js:29`, `axiosInstance.js:5`, `Navbar.jsx:14`, `Products.jsx:20`, `Orders.jsx:14`, `CartModal.jsx:20`, `AdminDashboard.jsx:37`.
- **Impacto:** no hay forma de apuntar a un entorno de pruebas o al emulador, y eso es justo lo que necesita una **cuenta/entorno demo**.
- **Solución:** usar `VITE_API_URL` en `.env` y crear un único cliente `src/api/client.js` que agregue el token y maneje los 401 en un solo lugar.
- **Esfuerzo:** M

**A4. No hay `.env.example` ni instrucciones para levantar el proyecto**
- **Evidencia:** el `README.md` es el de la plantilla de Vite.
- **Impacto:** nadie puede levantar la app (ni crear la cuenta demo) sin pedirte las variables.
- **Solución:** agregar `.env.example` con las 6 variables `VITE_FIREBASE_*` más `VITE_API_URL`, y un README con los pasos de setup, cómo crear un admin y las credenciales de la cuenta demo.
- **Esfuerzo:** S

**A5. Se fuerza un refresh del token en cada request**
- **Evidencia:** `AuthContext.jsx:67`: `getIdToken(true)`. Se llama en cada fetch: Navbar, carrito, cada +/− y la carga de horarios.
- **Impacto:** agrega un viaje de red extra a Google en cada acción, hace la app más lenta y puede chocar con los límites de cuota.
- **Solución:** usar `getIdToken()` sin `true`, porque el SDK ya lo refresca solo cuando expira.
- **Esfuerzo:** S

### 🟡 Medios

- **M1. Logs y almacenamiento innecesarios.**
  - `RegisterForm.jsx:18` hace `console.log` en cada render.
  - `Navbar.jsx:24` guarda el ID token en `sessionStorage` y nadie lo lee, lo que solo aumenta la superficie expuesta ante un XSS.
  - Solución: eliminar ambos. Esfuerzo: S.
- **M2. El nombre del usuario se pierde.** `register` guarda `name` en Firestore pero no llama a `updateProfile`, así que `user.displayName` está vacío y los pedidos quedan como "Usuario" (`CartModal.jsx:228`). Esfuerzo: S.
- **M3. Mensajes de login poco útiles.** Firebase moderno devuelve `auth/invalid-credential` y no `user-not-found` ni `wrong-password`, así que el login casi siempre muestra el mensaje genérico (`LoginForm.jsx:28-34`). Esfuerzo: S.
- **M4. Código duplicado.** `formatPrice`, `formatDate`, `getStatusText` y `getStatusColor` están copiados en 3 a 5 archivos. Conviene moverlos a `src/utils/format.js` y `src/constants/orderStatus.js`. Esfuerzo: S.
- **M5. Bundle de 808 KB en un solo archivo.** Se puede usar `React.lazy` para `AdminDashboard` (que incluye `react-calendar`) y separar Firebase en `manualChunks`. Esfuerzo: S.
- **M6. `AdminDashboard.jsx` tiene 873 líneas.** Conviene separarlo en `ProductForm`, `ProductList` y `OrdersPanel`. Esfuerzo: M.
- **M7. Hay dos `CartModal` montados a la vez.** Uno está en `Navbar` y otro en `Products.jsx:354`, y este último nunca se abre (`isCartOpen` nunca pasa a `true`). Hay que quitar el de Products. Esfuerzo: S.
- **M8. Toda la app exige login, incluso el Home y el menú** (`App.jsx:30-35`). Un visitante no puede ver el catálogo antes de registrarse, lo que hace perder conversión. Sugerencia: dejar `/` y `/products` como rutas públicas. Esfuerzo: S.
- **M9. Accesibilidad de los modales.** `CartModal` no se cierra con Escape. En `ProductDetailModal` el handler de Escape está en un div que nunca recibe el foco, y además ese modal está definido *dentro* de `Products`, así que se vuelve a montar en cada render. Esfuerzo: S.

### 🔵 Bajos

- El newsletter del Footer y los datos de contacto (`soporte@tuapp.com`, `+56 9 1234 5678`) son placeholders, y el newsletter usa `alert()`.
- El `alt` de la imagen del hero está en inglés.
- Las imágenes no tienen `loading="lazy"`.
- `package.json` tiene el nombre `proyectofinal`.
- Hay `vercel.json` y `firebase.json` a la vez: conviene elegir un solo hosting.
- `ErrorBoundary` envuelve las rutas pero no el Navbar.

## Plan de mejora

### Fase 1 — Esta semana (críticos + quick wins)

| # | Tarea | Esfuerzo |
|---|---|---|
| 1 | Arreglar las fechas (C1) con una utilidad `parseLocalDate` compartida | S |
| 2 | Arreglar el +/− del carrito (C2) | S |
| 3 | `npm audit fix`, luego build y prueba (A1) | S |
| 4 | Borrar código muerto, `axios` y `dotenv` (A2) | S |
| 5 | Usar `VITE_API_URL` y un cliente API único (A3) | M |
| 6 | Agregar `.env.example` y un README con el setup y la **cuenta demo** (A4) | S |
| 7 | Quitar `getIdToken(true)`, el `console.log` y el token en sessionStorage (A5, M1) | S |
| 8 | Guardar el `displayName` y mapear `auth/invalid-credential` (M2, M3) | S |

### Fase 2 — Este mes

- **C3:** subir `functions/` y `firestore.rules` al repo y hacer que el servidor recalcule los totales. Es lo más importante de esta fase, pero necesito ese código.
- Utilidades compartidas (M4), code-splitting (M5), dividir `AdminDashboard` (M6).
- Catálogo público (M8), modales accesibles (M9), quitar el CartModal duplicado (M7).
- **Entorno demo con Firebase Emulator Suite** (Auth, Firestore y Functions) más un script `seed` que cree la cuenta `demo@cateringapp.test` y un admin demo con productos de ejemplo. Así todas las pruebas se hacen sin tocar los datos reales.

### Fase 3 — Backlog

- Tests E2E con Playwright contra el emulador, usando la cuenta demo, para login → agregar al carrito → pedido → cambio de estado en el admin. Hacerlo cuando la Fase 2 esté cerrada.
- Pagos reales, notificaciones por email del cambio de estado, paginación de pedidos en el admin. Abordarlos cuando haya más de ~100 pedidos o clientes reales.

## Estado de la Fase 1 (actualizado 11-12-2026)

| # | Tarea | Estado |
|---|---|---|
| 1 | Fechas (C1) | ✅ `src/utils/format.js`: `parseLocalDate`, `formatDate`, `isSameDay` y `min` del input con la fecha local. Verificado en E2E con la zona `America/Santiago`. |
| 2 | Cantidad del carrito (C2) | ✅ Ahora se envía `item.productId`. ⚠️ Falta confirmar con el backend que `POST /cart` **reemplaza** la cantidad y no la suma. |
| 3 | Dependencias (A1) | 🟡 De 20 vulnerabilidades (3 críticas) se bajó a 11, con 0 críticas. `firebase` se actualizó a 12.19. Lo que queda requiere saltos de versión mayor (firebase 13, react-router 7, vite 8) y se dejó para una decisión aparte. |
| 4 | Código muerto (A2) | ✅ Se eliminaron 9 archivos y las dependencias `axios` y `dotenv`. |
| 5 | Cliente API y `VITE_API_URL` (A3) | ✅ `src/api/client.js`. Los errores 401 se detectan por status y no por texto. |
| 6 | `.env.example`, README y cuenta demo (A4) | ✅ Se agregaron `.env.example`, `.env.demo`, `scripts/seed-demo.mjs` y los scripts `emulators`, `seed:demo` y `dev:demo`. |
| 7 | Token, logs y sessionStorage (A5, M1) | ✅ |
| 8 | `displayName` y mensajes de login (M2, M3) | ✅ |

También se avanzó en puntos de la Fase 2:
- **M4:** utilidades compartidas.
- **M5:** `AdminDashboard` se carga bajo demanda, con un chunk propio de 57 KB.
- **M7:** se quitó el `CartModal` duplicado.
- **M9:** los modales se cierran con Escape y con clic afuera, y la X del carrito quedó dentro del modal.
- **Otros:** botones con estado "Añadiendo…" y "Enviando pedido…" para evitar dobles envíos, carga en paralelo de productos y pedidos en el admin, y `handleEdit` ya no se cae si un producto no tiene precio o stock.

**Prueba E2E realizada** con Playwright, emuladores de Firebase y las cuentas demo: 14 de 14 verificaciones OK. Cubrió login, error de contraseña, carrito, +/−, pedido, fecha correcta, filtro del calendario en el admin, cambio de estado y edición de producto. La API se **simuló** con un servidor de prueba local porque el código de las Cloud Functions no está en el repo, así que el comportamiento real del backend sigue sin verificarse.

## Pruebas contra Firebase real con la cuenta demo (11-12-2026)

Se creó la cuenta demo `demo@cateringapp.test` (rol `user`) en el proyecto `catering-app-ls`.

### 🔴 C4. Cualquier usuario puede hacerse admin (CONFIRMADO en producción)
- **Evidencia:** con la cuenta demo, `updateDoc(users/{uid}, { role: 'admin' })` desde el navegador fue **PERMITIDO** por las reglas de Firestore. Se revirtió de inmediato a `user` y se verificó.
- **Impacto:** cualquier persona que se registre puede entrar al panel admin. Si la API también lee `users/{uid}.role`, puede además gestionar todos los pedidos y productos.
- **Solución (lista, NO desplegada):** el nuevo `firestore.rules` bloquea cambiar el rol, deja el catálogo como lectura pública y cierra todo lo demás. Se verificó con 14 pruebas en el emulador (`npm run test:rules`). La app completa siguió funcionando con las reglas activas (E2E 14/14).
- **Acción del dueño:**
  1. Revisar en la consola de Firebase si hay usuarios con `role: "admin"` que no deberían tenerlo.
  2. Desplegar con `firebase deploy --only firestore:rules`, idealmente después de comparar con las reglas actuales en la consola.
- **Esfuerzo:** S

### 🔴 C5. La API (Cloud Functions) está caída
- **Evidencia:** todas las rutas de la API responden `503 "The service you requested is not available yet"` de forma constante, en menos de 0,5 s y durante varios minutos. La primera llamada sin token devolvió `500`.
- **Impacto:** en producción, el login y el menú funcionan, pero **no se puede agregar al carrito, hacer pedidos ni ver pedidos**, y el panel admin no carga los pedidos. Se verificó con la app real y la cuenta demo.
- **Causa probable:** la función no logra arrancar. Puede ser un runtime de Node deprecado, un error al iniciar, dependencias o facturación. Se diagnostica en Firebase Console → Functions → Logs.
- **Esfuerzo:** depende de la causa

### Actualización: API reconstruida (`functions/`)

No se encontró el código original de la API, así que se **reconstruyó** a partir del contrato que usa el frontend:
- **C3 resuelto:** el servidor arma el pedido desde el carrito guardado, con los precios actuales, y usa el usuario del token. Ignora `total`, `price`, `userId` y `status` enviados por el cliente.
- **C2 resuelto:** `POST /cart` **suma** unidades y `PUT /cart/:id` **fija** la cantidad. El frontend ya se ajustó.
- **Extras:** se descuenta el stock en una transacción, hay cupo de 2 pedidos por horario, anticipación mínima de 2 h para el mismo día, validación con zod, 401/403 correctos y subida de imágenes solo JPG/PNG/WEBP de hasta 5 MB.
- **Pruebas:** 39/39 en `npm run test:api` y 14/14 en el E2E de la app, ambos contra el emulador con las cuentas demo.
- **Pendiente:** el despliegue lo hace el dueño (`docs/DEPLOY.md`).

## Próximo paso sugerido

Arreglar **C1 (fechas) y C2 (cantidad del carrito)**: son dos bugs que hoy afectan a cualquier cliente y se corrigen en menos de una hora.

> **Nota (diciembre 2026):** el backend se migró a Supabase. Las menciones a Firebase de este informe describen el estado de la auditoría original; ver `docs/SUPABASE.md`.
