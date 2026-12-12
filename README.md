# CateringApp

App web para pedidos de catering: los clientes navegan el menú, arman su carrito, agendan el evento (fecha, hora, dirección, personas) y siguen el estado del pedido. Los administradores gestionan productos y pedidos desde un panel con calendario.

**Stack:** React 18, Vite, Tailwind, React Router y **AWS Amplify Gen 2**:

- Cognito para el login, con el grupo `admin`.
- AppSync + DynamoDB para los datos.
- Lambda para crear pedidos y calcular horarios.
- S3 para las imágenes.
- Amplify Hosting para el sitio.

La configuración paso a paso de la cuenta de AWS está en [`docs/AWS.md`](docs/AWS.md).

## Ambientes

| Ambiente | Rama | Datos |
|---|---|---|
| Desarrollo | `aws-dev` | backend propio, con cuentas demo de cliente y de admin |
| Producción | `aws-main` | backend propio, solo con la cuenta demo de cliente |

Cada push a `aws-dev` hace todo esto automáticamente (`.github/workflows/aws.yml`):

1. Corre las pruebas.
2. Espera el build de Amplify.
3. Crea las cuentas demo y migra los productos.
4. Prueba la API y la interfaz desplegadas con la cuenta demo.
5. Si todo pasa, **promueve a `aws-main`** y repite las pruebas allí.

Las cuentas demo son `demo@cateringapp.test` (cliente) y `admin-demo@cateringapp.test` (admin, solo en desarrollo). Su contraseña es el secreto de GitHub `DEMO_PASSWORD`; no está en el código.

## Desarrollo local

**Sin AWS (modo simulado):** la app completa funciona con datos de prueba guardados en el navegador.

```bash
npm install
npm run dev:mock        # http://localhost:5173
npm run test:ui:mock    # en otra terminal: recorre la app en un navegador (13 pruebas)
```

- Cuentas: `demo@cateringapp.test` (cliente) y `admin-demo@cateringapp.test` (admin), contraseña `Demo1234`. Son solo del modo simulado.
- Al registrarte, el código de verificación es `123456`.
- `window.__mockReset()` en la consola del navegador reinicia los datos.
- `?latency=0` en la URL quita la demora simulada.
- El modo simulado reemplaza `src/api/backend.js` y `src/api/auth.js` por `src/mock/`, y aplica las mismas reglas de pedidos que la Lambda.

**Con AWS:**

```bash
npm install
npm run test:unit          # lógica de pedidos contra DynamoDB Local (puerto 8000)
npm run typecheck:backend  # tipos de amplify/
```

Para que el frontend local use el backend de desarrollo, descarga sus outputs (necesitas credenciales de AWS) y arranca Vite:

```bash
npx ampx generate outputs --app-id <APP_ID> --branch aws-dev
npm run dev
```

Para solo compilar, sin backend: `cp scripts/fixtures/amplify_outputs.sample.json amplify_outputs.json && npm run build`.

## Estructura

```
amplify/
  auth/ data/ storage/   Cognito, modelo de datos con reglas de acceso, bucket S3
  functions/place-order/ crea el pedido en una transacción (precios, stock, cupo, carrito)
  functions/available-times/  horarios disponibles por fecha
  functions/shared/config.ts  horarios de entrega, cupo por horario, anticipación mínima
  seed/products.json     catálogo migrado desde Firestore
src/
  api/backend.js         ÚNICA capa de datos del frontend (la usan también las pruebas E2E)
  contexts/AuthContext.jsx  sesión, rol (grupo admin) y registro con código de verificación
  utils/format.js        formato de precios y fechas (ver nota sobre zonas horarias)
  components/ pages/     pantallas
scripts/aws/             preparación del ambiente y pruebas E2E que corren en GitHub Actions
aws/github-oidc-role.yaml  rol de AWS para GitHub Actions (OIDC, sin llaves)
docs/AUDITORIA.md        auditoría y plan de mejora
```

**Fechas:** `eventDate` se guarda como `"YYYY-MM-DD"`. Nunca uses `new Date("YYYY-MM-DD")`, porque lo interpreta en UTC y en Chile muestra el día anterior. Usa `parseLocalDate`, `formatDate` o `isSameDay` de `src/utils/format.js`.

## Crear un administrador real

En la consola de AWS:

1. Abre Cognito y entra al *User pool* del ambiente.
2. Ve a *Groups → admin → Add user to group*.
