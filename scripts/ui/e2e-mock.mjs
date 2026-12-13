/**
 * Prueba de la interfaz completa en modo demo (sin Supabase), contra `npm run dev:mock`.
 * Recorre: visitante → login → elegir menú → personas, extras y pago → pedido
 * → pago (Mercado Pago simulado y transferencia) → admin (estado, pagos, menús,
 * hoja del día, recetas y garzones).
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

const money = (n) => '$' + n.toLocaleString('es-CL');
// Almuerzo Peruano: Papa a la Huancaína 3.000 + Arroz con Pollo 8.000 + Chicha Morada 3.000.
const PER_PERSON = 14000;
const TOTAL = PER_PERSON * 25 + 5000 * 2; // 25 personas + 2 cocacolas de extra
const DEPOSIT = TOTAL / 2;

await run('Escritorio', { viewport: { width: 1366, height: 850 } }, [
  ['un visitante ve la portada con menús', async (p) => {
    await p.goto(B);
    await p.locator('[aria-label^="Menú "]').first().waitFor();
  }],
  ['los menús son públicos, por servicio y con su precio por persona', async (p) => {
    await p.goto(`${B}/products`);
    await p.getByRole('button', { name: 'Desayuno', exact: true }).click();
    await p.locator('[aria-label="Menú Desayuno Criollo"]').waitFor();
    if (await p.locator('[aria-label="Menú Almuerzo Peruano"]').count()) throw new Error('el filtro no oculta los almuerzos');
    await p.getByRole('button', { name: 'Todos', exact: true }).click();
    await p.locator('[aria-label="Menú Almuerzo Peruano"]').getByText(money(PER_PERSON)).waitFor();
  }],
  ['elegir un menú sin sesión lleva al login con el motivo', async (p) => {
    await p.getByRole('button', { name: 'Elegir el menú Almuerzo Peruano' }).click();
    await p.waitForURL(/\/login$/);
    await p.getByText('Inicia sesión para armar tu pedido').waitFor();
  }],
  ['contraseña incorrecta muestra un error claro', async (p) => {
    await p.fill('#email', 'demo@cateringapp.test');
    await p.fill('#password', 'Mala1234');
    await p.getByRole('button', { name: 'Iniciar Sesión' }).click();
    await p.getByText('Correo o contraseña incorrectos').first().waitFor();
  }],
  ['tras el login vuelve a los menús', async (p) => {
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/products`);
  }],
  ['elegir un menú abre el pedido con el mínimo de personas', async (p) => {
    await p.getByRole('button', { name: 'Elegir el menú Almuerzo Peruano' }).click();
    await p.getByRole('heading', { name: 'Tu pedido' }).waitFor();
    if ((await p.inputValue('#peopleCount')) !== '10') throw new Error('no propone el mínimo de 10 personas');
    await p.locator('[aria-label="Abrir tu pedido (1 menú elegido)"]').first().waitFor();
  }],
  ['menos personas que el mínimo se avisa', async (p) => {
    await p.fill('#peopleCount', '5');
    await p.getByText('Este menú es para 10 personas o más.').first().waitFor();
  }],
  ['personas y extras recalculan total y abono del 50%', async (p) => {
    await p.fill('#peopleCount', '25');
    await p.getByRole('button', { name: /Agregar extras/ }).click();
    const plus = p.getByRole('button', { name: 'Agregar una unidad de cocacola' });
    await plus.click();
    await plus.click();
    await p.getByText(money(TOTAL), { exact: true }).first().waitFor();
    await p.getByText(`${money(DEPOSIT)} para reservar`).waitFor();
    if (await p.getByRole('button', { name: 'Agregar una unidad de Arroz con Pollo' }).count())
      throw new Error('ofrece como extra un producto que ya viene en el menú');
  }],
  ['pedir sin fecha ni dirección marca los campos, sin enviar', async (p) => {
    await p.getByRole('button', { name: 'Confirmar pedido' }).click();
    await p.getByText('Completa los datos marcados en rojo').first().waitFor();
    await p.locator('#address.border-red-500').waitFor();
  }],
  ['el pedido se crea con menú, extras y pago pendiente', async (p) => {
    await p.fill('#eventDate', eventDate);
    await p.locator('#deliveryTime option:nth-child(2)').waitFor({ state: 'attached' });
    await p.selectOption('#deliveryTime', { index: 1 });
    await p.fill('#address', 'Av. Providencia 1234, Santiago');
    await p.getByRole('button', { name: 'Confirmar pedido' }).click();
    await p.waitForURL(/\/orders$/);
    const card = p.locator('[aria-label^="Pedido #"]').first();
    await card.locator('[aria-label="Estado: Pendiente"]').waitFor();
    await card.getByText('Almuerzo Peruano').waitFor();
    await card.getByText('2 × cocacola').waitFor();
    await card.getByText('Abono del 50% pendiente').waitFor();
    await card.getByText(money(DEPOSIT)).first().waitFor();
    await p.locator('[aria-label="Abrir tu pedido"]').first().waitFor();
  }],
  ['el cliente paga el abono con Mercado Pago (simulado) y avisa la transferencia del saldo', async (p) => {
    const card = p.locator('[aria-label^="Pedido #"]').first();
    await card.getByRole('button', { name: `Pagar ${money(DEPOSIT)} con Mercado Pago` }).click();
    await p.getByText(`Pago de ${money(DEPOSIT)} aprobado`).first().waitFor();
    await card.getByText('Abono pagado: saldo el día de la entrega').waitFor();
    await card.getByRole('button', { name: 'Pagar por transferencia' }).click();
    await card.locator('[aria-label="Datos para transferir"]').getByText('Banco Demo').waitFor();
    await card.getByRole('button', { name: 'Ya transferí' }).click();
    await card.getByText('Avisaste tu transferencia').waitFor();
  }],
  ['cerrar sesión vuelve al inicio', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
  }],
  ['el admin confirma el pedido, ve la transferencia informada y registra el pago total', async (p) => {
    await p.goto(`${B}/login`);
    await login(p, 'admin-demo@cateringapp.test');
    await p.waitForURL(/\/admin$/);
    await p.getByLabel('1 pendientes').waitFor();
    await p.getByRole('button', { name: /Ver pedidos/ }).click();
    await p.locator('select[aria-label^="Actualizar estado del pedido"]').first().selectOption('Confirmed');
    await p.getByText('Estado actualizado a Confirmado').first().waitFor();
    await p.getByText('Transferencia informada').first().waitFor();
    await p.getByRole('button', { name: 'Registrar pago total' }).click();
    await p.getByText(`Pago registrado: ${money(TOTAL)}`).first().waitFor();
  }],
  ['el admin guarda los datos bancarios en Pagos', async (p) => {
    await p.getByRole('button', { name: 'Ver datos de pago' }).click();
    const form = p.locator('form[aria-label="Datos de pago"]');
    await form.getByLabel('Banco').fill('Banco Estado');
    await form.getByRole('button', { name: 'Guardar datos de pago' }).click();
    await p.getByText('Datos de pago guardados').first().waitFor();
  }],
  ['el admin crea un menú y su precio sale de los productos', async (p) => {
    await p.getByRole('button', { name: 'Ver menús' }).click();
    const form = p.locator('form[aria-label="Formulario de menú"]');
    await form.getByLabel('Nombre').fill('Coffee de prueba');
    await form.getByLabel('Servicio').selectOption('CoffeeBreak');
    await form.getByLabel('Producto para agregar al menú').selectOption({ label: 'Chicha Morada ($3.000)' });
    await form.getByRole('button', { name: 'Agregar' }).click();
    await form.getByLabel('Porciones de Chicha Morada por persona').fill('2');
    await form.locator('strong', { hasText: money(6000) }).waitFor();
    await form.getByRole('button', { name: 'Crear menú' }).click();
    await p.getByText('Menú creado').first().waitFor();
    await p.locator('[aria-label="Menú Coffee de prueba"]').waitFor();
  }],
  ['el admin ve la hoja del día con el pedido, los platos y las personas', async (p) => {
    await p.getByRole('button', { name: 'Ver hoja del día' }).click();
    await p.getByLabel('Día del evento').fill(eventDate);
    await p.locator('[aria-label="Resumen del día"]').getByText('de 300').first().waitFor();
    await p.getByRole('heading', { name: 'Platos a preparar' }).waitFor();
    await p.getByText(/Almuerzo Peruano · 25 personas/).first().waitFor();
    await p.getByText('Arroz con Pollo').first().waitFor();
  }],
  ['el admin guarda una receta y la hoja del día arma la lista de compras', async (p) => {
    await p.getByRole('button', { name: 'Ver productos' }).click();
    await p.getByRole('button', { name: 'Editar Arroz con Pollo' }).click();
    const recipe = p.locator('[aria-label="Receta de Arroz con Pollo"]');
    await recipe.getByLabel('Ingrediente 1', { exact: true }).fill('Arroz');
    await recipe.getByLabel('Cantidad 1', { exact: true }).fill('120');
    await recipe.getByRole('button', { name: 'Guardar receta' }).click();
    await p.getByText('Receta guardada').first().waitFor();
    await p.getByRole('button', { name: 'Ver hoja del día' }).click();
    await p.getByLabel('Día del evento').fill(eventDate);
    await p.getByRole('heading', { name: 'Lista de compras' }).waitFor();
    await p.getByText(/kg$/).first().waitFor();
  }],
  ['el admin cambia el precio de los garzones', async (p) => {
    await p.getByRole('button', { name: 'Ver cupos y garzones' }).click();
    const form = p.locator('form[aria-label="Cupos y garzones"]');
    await form.getByLabel('Precio por garzón (CLP)').fill('45000');
    await form.getByRole('button', { name: 'Guardar valores' }).click();
    await p.getByText('Valores guardados').first().waitFor();
  }],
  ['el cliente ve su pedido confirmado y pagado, y el menú nuevo', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/orders`);
    await p.locator('[aria-label="Estado: Confirmado"]').first().waitFor();
    await p.getByText('Pagado', { exact: true }).first().waitFor();
    await p.goto(`${B}/products`);
    await p.getByRole('button', { name: 'Coffee break', exact: true }).click();
    await p.locator('[aria-label="Menú Coffee de prueba"]').waitFor();
  }],
]);

await run('Celular', { ...devices['iPhone 13'] }, [
  ['los menús se ven sin desbordes horizontales', async (p) => {
    await p.goto(`${B}/products`);
    await p.locator('[aria-label^="Menú "]').first().waitFor();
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
