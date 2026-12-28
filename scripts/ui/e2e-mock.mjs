/**
 * Prueba de la interfaz completa en modo demo (sin Supabase), contra `npm run dev:mock`.
 * Recorre: visitante → login → elegir menú → personas, extras y pago → pedido
 * → pago (Mercado Pago simulado y transferencia) → admin (estado, pagos y menús).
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
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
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
    const fab = await p.getByRole('link', { name: 'Escríbenos por WhatsApp' }).getAttribute('href');
    if (!fab.startsWith('https://wa.me/56930938222?text=')) throw new Error(`botón de WhatsApp mal armado: ${fab}`);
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
    await p.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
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
    await p.locator('#address[aria-invalid="true"]').waitFor();
    await p.locator('fieldset[aria-label="Cómo se sirve"][aria-invalid="true"]').waitFor();
  }],
  ['el cliente ve qué incluye su pedido y elige cómo se sirve', async (p) => {
    const incl = p.locator('section[aria-label="Qué incluye tu pedido"]');
    await incl.getByText('Almuerzo Peruano para 25 personas, lista para servir').waitFor();
    await incl.getByText('Vajilla: elige arriba cómo se sirve').waitFor();
    await incl.getByText('Chicha Morada (en el menú)', { exact: true }).waitFor();
    await p.getByText('Tu menú ya trae Chicha Morada para cada persona').waitFor();
    await p.getByRole('radio', { name: /Solo la comida/ }).check();
    await incl.getByText('Platos, cubiertos, vasos y servilletas: los pones tú').waitFor();
    await incl.getByText('Sin garzones: tú sirves').waitFor();
  }],
  ['el pedido se crea con menú, extras y pago pendiente', async (p) => {
    await p.fill('#eventDate', eventDate);
    await p.locator('#deliveryTime option:nth-child(2)').waitFor({ state: 'attached' });
    await p.selectOption('#deliveryTime', { index: 1 });
    await p.fill('#address', 'Av. Providencia 1234, Santiago');
    await p.fill('#contactPhone', '12');
    await p.getByRole('button', { name: 'Confirmar pedido' }).click();
    await p.getByText('Escribe un teléfono válido, ej: +56 9 1234 5678.').waitFor();
    await p.fill('#contactPhone', '+56 9 8765 4321');
    await p.fill('#notes', 'Una persona celíaca. Recibe Marta en conserjería.');
    await p.getByText('Al confirmar aceptas nuestra').click();
    await p.getByText('Si cancelas con 7 días o más de anticipación, te devolvemos todo lo pagado.').waitFor();
    await p.getByRole('button', { name: 'Confirmar pedido' }).click();
    await p.waitForURL(/\/orders$/);
    const card = p.locator('[aria-label^="Pedido #"]').first();
    await card.locator('[aria-label="Estado: Pendiente"]').waitFor();
    await card.getByText('Almuerzo Peruano').waitFor();
    await card.getByText('2 × cocacola').waitFor();
    await card.getByText('Abono del 50% pendiente').waitFor();
    await card.getByText('solo la comida (tú pones platos, cubiertos y vasos)').waitFor();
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
    // Lista "deja tu app lista para operar": lo que falta, con botón a la sección.
    const setup = p.getByLabel('Deja tu app lista para operar');
    await setup.getByText('Tu equipo de trabajo').waitFor();
    await setup.getByRole('button', { name: 'Ir a Personal' }).click();
    if ((await p.getByRole('button', { name: 'Ver personal' }).getAttribute('aria-pressed')) !== 'true')
      throw new Error('"Ir a Personal" no abrió la sección Personal');
    await p.getByRole('button', { name: /Ver pedidos/ }).click();
    await p.locator('select[aria-label^="Actualizar estado del pedido"]').first().selectOption('Confirmed');
    await p.getByText('Estado actualizado a Confirmado').first().waitFor();
    await p.getByText('Transferencia informada').first().waitFor();
    await p.getByRole('button', { name: 'Registrar pago total' }).click();
    await p.getByText(`Pago registrado: ${money(TOTAL)}`).first().waitFor();
    // Aviso por WhatsApp de un toque: número del cliente y mensaje del estado ya escrito.
    const wa = p.getByRole('link', { name: /^Avisar por WhatsApp: Confirmado/ }).first();
    const href = decodeURIComponent(await wa.getAttribute('href'));
    if (!href.startsWith('https://wa.me/569') || !/está confirmado/.test(href) || !/pagado completo/.test(href)) {
      throw new Error(`aviso de WhatsApp mal armado: ${href}`);
    }
    const receipt = decodeURIComponent(await p.getByRole('link', { name: 'Enviar comprobante por WhatsApp' }).first().getAttribute('href'));
    if (!/Recibimos tu pago/.test(receipt)) throw new Error('comprobante de WhatsApp mal armado');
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
  ['el cliente ve su pedido confirmado y pagado, y el menú nuevo', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/orders`);
    await p.locator('[aria-label="Estado: Confirmado"]').first().waitFor();
    await p.getByText('Pagado', { exact: true }).first().waitFor();
    // Cancelar: el evento es en 7 días, así que hoy se devuelve todo.
    const card = p.locator('[aria-label^="Pedido #"]').first();
    await card.getByText('¿Necesitas cancelar?').click();
    await card.getByText(`Si cancelas hoy te devolvemos todo lo pagado: ${money(TOTAL)}.`).waitFor();
    const cancelHref = decodeURIComponent(await card.getByRole('link', { name: 'Pedir cancelación por WhatsApp' }).getAttribute('href'));
    if (!cancelHref.startsWith('https://wa.me/56930938222?text=') || !/quiero cancelar mi pedido #/.test(cancelHref))
      throw new Error(`link de cancelación inesperado: ${cancelHref}`);
    await p.goto(`${B}/products`);
    await p.getByRole('button', { name: 'Coffee break', exact: true }).click();
    await p.locator('[aria-label="Menú Coffee de prueba"]').waitFor();
  }],
  ['el admin cambia la política de cancelación y ve cómo la leerán sus clientes', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'admin-demo@cateringapp.test');
    await p.waitForURL(/\/admin$/);
    await p.getByRole('button', { name: 'Ver datos de pago' }).click();
    const form = p.locator('form[aria-label="Política de cancelación"]');
    await form.getByLabel('Devolver una parte desde').fill('12');
    await form.getByText('No puede ser mayor que los días para devolver todo.').waitFor();
    await form.getByLabel('Devolver todo si cancela con').fill('10');
    await form.getByLabel('Devolver una parte desde').fill('3');
    await form.getByLabel('Parte a devolver').fill('40');
    await form.getByText('Entre 3 y 9 días antes, te devolvemos el 40% de lo pagado.').waitFor();
    await form.getByRole('button', { name: 'Guardar política' }).click();
    await p.getByText('Política de cancelación guardada').first().waitFor();
  }],
  ['el admin cancela un pedido pagado: la devolución sale de la política y la anota', async (p) => {
    await p.getByRole('button', { name: /Ver pedidos/ }).click();
    await p.locator('select[aria-label^="Actualizar estado del pedido"]').first().selectOption('Cancelled');
    const dialog = p.getByRole('dialog', { name: /Cancelar el pedido/ });
    await dialog.getByText('según tu política devuelves el 40%').waitFor();
    const amount = dialog.getByLabel('A devolver');
    if ((await amount.inputValue()) !== String(Math.round(TOTAL * 0.4))) throw new Error('no propuso el 40% de lo pagado');
    await dialog.getByLabel('Nosotros (se devuelve todo lo pagado)').check();
    if ((await amount.inputValue()) !== String(TOTAL)) throw new Error('si cancelamos nosotros, no propuso devolver todo');
    await dialog.getByLabel('El cliente').check();
    await dialog.getByRole('button', { name: 'Cancelar pedido' }).click();
    await p.getByText(`Pedido cancelado. Devuelve ${money(Math.round(TOTAL * 0.4))} al cliente.`).first().waitFor();
    const box = p.getByLabel(/^Devolución del pedido/).first();
    await box.getByText('Cancelado por el cliente').waitFor();
    await box.getByText(`te quedas con ${money(TOTAL - Math.round(TOTAL * 0.4))}`).waitFor();
    const href = decodeURIComponent(await p.getByRole('link', { name: /Avisar por WhatsApp: Cancelado/ }).first().getAttribute('href'));
    if (!href.includes(`Te devolveremos ${money(Math.round(TOTAL * 0.4))} de los ${money(TOTAL)} pagados`)) throw new Error(`aviso de cancelación inesperado: ${href}`);
    await box.getByRole('button', { name: 'Marcar devolución hecha' }).click();
    await box.getByText(/Devolución hecha el/).waitFor();
  }],
  ['el cliente ve su devolución y la política nueva en Contacto', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/orders`);
    await p.getByText(`Te devolvimos ${money(Math.round(TOTAL * 0.4))}.`).first().waitFor();
    await p.goto(`${B}/contact`);
    await p.getByText('Si cancelas con 10 días o más de anticipación, te devolvemos todo lo pagado.').waitFor();
  }],
]);

await run('Arma tu menú, garzones y admin', {}, [
  ['el cliente arma su menú con porciones y garzones y lo pide', async (p) => {
    await p.goto(`${B}/login`);
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/`);
    await p.getByRole('link', { name: 'Arma tu menú' }).first().click();
    await p.waitForURL(/arma-tu-menu$/);
    await p.getByRole('button', { name: 'Almuerzo', exact: true }).click();
    await p.getByRole('button', { name: 'Agregar una porción de Arroz Chaufa' }).click();
    await p.getByRole('button', { name: 'Agregar media porción de Arroz Chaufa' }).click();
    await p.getByRole('button', { name: 'Agregar una porción de Chicha Morada' }).click();
    const aside = p.locator('aside[aria-label="Tu menú"]');
    await aside.getByText(money(8000 * 1.5 + 3000)).waitFor(); // 15.000 por persona
    await aside.getByRole('button', { name: 'Continuar con mi pedido' }).click();
    const modal = p.getByRole('dialog', { name: 'Tu pedido' });
    await modal.getByText('Menú a tu medida').first().waitFor();
    await modal.getByRole('button', { name: 'Usar sugerencia (1)' }).click();
    await modal.getByText(`Garzones: ${money(35000)} × 1`).waitFor();
    await modal.getByText(money(15000 * 10 + 35000)).first().waitFor();
    await modal.getByRole('radio', { name: /Desechables/ }).check();
    await modal.getByText(`Para 10 personas: ${money(1500 * 10)}`).waitFor();
    const mantel = modal.locator('[aria-label="Montaje Mantel"]');
    await mantel.getByRole('button', { name: 'Usar sugerencia (2, una por mesa de 8)' }).click();
    await modal.getByText(money(15000 * 10 + 35000 + 1500 * 10 + 4000 * 2)).first().waitFor();
    await p.fill('#eventDate', eventDate);
    await p.locator('#deliveryTime option[value="14:00"]').waitFor({ state: 'attached' });
    await p.selectOption('#deliveryTime', '14:00');
    await p.fill('#address', 'Av. Apoquindo 3000, Las Condes');
    await p.fill('#contactPhone', '9 1234 5678');
    await p.fill('#notes', 'Montar a las 13:30 en la sala 2.');
    await modal.getByRole('button', { name: 'Confirmar pedido' }).click();
    await p.waitForURL(/\/orders$/);
    const card = p.locator('[aria-label^="Pedido #"]').first();
    await card.getByText('Menú a tu medida').waitFor();
    await card.getByText('1 × Servicio de garzón').waitFor();
    await card.getByText('Desechables para 10 personas').waitFor();
    await card.getByRole('button', { name: `Pagar ${money((15000 * 10 + 35000 + 15000 + 8000) / 2)} con Mercado Pago` }).waitFor();
    await card.getByRole('button', { name: 'Pagar por transferencia' }).waitFor();
  }],
  ['el admin ve los menús pero no puede pedir, y los datos bancarios se validan', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'admin-demo@cateringapp.test');
    await p.waitForURL(/\/admin$/);
    await p.goto(`${B}/products`);
    await p.getByText('Estás como administrador').waitFor();
    if (await p.getByRole('button', { name: /Elegir el menú/ }).count()) throw new Error('el admin ve botones para pedir');
    await p.goto(`${B}/admin`);
    await p.getByRole('button', { name: 'Ver datos de pago' }).click();
    const form = p.locator('form[aria-label="Datos de pago"]');
    await form.getByLabel('Número de cuenta').fill('');
    await form.getByRole('button', { name: 'Guardar datos de pago' }).click();
    await form.getByText('Falta el número de cuenta.').waitFor();
    await form.getByLabel('RUT del titular').fill('12.345.678-0');
    await form.getByLabel('Número de cuenta').fill('00-123-45678-09');
    await form.getByRole('button', { name: 'Guardar datos de pago' }).click();
    await form.getByText('RUT inválido. Ejemplo: 76.123.456-7').waitFor();
    await form.getByLabel('RUT del titular').fill('12.345.678-5');
    await form.getByRole('button', { name: 'Guardar datos de pago' }).click();
    await p.getByText('Datos de pago guardados').first().waitFor();
  }],
  ['el admin ve en la agenda todo lo del servicio: contacto, qué llevar, qué cobrar y avisos', async (p) => {
    await p.goto(`${B}/admin`);
    await p.getByRole('button', { name: 'Ver agenda de servicios', pressed: true }).waitFor(); // es la pestaña inicial
    await p.getByLabel('Hasta').fill(eventDate);
    await p.getByLabel('Desde').fill(eventDate);
    const card = p.locator('article[aria-label^="Servicio #"]').first();
    await card.getByText('9 1234 5678').waitFor();
    if ((await card.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')) !== 'https://wa.me/56912345678') throw new Error('enlace de WhatsApp mal armado');
    await card.getByText('Montar a las 13:30 en la sala 2.').waitFor();
    await card.getByText(`Cobrar en la entrega: ${money(15000 * 10 + 35000 + 15000 + 8000)}`).waitFor();
    await card.getByText('Sin abono pagado').waitFor();
    await card.locator('li', { hasText: 'Desechables' }).getByText('10', { exact: true }).waitFor();
    await card.locator('li', { hasText: 'Mantel' }).getByText('2', { exact: true }).waitFor();
    await card.locator('li', { hasText: 'Arroz Chaufa' }).getByText('15 porc.').waitFor();
    await p.getByRole('button', { name: 'Imprimir hojas del día' }).waitFor();
  }],
  ['el admin ve qué comprar para los pedidos del día', async (p) => {
    await p.getByRole('button', { name: 'Ver lista de compras' }).click();
    await p.getByLabel('Hasta').fill(eventDate);
    await p.getByLabel('Desde').fill(eventDate);
    // menú a tu medida × 10 personas: 1½ arroz chaufa + 1 chicha morada, y 1 garzón
    const row = (name) => p.locator('tr', { has: p.getByRole('cell', { name, exact: true }) });
    for (const [name, qty] of [['Arroz', '1,8 kg'], ['Pollo', '1,5 kg'], ['Huevo', '15 un'], ['Maíz morado', '400 g']]) {
      await row(name).getByText(qty, { exact: true }).waitFor({ timeout: 5000 });
    }
    await p.locator('li', { hasText: 'Chicha Morada' }).getByText('10 porciones').waitFor();
    await row('Plato desechable').getByText('10 un', { exact: true }).waitFor(); // del kit desechable
    const take = p.locator('section', { has: p.getByRole('heading', { name: 'Qué llevar al servicio' }) });
    for (const [name, n] of [['Desechables', '10'], ['Mantel', '2'], ['Garzones', '1']]) {
      await take.locator('li', { hasText: name }).getByText(n, { exact: true }).waitFor();
    }
    await p.getByRole('button', { name: 'Copiar lista' }).waitFor();
  }],
  ['el admin ve cuánto le queda realmente', async (p) => {
    await p.getByRole('button', { name: 'Ver finanzas' }).click();
    await p.getByLabel('Hasta').fill(eventDate);
    await p.getByLabel('Desde').fill(eventDate);
    await p.getByText('Te queda realmente').waitFor();
    await p.getByText(`−${money(25000)}`, { exact: true }).waitFor(); // 1 garzón a $25.000
    await p.getByLabel('Descripción').fill('Gas licuado');
    await p.getByLabel('Monto').fill('15000');
    await p.getByRole('button', { name: 'Agregar gasto' }).click();
    await p.getByText('Gasto registrado').first().waitFor();
  }],
  ['el admin agrega un ingrediente y lo suma a una receta', async (p) => {
    await p.getByRole('button', { name: 'Ver recetas y costos' }).click();
    const form = p.locator('form[aria-label="Nuevo ingrediente"]');
    await form.getByLabel('Nombre').fill('Ajo');
    await form.getByLabel('Precio por kilo').fill('4990');
    await form.getByRole('button', { name: 'Agregar' }).click();
    await p.getByText('Ajo agregado').first().waitFor();
    await p.getByRole('button', { name: /^Arroz Chaufa/ }).click();
    const recipe = p.locator('[aria-label="Receta de Arroz Chaufa"]');
    await recipe.getByLabel('Agregar ingrediente').selectOption({ label: 'Ajo (g)' });
    await recipe.getByLabel('Cantidad de Ajo (g)').fill('5');
    await recipe.getByRole('button', { name: 'Guardar receta' }).click();
    await p.getByText('Receta de Arroz Chaufa guardada').first().waitFor();
  }],
  ['el admin arma su equipo en Personal', async (p) => {
    await p.getByRole('button', { name: 'Ver personal' }).click();
    await p.getByText('Agrega a tus garzones, choferes y ayudantes').waitFor();
    await p.fill('#staffName', 'Pedro Soto');
    await p.fill('#staffPhone', '9 5555 4444');
    await p.getByRole('button', { name: 'Agregar' }).click();
    await p.getByText('Persona agregada').first().waitFor();
    await p.fill('#staffName', 'Rosa Díaz');
    await p.selectOption('#staffRole', 'driver');
    await p.getByRole('button', { name: 'Agregar' }).click();
    await p.locator('li', { hasText: 'Rosa Díaz' }).getByText('· Chofer').waitFor();
  }],
  ['en la agenda anota el viaje, asigna el equipo y ve a qué hora salir', async (p) => {
    await p.getByRole('button', { name: 'Ver agenda de servicios' }).click();
    await p.getByLabel('Hasta').fill(eventDate);
    await p.getByLabel('Desde').fill(eventDate);
    const card = p.locator('article[aria-label^="Servicio #"]').first();
    await card.getByText('Falta 1 garzón por asignar').waitFor();
    await card.getByText('Hora de salida: anota el viaje').waitFor();
    await card.getByLabel('Minutos de viaje').fill('40');
    await card.getByLabel('Minutos de viaje').press('Enter');
    await card.getByTestId('leave-at').getByText('12:50').waitFor(); // 14:00 − 40 de viaje − 30 para montar
    await card.getByRole('button', { name: 'Asignar equipo' }).click();
    await card.getByLabel(/Pedro Soto/).check();
    await card.getByLabel(/Rosa Díaz/).check();
    await card.getByRole('button', { name: 'Guardar equipo' }).click();
    await p.getByText('Equipo guardado').first().waitFor();
    await card.locator('li', { hasText: 'Pedro Soto' }).waitFor();
    if (await card.getByText('Falta 1 garzón por asignar').count()) throw new Error('sigue pidiendo garzones');
    // La hoja de Pedro en Personal tiene su servicio y la hora de salida.
    await p.getByRole('button', { name: 'Ver personal' }).click();
    await p.getByLabel('Hasta').fill(eventDate);
    await p.getByLabel('Desde').fill(eventDate);
    const pedro = p.locator('article[aria-label="Servicios de Pedro Soto"]');
    await pedro.getByText('salir 12:50').waitFor();
    await pedro.getByText('Montar a las 13:30 en la sala 2.', { exact: false }).waitFor();
    await p.getByRole('button', { name: 'Imprimir hoja de Pedro Soto' }).waitFor();
  }],
  ['con un máximo de personas por día, el cliente ya no puede elegir un día lleno', async (p) => {
    await p.getByRole('button', { name: 'Ver agenda de servicios' }).click();
    await p.getByText('Ajustes del servicio').click();
    await p.fill('#maxPeoplePerDay', '10');
    await p.getByRole('button', { name: 'Guardar ajustes' }).click();
    await p.getByText('Ajustes guardados').first().waitFor();
    await p.getByText('máx. 10 personas por día').waitFor();
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/login`);
    await login(p, 'demo@cateringapp.test');
    await p.waitForURL(`${B}/`);
    await p.goto(`${B}/products`);
    await p.getByRole('button', { name: 'Elegir el menú Almuerzo Peruano' }).click();
    await p.fill('#eventDate', eventDate);
    await p.getByText('No quedan horarios para esa fecha y ese número de personas. Prueba con otro día.').waitFor();
    await p.getByRole('button', { name: 'Cerrar pedido' }).click();
  }],
  ['después del evento, el admin registra el retiro de manteles con lo que faltó', async (p) => {
    await p.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await p.waitForURL(`${B}/`);
    // El demo no deja pedir fechas pasadas: se mueve el pedido a ayer para simular que ya pasó.
    await p.evaluate(() => {
      const key = 'cateringapp-mock-v5';
      const s = JSON.parse(localStorage.getItem(key));
      const d = new Date(Date.now() - 86_400_000);
      const y = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      s.orders.forEach((o) => (o.eventDate = y));
      localStorage.setItem(key, JSON.stringify(s));
    });
    await p.goto(`${B}/login`);
    await login(p, 'admin-demo@cateringapp.test');
    await p.waitForURL(/\/admin$/);
    const pickups = p.locator('section[aria-label="Retiros pendientes"]');
    await pickups.getByText('Retiros pendientes (1)').waitFor();
    await pickups.getByText('2 Mantel').waitFor();
    if (await pickups.getByText('Desechables').count()) throw new Error('los desechables no se retiran');
    await pickups.getByRole('button', { name: 'Falta algo' }).click();
    await pickups.getByLabel('¿Qué faltó o se rompió?').fill('1 mantel manchado');
    await pickups.getByLabel('Cobrar al cliente ($)').fill('4000');
    await pickups.getByRole('button', { name: 'Guardar' }).click();
    await p.getByText('Faltante registrado').first().waitFor();
    await pickups.waitFor({ state: 'detached' });
  }],
]);

await run('Celular', { ...devices['iPhone 13'] }, [
  ['portada, menús, arma tu menú y contacto se ven sin desbordes horizontales', async (p) => {
    for (const path of ['/', '/products', '/arma-tu-menu', '/contact']) {
      await p.goto(`${B}${path}`);
      await p.locator('h1').first().waitFor();
      await p.waitForTimeout(300);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) throw new Error(`${path} se desborda ${overflow}px a lo ancho`);
    }
    await p.goto(`${B}/products`);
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
