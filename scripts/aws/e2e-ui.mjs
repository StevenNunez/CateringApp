/**
 * Prueba de la interfaz desplegada en Amplify Hosting con un navegador real,
 * usando la cuenta demo de cliente. Deja el carrito vacío al terminar.
 *
 * Variables: BASE_URL (p. ej. https://aws-dev.xxxx.amplifyapp.com), DEMO_PASSWORD.
 */
import { chromium } from 'playwright';
import { DEMO_CLIENT_EMAIL, requireEnv } from './lib.mjs';

const BASE_URL = requireEnv('BASE_URL').replace(/\/$/, '');
const password = requireEnv('DEMO_PASSWORD');

const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'es-CL', timezoneId: 'America/Santiago' });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.setDefaultTimeout(20_000);

let failures = 0;
let passed = 0;
async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`);
    await page.screenshot({ path: `e2e-ui-fallo-${failures}.png`, fullPage: true }).catch(() => {});
  }
}

console.log(`UI: ${BASE_URL}`);
await step('sin sesión, la portada y las rutas profundas llevan al login', async () => {
  await page.goto(BASE_URL);
  await page.waitForURL(/\/login$/);
  await page.goto(`${BASE_URL}/orders`); // también prueba la regla de rutas de la SPA
  await page.waitForURL(/\/login$/);
});
await step('login con contraseña incorrecta muestra el error en español', async () => {
  await page.goto(`${BASE_URL}/login`);
  await page.fill('#email', DEMO_CLIENT_EMAIL);
  await page.fill('#password', 'NoEsLaClave123');
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await page.getByText('Correo o contraseña incorrectos').first().waitFor();
});
await step('login con la cuenta demo', async () => {
  await page.fill('#password', password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await page.waitForURL(`${BASE_URL}/`);
  await page.getByRole('button', { name: 'Cerrar sesión' }).first().waitFor();
});
await step('la portada muestra productos con sus imágenes', async () => {
  await page.locator('[aria-label^="Producto "]').first().waitFor();
  const img = page.locator('[aria-label^="Producto "] img').first();
  await img.waitFor();
  await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await img.elementHandle());
});
await step('agrega un producto al carrito desde el menú', async () => {
  await page.goto(`${BASE_URL}/products`);
  const add = page.locator('button[aria-label^="Añadir "]:not([disabled])').first();
  await add.waitFor();
  await add.click();
  await page.getByText('Producto añadido al carrito').first().waitFor();
});
await step('el carrito muestra el producto y se puede vaciar', async () => {
  await page.locator('[aria-label^="Abrir carrito con"]').first().click();
  await page.getByRole('heading', { name: 'Tu Carrito' }).waitFor();
  const remove = page.locator('[aria-label^="Eliminar "]');
  await remove.first().waitFor();
  while ((await remove.count()) > 0) {
    await remove.first().click();
    await page.waitForTimeout(800);
  }
  await page.keyboard.press('Escape');
});
await step('"Mis pedidos" carga', async () => {
  await page.goto(`${BASE_URL}/orders`);
  await page.getByRole('heading', { name: 'Mis Pedidos' }).waitFor();
});
await step('cerrar sesión', async () => {
  await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
  await page.waitForURL(/\/login$/);
});
await step('sin errores de JavaScript en la página', async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(' | '));
});

await browser.close();
console.log(`\n${passed} OK, ${failures} con error`);
process.exit(failures ? 1 : 0);
