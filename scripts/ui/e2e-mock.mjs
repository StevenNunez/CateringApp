/**
 * Prueba de la interfaz completa SIN AWS, contra `npm run dev:mock`.
 * Recorre: visitante → login → carrito → pedido → seguimiento → admin.
 *
 *   npm run dev:mock            (terminal 1)
 *   npm run test:ui:mock        (terminal 2)
 *
 * Variables opcionales: BASE_URL (por defecto http://localhost:5173),
 * PW_CHROMIUM_PATH (Chromium ya instalado).
 */
import { chromium, devices } from 'playwright';

const B = (process.env.BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
let failures = 0;
let passed = 0;

async function run(label, contextOptions, steps) {
  console.log(label);
  const ctx = await browser.newContext({ locale: 'es-CL', timezoneId: 'America/Santiago', ...contextOptions });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(B);
  await page.evaluate(() => localStorage.clear());
  for (const [name, fn] of steps) {
    try {
      await fn(page);
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (e) {
      failures++;
      console.log(`  ✗ ${name}\n      ${String(e.message).split('\n')[0]}`);
      await page.screenshot({ path: `e2e-mock-fallo-${failures}.png`, fullPage: true }).catch(() => {});
    }
  }
  if (errors.length) {
    failures++;
    console.log(`  ✗ errores de JavaScript: ${errors.join(' | ')}`);
  }
  await ctx.close();
}

const login = async (page, email) => {
  await page.fill('#email', email);
  await page.fill('#password', 'Demo1234');
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
};
const eventDate = (() => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

await run('Escritorio', { viewport: { width: 1366, height: 850 } }, [
  ['un visitante ve la portada con productos', async (p) => {
    await p.goto(B);
    await p.locator('[aria-label^="Producto "]').first().waitFor();
  }],
  ['el menú es público, en español y con buscador', async (p) => {
    await p.goto(`${B}/products`);
    await p.getByRole('button', { name: 'Filtrar por categoría Almuerzo' }).waitFor();
    await p.fill('input[type=search]', 'ceviche');
    await p.getByText('1 de 14 productos').waitFor();
    await p.fill('input[type=search]', '');
  }],
  ['"Añadir" sin sesión lleva al login con el motivo', async (p) => {
    await p.locator('button[aria-label^="Añadir "]').first().click();
    await p.waitForURL(/\/login$/);
    await p.getByText('Inicia sesión para añadir productos a tu carrito').waitFor();
  }],
  ['contraseña incorrecta muestra un error claro', async (p) => {
    await p.fill('#email', 'demo@cateringapp.test');
    await p.fill('#password', 'Mala1234');
    await p.getByRole('button', { name: 'Iniciar Sesión' }).click();
    await p.getByText('Correo o contraseña incorrectos').first().waitFor();
  }],
  ['tras el login vuelve al menú', async (p) => {
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/products`);
  }],
  ['añadir muestra aviso con acceso al carrito y suma en el ícono', async (p) => {
    await p.locator('button[aria-label^="Añadir "]').nth(0).click();
    await p.getByText('añadido al carrito').first().waitFor();
    await p.locator('button[aria-label^="Añadir "]').nth(1).click();
    await p.locator('[aria-label="Abrir carrito con 2 ítems"]').first().waitFor();
    await p.getByRole('button', { name: 'Ver carrito' }).first().click();
    await p.getByRole('heading', { name: 'Tu Carrito' }).waitFor();
  }],
  ['pedir sin completar datos marca los campos, sin enviar', async (p) => {
    await p.getByRole('button', { name: 'Realizar pedido' }).click();
    await p.getByText('Completa los datos del evento').first().waitFor();
    await p.locator('#address.border-red-500').waitFor();
  }],
  ['el pedido se crea y aparece con su avance', async (p) => {
    await p.fill('#eventDate', eventDate);
    await p.locator('#deliveryTime option:nth-child(2)').waitFor({ state: 'attached' });
    await p.selectOption('#deliveryTime', { index: 1 });
    await p.fill('#address', 'Av. Providencia 1234, Santiago');
    await p.fill('#peopleCount', '25');
    await p.getByRole('button', { name: 'Realizar pedido' }).click();
    await p.waitForURL(/\/orders$/);
    await p.locator('[aria-label="Estado: Pendiente"]').first().waitFor();
    await p.locator('[aria-label="Abrir carrito con 0 ítems"]').first().waitFor();
  }],
  ['cerrar sesión vuelve al inicio', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
  }],
  ['el admin entra al panel, ve el pendiente y lo confirma', async (p) => {
    await p.goto(`${B}/login`);
    await login(p, 'admin-demo@cateringapp.test');
    await p.waitForURL(/\/admin$/);
    await p.getByLabel('1 pendientes').waitFor();
    await p.getByRole('button', { name: /Ver pedidos/ }).click();
    await p.locator('select[aria-label^="Actualizar estado del pedido"]').first().selectOption('Confirmed');
    await p.getByText('Estado actualizado a Confirmado').first().waitFor();
  }],
  ['el cliente ve su pedido confirmado', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/orders`);
    await p.locator('[aria-label="Estado: Confirmado"]').first().waitFor();
  }],
]);

await run('Celular', { ...devices['iPhone 13'] }, [
  ['el menú se ve sin desbordes horizontales', async (p) => {
    await p.goto(`${B}/products`);
    await p.locator('[aria-label^="Producto "]').first().waitFor();
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) throw new Error(`la página se desborda ${overflow}px a lo ancho`);
  }],
  ['el menú hamburguesa navega y se cierra solo', async (p) => {
    await p.getByRole('button', { name: 'Abrir menú' }).click();
    await p.locator('#mobile-menu').getByRole('link', { name: 'Contacto' }).click();
    await p.waitForURL(/\/contact$/);
    await p.locator('#mobile-menu').waitFor({ state: 'detached', timeout: 2000 });
  }],
]);

await browser.close();
console.log(`\n${passed} OK, ${failures} con error`);
process.exit(failures ? 1 : 0);
