# CateringApp en AWS Amplify: guía paso a paso

Migración de prueba (y para aprender) desde Firebase a **AWS Amplify Gen 2**.

## Cómo queda armado

| Pieza | En Firebase | En AWS |
|---|---|---|
| Login | Firebase Auth | **Amazon Cognito**, con el grupo `admin` |
| Base de datos | Firestore | **DynamoDB**, a través de **AppSync** (GraphQL) |
| Lógica del servidor (pedido, horarios) | Cloud Functions | **AWS Lambda** |
| Imágenes | Cloud Storage | **Amazon S3** |
| Hosting del frontend | Vercel | **Amplify Hosting** |
| Despliegue | GitHub Actions | Amplify Hosting conectado a GitHub, más GitHub Actions para las pruebas |

Todo el backend se define **como código**, en la carpeta `amplify/` del repo. Amplify crea los recursos solo.

### Ambientes

| Ambiente | Rama de Git | Para qué |
|---|---|---|
| **Desarrollo** | `aws-dev` | Cada cambio se prueba aquí primero, con las cuentas demo |
| **Producción** | `aws-main` | Se actualiza solo cuando desarrollo pasa todas las pruebas |

Cada rama tiene **su propio backend separado**: su propia base de datos, sus usuarios y su API. Una prueba en desarrollo nunca toca producción.

---

## Tus pasos (una sola vez, desde el navegador)

### Paso 1. Crear la cuenta de AWS (unos 15 minutos)

1. Entra a <https://signup.aws.amazon.com>.
2. Correo, nombre de cuenta `cateringapp` y contraseña.
3. **Elige el plan "Free" (gratuito), no "Paid".** Con el plan Free, AWS **no puede cobrarte nada**: si se acaban los créditos o pasan 6 meses, la cuenta se pausa en vez de cobrar.
4. AWS pide una tarjeta solo para verificar tu identidad. Puede hacer una retención temporal de US$1.
5. Al entrar a la consola, **arriba a la derecha elige la región `US East (N. Virginia) us-east-1`**. Usa siempre esa.
6. **Activa MFA (doble factor) en la cuenta raíz**, en <https://console.aws.amazon.com/iam/home#/security_credentials>. Es lo más importante para la seguridad de la cuenta.

### Paso 2. Darle permiso a GitHub (unos 5 minutos)

Así GitHub Actions puede desplegar y probar **sin guardar ninguna llave**. AWS confía en GitHub solo para este repositorio. Esto se llama OIDC.

1. Descarga la plantilla: abre <https://github.com/StevenNunez/CateringApp/blob/aws-dev/aws/github-oidc-role.yaml> y pulsa el botón **Download raw file** (ícono ⤓).
2. Abre CloudFormation: <https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create>.
3. Elige **Choose an existing template → Upload a template file**, sube el archivo y pulsa **Next**.
4. En *Stack name* escribe `cateringapp-github`. Pulsa **Next** y otra vez **Next**.
5. Marca la casilla **"I acknowledge that AWS CloudFormation might create IAM resources with custom names"** y pulsa **Submit**.
6. Espera a que el estado diga **CREATE_COMPLETE** (alrededor de 1 minuto). Abre la pestaña **Outputs** y copia el valor de **RoleArn**. Se ve como `arn:aws:iam::123456789012:role/CateringAppGitHubActions`.
7. En GitHub: <https://github.com/StevenNunez/CateringApp/settings/variables/actions/new>.
   - Name: `AWS_ROLE_ARN`
   - Value: el RoleArn que copiaste
   - Esto va como **variable**, no como secreto, porque no es una contraseña.

### Paso 3. Conectar GitHub con AWS Amplify (unos 5 minutos)

1. Abre <https://us-east-1.console.aws.amazon.com/amplify/create>.
2. Elige **GitHub** y pulsa **Next**. Autoriza a AWS Amplify en GitHub; si pregunta qué repositorios, elige `CateringApp`.
3. Repositorio: `StevenNunez/CateringApp`. Rama: **`aws-dev`**. Pulsa **Next**.
4. App name: `cateringapp`. Amplify detecta solo el archivo `amplify.yml` del repo.
5. En *Service role* elige **Create and use a new service role**. Pulsa **Next** y luego **Save and deploy**.
6. Copia el **App ID**. Aparece en *App settings → General*, con forma `d1a2b3c4d5e6f7`.
7. En GitHub: <https://github.com/StevenNunez/CateringApp/settings/variables/actions/new>.
   - Name: `AMPLIFY_APP_ID`
   - Value: el App ID

