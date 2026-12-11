# CateringApp

App web para pedidos de catering: los clientes navegan el menú, arman su carrito, agendan el evento (fecha, hora, dirección, personas) y siguen el estado del pedido. Los administradores gestionan productos y pedidos desde un panel con calendario.

**Stack:** React 18, Vite, Tailwind, React Router, Firebase (Auth, Firestore, Storage) y una API en Cloud Functions (`functions/`, Node 22 + Express).

## Requisitos

- Node 20 o superior
- Java 11 o superior (solo para los emuladores de Firebase del entorno demo)

## Correr contra el proyecto real

```bash
npm install
cp .env.example .env.local   # completa las variables VITE_FIREBASE_* y VITE_API_URL
npm run dev
```

## Entorno demo (recomendado para probar)

Todas las pruebas se hacen con **cuentas demo** en los **emuladores locales de Firebase**, así nunca se tocan los datos reales.

```bash
npm install
npm run emulators    # terminal 1: Auth + Firestore emulados (UI en http://127.0.0.1:4000)
npm run seed:demo    # terminal 2: crea las cuentas demo y los productos de ejemplo
npm run test:rules   # (opcional) verifica las reglas de Firestore
npm run dev:demo     # terminal 3: la app en modo demo (lee .env.demo)
```

| Rol | Correo | Contraseña |
|---|---|---|
| Cliente | `demo@cateringapp.test` | `Demo1234!` |
| Admin | `admin.demo@cateringapp.test` | `Demo1234!` |

El script `seed:demo` se niega a correr si no apunta a los emuladores locales, y puede ejecutarse varias veces sin duplicar nada. Los productos demo incluyen uno **sin stock** para probar ese estado.

`npm run emulators` levanta también la API (`functions/`) y Storage. Para probar la API completa (seguridad, precios, stock, cupos): `npm run test:api`.

**Despliegue a producción:** ver [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Estructura

```
src/
  api/client.js          cliente único de la API (token, errores, VITE_API_URL)
  utils/format.js        formato de precios y fechas (ver nota sobre zonas horarias)
  constants/orderStatus.js  estados de pedido (texto y color)
  contexts/AuthContext.jsx  sesión y rol del usuario (users/{uid}.role)
  components/            Navbar, CartModal, AdminDashboard, formularios…
  pages/                 Home, Products, Orders, Contact
functions/               API (Cloud Functions + Express): carrito, pedidos, productos, imágenes
  src/config.js          horarios de entrega, cupo por horario, anticipación mínima
scripts/seed-demo.mjs    cuentas y datos demo para los emuladores
scripts/test-api.mjs     39 pruebas de la API contra el emulador
scripts/test-rules.mjs   pruebas de las reglas de Firestore
docs/AUDITORIA.md        auditoría y plan de mejora
```

**Fechas:** `eventDate` se guarda como `"YYYY-MM-DD"`. Nunca uses `new Date("YYYY-MM-DD")`, porque lo interpreta en UTC y en Chile muestra el día anterior. Usa `parseLocalDate`, `formatDate` o `isSameDay` de `src/utils/format.js`.

## Reglas de Firestore

`firestore.rules` está versionado en el repo. Para probarlo en el emulador:

```bash
npm run emulators                       # terminal 1
npm run seed:demo && npm run test:rules # terminal 2
```

Para desplegarlo a producción: `npx firebase deploy --only firestore:rules --project catering-app-ls`.

## Crear un administrador real

En Firestore, edita el documento `users/{uid}` del usuario y cambia `role` a `"admin"`.
