# Cómo dejar CateringApp operativa en producción

Proyecto Firebase: `catering-app-ls`. Hay dos partes, y la primera se puede hacer **ya mismo** y por separado.

---

## Parte 1 — Reglas de Firestore ✅ (publicadas y verificadas con la cuenta demo el 11-12-2026)

Cierra el agujero que permite a cualquier usuario hacerse admin.

1. Entra a <https://console.firebase.google.com/project/catering-app-ls/firestore/rules>.
2. **Copia las reglas actuales** y guárdalas en un bloc de notas como respaldo.
3. Borra todo y pega el contenido de [`firestore.rules`](../firestore.rules) de este repo.
4. Pulsa **Publicar**.
5. Entra a <https://console.firebase.google.com/project/catering-app-ls/firestore/data/~2Fusers> y revisa que solo tengan `role: "admin"` las cuentas que corresponden.

> Avísale a Claude cuando esté publicado: lo verifica con la cuenta demo, intentando el auto-ascenso, que debe ser rechazado.

---

## Parte 2 — Nueva API (Cloud Functions) y frontend

La API anterior responde 503. La carpeta `functions/` de este repo es una API nueva que hace lo mismo que espera la app, y además:
- **Calcula precios y total en el servidor.** Ignora lo que mande el navegador.
- Descuenta stock y limita a 2 pedidos por horario.
- Valida todos los datos y responde 401 o 403 correctamente.

Está probada con 39 casos (`npm run test:api`) y con la app completa en el emulador.

### Deploy automático con GitHub Actions (recomendado)

El workflow `.github/workflows/firebase.yml` corre en GitHub y no necesita tu computador. En cada push que toque la API o las reglas:
1. Levanta los emuladores y corre las pruebas de reglas y las 39 pruebas de la API con las cuentas demo.
2. Si todo pasa, despliega `functions`, `firestore:rules` y `storage` en `catering-app-ls`. Si la función `api` vieja es de 1ª generación, primero la borra, porque no se puede convertir.
3. Hace una prueba de humo: la API sin token debe responder 401.

**Configuración única, desde el navegador (unos 5 minutos):**

1. **Crear una cuenta de servicio:** entra a <https://console.cloud.google.com/iam-admin/serviceaccounts/create?project=catering-app-ls>.
   - Nombre: `github-deploy`. Pulsa *Crear y continuar*.
   - Agrega estos roles: **Editor**, **Administrador de Cloud Functions**, **Administrador de Cloud Run** y **Usuario de cuenta de servicio**. Pulsa *Listo*.
2. **Crear la llave:** en la lista, abre `github-deploy` → pestaña **Claves** → *Agregar clave* → *Crear clave nueva* → **JSON**. Se descarga un archivo `.json`.
3. **Guardarla en GitHub:** entra a <https://github.com/StevenNunez/CateringApp/settings/secrets/actions/new>.
   - Name: `FIREBASE_SERVICE_ACCOUNT`.
   - Secret: abre el `.json` con un bloc de notas, copia **todo** su contenido y pégalo. Pulsa *Add secret*.
4. **Borra el archivo `.json`** de tu computador. Ya quedó guardado en GitHub, cifrado.
5. Avísale a Claude: él relanza el workflow y verifica producción con la cuenta demo.

> **Plan Blaze:** Cloud Functions lo exige. La API anterior ya usaba Functions, así que probablemente ya lo esté. Si no, el deploy fallará con un mensaje claro. Puedes revisarlo en <https://console.firebase.google.com/project/catering-app-ls/usage/details>.

### Alternativa manual (desde un computador)

```bash
git clone https://github.com/StevenNunez/CateringApp.git && cd CateringApp
npm install
npx firebase login
# si la función api es "1st gen": npx firebase functions:delete api --region us-central1
npx firebase deploy --only functions,firestore:rules,storage
```

### Frontend

El frontend también cambió: ahora el +/− del carrito usa `PUT /cart/:id`. Hay que publicarlo **junto con** la API.

El frontend está en **Vercel** (`catering-app-xi.vercel.app`), que publica automáticamente la rama `master`. Las variables `VITE_FIREBASE_*` ya están cargadas allí, así que basta con hacer merge de la rama a `master`.

### Después del deploy

Avísale a Claude y él corre las pruebas con la cuenta demo contra producción: carrito, pedido y seguridad.

### Notas

- Los **carritos** de la API anterior no se migran, porque no se sabe dónde los guardaba. Los clientes los ven vacíos una vez y nada más. Los **pedidos** y **productos** existentes se mantienen.
- Los horarios de entrega, el cupo por horario y la anticipación mínima se configuran en `functions/src/config.js`.
- Para ver los logs: `npx firebase functions:log`.
