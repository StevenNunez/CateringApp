// Edge Function "notify": envía los correos automáticos de CateringApp.
//
// La llama la base de datos (supabase/notifications.sql) con { kind, ref } y la
// cabecera x-notify-secret. La función NO confía en el contenido del aviso:
// vuelve a leer el pedido o el usuario en la base y registra cada envío en
// notification_log para no mandar el mismo correo dos veces.
//
// Contraseña SMTP: secreto SMTP_PASS de la función o, si no existe, el secreto
// "smtp_pass" de Supabase Vault (lo lee get_smtp_pass(), solo para service_role).
// El resto de los datos (servidor, usuario, remitente, admins) está en app_settings.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

type Settings = Record<string, string>;
type Mail = { to: string; subject: string; title: string; body: string; cta?: { label: string; href: string } };

const STATUS_LABEL: Record<string, string> = {
  Pending: 'Pendiente',
  Confirmed: 'Confirmado',
  InProgress: 'En preparación',
  Shipped: 'En camino',
  Delivered: 'Entregado',
  Cancelled: 'Cancelado',
};

const STATUS_TEXT: Record<string, string> = {
  Confirmed: 'Confirmamos tu pedido. Ya lo tenemos agendado.',
  InProgress: 'Estamos preparando tu pedido.',
  Shipped: 'Tu pedido va en camino.',
  Delivered: 'Tu pedido fue entregado. ¡Que lo disfruten!',
  Cancelled: 'Tu pedido fue cancelado. Si no esperabas este cambio, contáctanos.',
  Pending: 'Tu pedido volvió a quedar pendiente de confirmación.',
};

/** Devolución de un pedido cancelado (la anota el admin según la política). */
function refundHtml(order: { amount_paid?: number; refund_amount?: number }): string {
  const paid = Number(order.amount_paid) || 0;
  const refund = Number(order.refund_amount) || 0;
  if (paid <= 0) return '';
  const text = refund <= 0
    ? `Según nuestra política de cancelación, lo pagado (${clp(paid)}) no tiene devolución.`
    : `Te devolveremos ${clp(refund)}${refund < paid ? ` de los ${clp(paid)} pagados, según nuestra política de cancelación` : ''}. Si pagaste por transferencia, respóndenos por WhatsApp con tus datos bancarios (banco, tipo y número de cuenta, nombre y RUT).`;
  return `<p style="line-height:1.6"><strong>Devolución:</strong> ${esc(text)}</p>`;
}

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const clp = (n: number) => '$' + Math.round(n || 0).toLocaleString('es-CL');
const code = (id: string) => '#' + id.replace(/-/g, '').slice(0, 6).toUpperCase();
const longDate = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');

