# Cómo dejar CateringApp operativa en producción

Proyecto Firebase: `catering-app-ls`. Hay dos partes, y la primera se puede hacer **ya mismo** y por separado.

---

## Parte 1 — Reglas de Firestore (5 minutos, desde el navegador)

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

### Requisitos (una sola vez)

- Node 22 y Git en tu computador.
- El proyecto en el **plan Blaze**, porque Cloud Functions lo exige. Revísalo en <https://console.firebase.google.com/project/catering-app-ls/usage/details>. La API anterior ya usaba Functions, así que probablemente ya lo esté.

### Pasos

```bash
git clone https://github.com/StevenNunez/CateringApp.git
cd CateringApp
git checkout claude/upbeat-goldberg-rguvy9   # o main, si ya hiciste merge
npm install                                  # también instala functions/
npx firebase login
```

**¿La función `api` actual es de 1ª generación?** Revísalo en <https://console.firebase.google.com/project/catering-app-ls/functions>.
- Si en la columna de versión dice **1st gen**, bórrala antes. Firebase no permite convertirla:
  ```bash
  npx firebase functions:delete api --region us-central1
  ```
- Si dice **2nd gen**, no hace falta borrarla.

Despliega la API y las reglas (la parte 1 también queda incluida aquí):

```bash
npx firebase deploy --only functions,firestore:rules,storage
```

### Frontend

El frontend también cambió: ahora el +/− del carrito usa `PUT /cart/:id`. Hay que publicarlo **junto con** la API.

- **Si está en Firebase Hosting:** crea `.env.production.local` con los mismos valores de `.env.example` (los `VITE_FIREBASE_*` de tu proyecto) y luego:
  ```bash
  npm run build
  npx firebase deploy --only hosting
  ```
- **Si está en Vercel:** carga las variables `VITE_FIREBASE_*` y `VITE_API_URL` en *Project Settings → Environment Variables*, y haz merge de la rama a la rama que Vercel publica.

### Después del deploy

Avísale a Claude y él corre las pruebas con la cuenta demo contra producción: carrito, pedido y seguridad.

### Notas

- Los **carritos** de la API anterior no se migran, porque no se sabe dónde los guardaba. Los clientes los ven vacíos una vez y nada más. Los **pedidos** y **productos** existentes se mantienen.
- Los horarios de entrega, el cupo por horario y la anticipación mínima se configuran en `functions/src/config.js`.
- Para ver los logs: `npx firebase functions:log`.
