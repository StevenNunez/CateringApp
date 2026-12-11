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

Cuando termines, avísale a Claude. Desde ahí él se encarga de lo demás: ambiente de producción, cuentas demo, migración de productos y pruebas.

---

## Qué hace Claude después (pasos 4 a 6 de tu plan)

- **4. Ambientes:** crea la rama `aws-main` (producción) en Amplify desde GitHub Actions.
- **5. Migración:**
  - Los **productos** se copian desde Firestore a DynamoDB con un script.
  - Los **usuarios** no se migran: con 1 o 2 clientes de prueba, es más simple que se registren de nuevo, porque Cognito no puede importar las contraseñas de Firebase.
  - Se crean las **cuentas demo**, cliente y admin, en cada ambiente.
- **6. Pruebas:**
  - En cada push a `aws-dev`, GitHub Actions espera el build de Amplify, crea las cuentas demo y corre las pruebas de la API y de la app.
  - Si todo pasa, se promueve a `aws-main`.

## Costos y seguridad

- **Plan Free:** 0 cobros posibles. Revisa los créditos que te quedan en <https://console.aws.amazon.com/billing/home#/freetier>.
- **No pases la cuenta a "Paid"** sin decidirlo con calma: ese cambio no se puede revertir.
- **Si en algún momento quieres borrar todo:**
  1. En Amplify, *App settings → General → Delete app*.
  2. En CloudFormation, borra el stack `cateringapp-github`.