function layout(m: Mail, brand: string) {
  const cta = m.cta
    ? `<p style="margin:28px 0 8px"><a href="${esc(m.cta.href)}" style="background:#b45309;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${esc(m.cta.label)}</a></p>`
    : '';
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f5f1ea;font-family:Arial,Helvetica,sans-serif;color:#2d2a26">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#2d2a26;color:#fff;padding:18px 28px;font-size:20px;font-weight:700">${esc(brand)}</td></tr>
<tr><td style="padding:28px">
<h1 style="font-size:22px;margin:0 0 16px">${esc(m.title)}</h1>
${m.body}${cta}
</td></tr>
<tr><td style="padding:16px 28px;background:#faf7f2;color:#7a7268;font-size:12px">Recibes este correo porque tienes una cuenta en ${esc(brand)}.</td></tr>
</table></td></tr></table></body></html>`;
}

// WhatsApp de un toque (mismo texto que src/shared/whatsapp.js → reminderMessage).
const waNumber = (phone: string) => {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 9 && d.startsWith('9')) return `56${d}`;
  return d.length >= 8 && d.length <= 15 ? d : null;
};
const waLink = (phone: string, text: string) => {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
};
function reminderText(o: any, site: string) {
  const name = String(o.user_name || '').trim().split(/\s+/)[0];
  const pend = Math.max((o.total || 0) - (o.amount_paid || 0), 0);
  return `${name ? `Hola ${name} 👋` : 'Hola 👋'}\nTe recordamos tu pedido ${code(o.id)} para mañana, ${longDate(o.event_date)} a las ${o.delivery_time}, en ${o.address}.\n${
    pend <= 0 ? 'Tu pedido está pagado completo ✅'
      : (o.amount_paid || 0) < Math.ceil((o.total || 0) / 2) ? `Falta pagar ${clp(Math.ceil((o.total || 0) / 2) - (o.amount_paid || 0))} del abono.`
      : `El saldo de ${clp(pend)} se paga el día de la entrega.`
  }\n¿Todo sigue igual? Si cambió algo, respóndenos por aquí.${site ? `\n\nVer tu pedido: ${site}/orders` : ''}`;
}

const SERVICE_LABEL: Record<string, string> = {
  Breakfast: 'Desayuno', Lunch: 'Almuerzo', Dinner: 'Cena', CoffeeBreak: 'Coffee break', Cocktail: 'Cóctel',
};
const deposit = (total: number) => Math.ceil(total / 2);
const portions = (n: number) => (Number(n) === 0.5 ? '½' : String(Number(n)).replace('.', ','));

function orderTable(order: any) {
  const row = (left: string, right: string, bold = false) =>
    `<tr><td style="padding:6px 0${bold ? ';font-weight:700' : ''}">${left}</td><td align="right" style="padding:6px 0${bold ? ';font-weight:700' : ''}">${right}</td></tr>`;
  let rows = '';
  if (order.menu_name) {
    const items = (order.items || []).map((i: any) => `${portions(i.portions)} × ${esc(i.name)}`).join('<br>');
    rows += row(
      `<strong>${esc(SERVICE_LABEL[order.service_type] || 'Menú')}: ${esc(order.menu_name)}</strong><br><span style="color:#7a7268;font-size:13px">${items}</span>`,
      `${clp(order.price_per_person)} × ${esc(order.people_count)}<br>${clp(order.price_per_person * order.people_count)}`,
    );
    const extras = order.extras || [];
    const serving = extras.find((e: any) => e.category === 'Tableware');
    rows += serving
      ? row(`Cómo se sirve: ${esc(serving.name)} para ${esc(serving.quantity)} personas`, clp(serving.price * serving.quantity))
      : row('Cómo se sirve: solo la comida (platos, cubiertos y vasos los pones tú)', '—');
    const label: Record<string, string> = { Service: 'Garzones', Rental: 'Montaje', Beverages: 'Bebida' };
    for (const e of extras.filter((x: any) => x !== serving)) {
      rows += row(`${label[e.category] || 'Extra'}: ${esc(e.quantity)} × ${esc(e.name)}`, clp(e.price * e.quantity));
    }
  } else {
    for (const i of order.items || []) rows += row(`${esc(i.quantity)} × ${esc(i.name)}`, clp(i.price * i.quantity));
  }
  rows += row('Total', clp(order.total), true);
  const paid = order.amount_paid || 0;
  const pay = order.payment_plan === 'full'
    ? `Pago total: ${clp(order.total)}`
    : `Abono 50%: ${clp(deposit(order.total))} · saldo el día de la entrega: ${clp(order.total - deposit(order.total))}`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eee;border-bottom:1px solid #eee;margin:16px 0;font-size:14px">
${rows}</table>
<p style="font-size:14px;line-height:1.6;margin:0">
<strong>Entrega:</strong> ${esc(longDate(order.event_date))}, ${esc(order.delivery_time)} h<br>
<strong>Dirección:</strong> ${esc(order.address)}<br>
<strong>Personas:</strong> ${esc(order.people_count)}<br>
${order.contact_phone ? `<strong>Teléfono de contacto:</strong> ${esc(order.contact_phone)}<br>` : ''}${order.notes ? `<strong>Indicaciones:</strong> ${esc(order.notes)}<br>` : ''}
<strong>Pago:</strong> ${pay}<br>
<strong>Pagado:</strong> ${clp(paid)} · <strong>Saldo:</strong> ${clp(order.total - paid)}</p>`;
}