### Paso 4. Contraseña de las cuentas demo (1 minuto)

El repositorio es público, así que la contraseña de las cuentas demo **no puede estar en el código**: va como secreto de GitHub.

1. Abre <https://github.com/StevenNunez/CateringApp/settings/secrets/actions/new>.
2. Name: `DEMO_PASSWORD`.
3. Value: una contraseña inventada **solo para esto** (no la reutilices en otro lado). Debe tener mínimo 8 caracteres, con mayúscula, minúscula y número, por ejemplo con el formato `Demo` + 6 números + una letra.
4. Guárdala también en tu gestor de contraseñas: es la que usarás para entrar a la app con las cuentas demo.

Cuando termines, avísale a Claude. Desde ahí él se encarga de lo demás.

> **¿Ya habías creado el stack `cateringapp-github` con una versión anterior de la plantilla?** Actualízalo: CloudFormation → stack `cateringapp-github` → **Update** → *Replace existing template* → sube la plantilla nueva → Next, Next, marca la casilla de IAM → **Submit**. La versión nueva agrega permisos para fijar las rutas de la app, copiar las imágenes a S3 y limpiar los datos que dejan las pruebas.

---

## Qué pasa después, automáticamente (pasos 4 a 6 de tu plan)

Cada vez que se sube código a `aws-dev`, GitHub Actions (archivo `.github/workflows/aws.yml`) hace esto:

1. **Prueba el código:** tipos del backend, pruebas de la lógica de pedidos (stock, cupos por horario, concurrencia) y build del frontend.
2. **Espera el build de Amplify** de ese mismo commit. Si falla, muestra el log del build en GitHub.
3. **Prepara el ambiente** (`scripts/aws/seed.mjs`):
   - Cuentas demo: `demo@cateringapp.test` (cliente) en ambos ambientes y `admin-demo@cateringapp.test` (admin) **solo en desarrollo**. Ambas usan la contraseña `DEMO_PASSWORD`.
   - **Migra los productos**: si la tabla está vacía, copia los 14 productos de Firestore (`amplify/seed/products.json`) a DynamoDB y sus imágenes a S3. Si ya hay productos, no toca nada.
4. **Prueba la API desplegada** con la cuenta demo (`scripts/aws/e2e-api.mjs`): catálogo, carrito, horarios, pedido con total calculado en el servidor, descuento de stock, que un cliente no pueda crear productos, cambiar precios ni ver pedidos ajenos, y el flujo del admin. Al final **borra el pedido de prueba y devuelve el stock**, así no deja rastro.
5. **Prueba la interfaz** en un navegador real (`scripts/aws/e2e-ui.mjs`): login, productos, carrito, mis pedidos y cierre de sesión.
6. Si todo pasa, **promueve el commit a `aws-main`** (producción), espera su build y repite la preparación y las pruebas allí.

Las direcciones de la app quedan así (el App ID es el del paso 3):

- Desarrollo: `https://aws-dev.<App ID>.amplifyapp.com`
- Producción: `https://aws-main.<App ID>.amplifyapp.com`

**Usuarios de Firebase:** no se migran. Cognito no puede importar las contraseñas de Firebase, y con 1 o 2 clientes de prueba es más simple que se registren de nuevo. El registro ahora pide un **código de verificación** que llega por correo.

## Costos y seguridad

- **Plan Free:** 0 cobros posibles. Revisa los créditos que te quedan en <https://console.aws.amazon.com/billing/home#/freetier>.
- **No pases la cuenta a "Paid"** sin decidirlo con calma: ese cambio no se puede revertir.
- **Correos:** Cognito envía los códigos de verificación con su servicio de correo gratuito, limitado a unos 50 correos al día. Alcanza de sobra para pruebas.
- **Si en algún momento quieres borrar todo:**
  1. En Amplify, *App settings → General → Delete app*.
  2. En CloudFormation, borra el stack `cateringapp-github`.