/** Cómo pagar: datos de transferencia y/o Mercado Pago (Panel → Pagos). */
async function paymentHowTo(order: any, site: string) {
  const { data: pay } = await db.from('payment_settings').select('*').maybeSingle();
  const due = order.payment_plan === 'full' ? order.total : deposit(order.total);
  const parts: string[] = [];
  if (pay?.mercadopago_enabled) {
    parts.push(`<p style="line-height:1.6;margin:0 0 8px"><strong>Con Mercado Pago:</strong> entra a <a href="${esc(site)}/orders">Mis pedidos</a> y toca “Pagar con Mercado Pago”.</p>`);
  }
  const rows = [
    ['Banco', pay?.bank_name], ['Tipo de cuenta', pay?.account_type], ['N° de cuenta', pay?.account_number],
    ['Titular', pay?.holder_name], ['RUT', pay?.holder_rut], ['Correo', pay?.transfer_email],
  ].filter(([, v]) => v);
  if (rows.length) {
    parts.push(`<p style="line-height:1.6;margin:0 0 4px"><strong>Por transferencia:</strong></p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 8px">${rows
      .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#7a7268">${k}</td><td style="padding:2px 0"><strong>${esc(v)}</strong></td></tr>`)
      .join('')}</table>
<p style="line-height:1.6;margin:0 0 8px;font-size:13px">Indica <strong>${code(order.id)}</strong> en el comentario y después toca “Ya transferí” en Mis pedidos.</p>`);
  }
  if (!parts.length) return '';
  return `<div style="background:#fdf6ec;border:1px solid #f1dcc0;border-radius:10px;padding:14px 16px;margin:16px 0">
<p style="margin:0 0 8px;font-size:16px"><strong>Paga ${clp(due)} para reservar</strong></p>${parts.join('')}</div>`;
}

async function buildMails(kind: string, ref: string, s: Settings): Promise<Mail[]> {
  const site = (s.site_url || '').replace(/\/$/, '');
  const admins = (s.admin_emails || '').split(',').map((x) => x.trim()).filter(Boolean);

  if (kind === 'test') {
    return admins.map((to) => ({
      to,
      subject: 'Prueba de correo de Catering Apps',
      title: 'Los correos funcionan',
      body: '<p style="line-height:1.6">Este es un correo de prueba. Si lo ves, la app ya puede enviar bienvenidas y avisos de pedidos.</p>',
      cta: site ? { label: 'Abrir la app', href: site } : undefined,
    }));
  }

  if (kind === 'welcome') {
    const { data, error } = await db.auth.admin.getUserById(ref);
    if (error || !data.user?.email) throw new Error('usuario no encontrado');
    const name = (data.user.user_metadata?.name || '').split(' ')[0];
    return [{
      to: data.user.email,
      subject: `¡Bienvenido/a a ${s.mail_from_name || 'Catering Apps'}!`,
      title: name ? `¡Hola, ${name}!` : '¡Hola!',
      body: `<p style="line-height:1.6">Tu cuenta quedó lista. Ya puedes armar tu pedido, elegir fecha y hora de entrega y seguir su estado en línea.</p>`,
      cta: site ? { label: 'Ver el menú', href: `${site}/products` } : undefined,
    }];
  }

  if (kind === 'admin_day') {
    // Resumen para el admin de los servicios de un día, con el recordatorio por WhatsApp listo para enviar.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ref)) throw new Error('fecha inválida');
    const { data: orders, error } = await db.from('orders').select('*').eq('event_date', ref)
      .not('status', 'in', '("Cancelled","Delivered")').order('delivery_time');
    if (error) throw new Error('no se pudieron leer los pedidos');
    if (!orders?.length) return [];
    const items = orders.map((o: any) => {
      const wa = waLink(o.contact_phone, reminderText(o, site));
      const pend = Math.max((o.total || 0) - (o.amount_paid || 0), 0);
      return `<li style="margin:0 0 14px;line-height:1.5"><strong>${esc(o.delivery_time)} · ${code(o.id)} · ${esc(o.user_name || o.user_email)}</strong><br>
${esc(o.people_count)} personas · ${esc(o.address)}<br>
${o.contact_phone ? `Tel: ${esc(o.contact_phone)}` : 'Sin teléfono'} · ${pend > 0 ? `Por cobrar: ${clp(pend)}` : 'Pagado'}<br>
${wa ? `<a href="${esc(wa)}" style="color:#15803d;font-weight:700">Enviar recordatorio por WhatsApp</a>` : ''}</li>`;
    }).join('');
    return admins.map((to) => ({
      to,
      subject: `Mañana: ${orders.length} ${orders.length === 1 ? 'servicio' : 'servicios'} · ${longDate(ref)}`,
      title: `Servicios de mañana (${longDate(ref)})`,
      body: `<p style="line-height:1.6">A cada cliente ya le llegó el recordatorio por correo. Toca "Enviar recordatorio por WhatsApp" para mandárselo también por ahí.</p><ul style="padding-left:18px;font-size:14px">${items}</ul>`,
      cta: site ? { label: 'Abrir la agenda', href: `${site}/admin` } : undefined,
    }));
  }

  const [orderId, status] = ref.split(':');
  const { data: order, error } = await db.from('orders').select('*').eq('id', orderId).single();
  if (error || !order) throw new Error('pedido no encontrado');

  if (kind === 'order_created') {
    const mails: Mail[] = [{
      to: order.user_email,
      subject: `Recibimos tu pedido ${code(order.id)}`,
      title: '¡Gracias por tu pedido!',
      body: `<p style="line-height:1.6">Recibimos tu pedido <strong>${code(order.id)}</strong>. Para reservarlo, ${
        order.payment_plan === 'full' ? 'el pago total' : 'el abono del 50%'
      } es de <strong>${clp(order.payment_plan === 'full' ? order.total : deposit(order.total))}</strong>${order.payment_plan === 'full' ? '' : '; el resto se paga el día de la entrega'}. Al recibir tu pago confirmamos el pedido y te avisamos por correo cada cambio de estado.</p>${await paymentHowTo(order, site)}${orderTable(order)}`,
      cta: site ? { label: 'Ver mis pedidos', href: `${site}/orders` } : undefined,
    }];
    for (const to of admins) {
      mails.push({
        to,
        subject: `Nuevo pedido ${code(order.id)} · ${clp(order.total)}`,
        title: `Nuevo pedido ${code(order.id)}`,
        body: `<p style="line-height:1.6"><strong>Cliente:</strong> ${esc(order.user_name || '')} (${esc(order.user_email)})</p>${orderTable(order)}`,
        cta: site ? { label: 'Abrir el panel', href: `${site}/admin` } : undefined,
      });
    }
    return mails;
  }

  if (kind === 'order_status') {
    // Si el estado volvió a cambiar antes de enviar, avisamos solo el último.
    if (order.status !== status) return [];
    return [{
      to: order.user_email,
      subject: `Tu pedido ${code(order.id)}: ${STATUS_LABEL[status] || status}`,
      title: `Pedido ${code(order.id)}: ${STATUS_LABEL[status] || status}`,
      body: `<p style="line-height:1.6">${esc(STATUS_TEXT[status] || 'El estado de tu pedido cambió.')}</p>${
        status === 'Cancelled' ? refundHtml(order) : ''
      }${orderTable(order)}`,
      cta: site ? { label: 'Ver mis pedidos', href: `${site}/orders` } : undefined,
    }];
  }

  if (kind === 'payment') {
    const paid = Number(status);
    // Si el monto cambió de nuevo antes de enviar, avisamos solo el último.
    if (order.amount_paid !== paid) return [];
    const done = paid >= order.total;
    return [{
      to: order.user_email,
      subject: `Recibimos tu pago · pedido ${code(order.id)}`,
      title: done ? '¡Pedido pagado!' : 'Recibimos tu abono',
      body: `<p style="line-height:1.6">Registramos un pago en tu pedido <strong>${code(order.id)}</strong>. ${
        done ? 'Ya está pagado por completo.' : `Llevas ${clp(paid)} pagados; el saldo de ${clp(order.total - paid)} se paga el día de la entrega.`
      }</p>${orderTable(order)}`,
      cta: site ? { label: 'Ver mis pedidos', href: `${site}/orders` } : undefined,
    }];
  }

  if (kind === 'transfer_reported') {
    // Si ya se registró el pago antes de enviar, no hace falta avisar.
    if (!order.transfer_reported_at) return [];
    return admins.map((to) => ({
      to,
      subject: `Transferencia informada · pedido ${code(order.id)}`,
      title: 'Un cliente informó una transferencia',
      body: `<p style="line-height:1.6"><strong>${esc(order.user_name || '')}</strong> (${esc(order.user_email)}) avisó que transfirió para el pedido <strong>${code(order.id)}</strong>. Revisa tu cuenta y, si llegó, regístralo en el panel (Pedidos → Registrar abono o pago).</p>${orderTable(order)}`,
      cta: site ? { label: 'Abrir el panel', href: `${site}/admin` } : undefined,
    }));
  }

  if (kind === 'reminder') {
    // ref = "<pedido>:<fecha>": si la fecha cambió o el pedido se canceló, no se recuerda.
    if (order.event_date !== status || ['Cancelled', 'Delivered'].includes(order.status)) return [];
    const pend = Math.max((order.total || 0) - (order.amount_paid || 0), 0);
    return [{
      to: order.user_email,
      subject: `Mañana llega tu pedido ${code(order.id)}`,
      title: '¡Mañana es tu evento!',
      body: `<p style="line-height:1.6">Te recordamos tu pedido <strong>${code(order.id)}</strong> para mañana, <strong>${esc(longDate(order.event_date))}</strong>, a las <strong>${esc(order.delivery_time)}</strong> en <strong>${esc(order.address)}</strong>.</p>
<p style="line-height:1.6">${pend <= 0 ? 'Tu pedido está pagado completo.'
      : (order.amount_paid || 0) < deposit(order.total) ? `Falta pagar <strong>${clp(deposit(order.total) - (order.amount_paid || 0))}</strong> del abono.`
      : `El saldo de <strong>${clp(pend)}</strong> se paga el día de la entrega.`} Si cambió algo, respóndenos o escríbenos por WhatsApp.</p>${orderTable(order)}`,
      cta: site ? { label: 'Ver mi pedido', href: `${site}/orders` } : undefined,
    }];
  }

  throw new Error(`tipo desconocido: ${kind}`);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const { data: rows } = await db.from('app_settings').select('key, value');
  const s: Settings = Object.fromEntries((rows || []).map((r: any) => [r.key, r.value]));
  if (!s.notify_secret || req.headers.get('x-notify-secret') !== s.notify_secret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const { kind, ref } = await req.json().catch(() => ({}));
  if (typeof kind !== 'string' || typeof ref !== 'string') return new Response('Bad request', { status: 400 });

  // Un solo envío por (kind, ref): si ya está registrado, no se repite.
  const { data: log } = await db.from('notification_log')
    .upsert({ kind, ref }, { onConflict: 'kind,ref', ignoreDuplicates: true })
    .select('id').maybeSingle();
  if (!log) return Response.json({ skipped: 'ya enviado' });

  try {
    let pass = Deno.env.get('SMTP_PASS');
    if (!pass) pass = (await db.rpc('get_smtp_pass')).data ?? undefined;
    if (!pass) throw new Error('falta la contraseña SMTP (secreto SMTP_PASS o smtp_pass en Vault)');
    if (!s.smtp_user) throw new Error('falta smtp_user en app_settings');
    const port = Number(s.smtp_port || 465);
    const transport = nodemailer.createTransport({
      host: s.smtp_host || 'smtp.zoho.com',
      port,
      secure: port === 465,
      auth: { user: s.smtp_user, pass },
    });
    const brand = s.mail_from_name || 'Catering Apps';
    const mails = await buildMails(kind, ref, s);
    for (const m of mails) {
      await transport.sendMail({
        from: `"${brand}" <${s.smtp_user}>`,
        to: m.to,
        subject: m.subject,
        html: layout(m, brand),
      });
    }
    await db.from('notification_log').update({ sent_at: new Date().toISOString(), error: null }).eq('id', log.id);
    return Response.json({ sent: mails.length });
  } catch (e) {
    const msg = String((e as Error)?.message || e).slice(0, 500);
    await db.from('notification_log').update({ error: msg }).eq('id', log.id);
    console.error(`notify ${kind} ${ref}: ${msg}`);
    return Response.json({ error: msg }, { status: 500 });
  }
});
