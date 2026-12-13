// Edge Function "payments": cobros con Mercado Pago (Checkout Pro).
//
// Desde la app (con la sesión del cliente):
//   { op: 'checkout', orderId, mode: 'due' | 'all' } → { url } del pago en Mercado Pago.
//   { op: 'confirm', paymentId }                     → revisa el pago al volver del checkout.
// Desde Mercado Pago (aviso de pago):  POST ...?source=mp
//
// La app nunca dice cuánto cobrar ni si un pago se aprobó: el monto lo calcula
// la base (prepare_online_payment) y cada pago se vuelve a consultar en la API
// de Mercado Pago con nuestra clave antes de registrarlo (record_online_payment).
//
// Secretos de la función (Supabase → Edge Functions → Secrets), nunca en el repo:
//   MP_ACCESS_TOKEN     Access Token de la aplicación de Mercado Pago (obligatorio).
//   MP_WEBHOOK_SECRET   Clave secreta de Webhooks (opcional: valida la firma del aviso).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const MP_API = 'https://api.mercadopago.com';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const code = (id: string) => '#' + id.replace(/-/g, '').slice(0, 6).toUpperCase();

class UserError extends Error {}

function token() {
  const t = Deno.env.get('MP_ACCESS_TOKEN');
  if (!t) throw new UserError('El pago con Mercado Pago aún no está configurado');
  return t;
}

async function mp(path: string, init: RequestInit = {}) {
  const res = await fetch(MP_API + path, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Mercado Pago ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

async function currentUser(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data, error } = jwt ? await db.auth.getUser(jwt) : { data: null, error: true };
  if (error || !data?.user) throw new UserError('Inicia sesión para pagar');
  return data.user;
}

async function siteUrl() {
  const { data } = await db.from('app_settings').select('value').eq('key', 'site_url').maybeSingle();
  return (data?.value || '').replace(/\/$/, '');
}

/** Consulta el pago en Mercado Pago y, si está aprobado, lo suma al pedido (una sola vez). */
async function processPayment(paymentId: string, onlyUserId?: string) {
  const p = await mp(`/v1/payments/${encodeURIComponent(paymentId)}`);
  const orderId = String(p.external_reference || '');
  // Pagos de la cuenta que no son de un pedido de la app: se ignoran.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
    if (onlyUserId) throw new UserError('Pago no encontrado');
    return { status: p.status, recorded: false, ignored: true };
  }
  if (onlyUserId) {
    const { data: order } = await db.from('orders').select('user_id').eq('id', orderId).maybeSingle();
    if (!order || order.user_id !== onlyUserId) throw new UserError('Pago no encontrado');
  }
  if (p.status !== 'approved') return { status: p.status, recorded: false };
  if (p.currency_id !== 'CLP') throw new Error(`moneda inesperada ${p.currency_id} en el pago ${p.id}`);
  const { data, error } = await db.rpc('record_online_payment', {
    p_order_id: orderId,
    p_provider: 'mercadopago',
    p_external_id: String(p.id),
    p_amount: Math.round(Number(p.transaction_amount)),
  });
  if (error) {
    if (/Pedido no encontrado/.test(error.message)) return { status: p.status, recorded: false, ignored: true };
    throw new Error(error.message);
  }
  return { status: p.status, ...data };
}

async function hmacHex(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Firma x-signature de los Webhooks de Mercado Pago (si hay MP_WEBHOOK_SECRET). */
async function validSignature(req: Request, dataId: string) {
  const secret = Deno.env.get('MP_WEBHOOK_SECRET');
  if (!secret) return true; // igual se verifica el pago consultando la API
  const parts = Object.fromEntries(
    (req.headers.get('x-signature') || '').split(',').map((kv) => kv.trim().split('=') as [string, string]),
  );
  if (!parts.ts || !parts.v1) return false;
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  const manifest = `id:${id};request-id:${req.headers.get('x-request-id') || ''};ts:${parts.ts};`;
  return (await hmacHex(secret, manifest)) === parts.v1;
}

async function webhook(req: Request, url: URL) {
  const body = await req.json().catch(() => ({}));
  const type = body?.type || url.searchParams.get('type') || url.searchParams.get('topic');
  const dataId = String(body?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id') || '');
  if (type !== 'payment' || !dataId) return json({ ignored: true });
  if (!(await validSignature(req, url.searchParams.get('data.id') || dataId))) {
    return json({ error: 'firma inválida' }, 401);
  }
  const result = await processPayment(dataId);
  console.log(`webhook pago ${dataId}: ${JSON.stringify(result)}`);
  return json(result);
}

async function checkout(req: Request, input: { orderId?: string; mode?: string }) {
  const user = await currentUser(req);
  const { data: info, error } = await db.rpc('prepare_online_payment', {
    p_order_id: input.orderId,
    p_user_id: user.id,
    p_mode: input.mode || 'due',
  });
  if (error) throw new UserError(error.message);
  const site = await siteUrl();
  const back = (state: string) => `${site}/orders?pago=${state}&pedido=${info.orderId}`;
  const label = info.amount + info.paid >= info.total ? 'saldo total' : 'abono';
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      items: [{
        id: info.orderId,
        title: `Catering ${code(info.orderId)}${info.menuName ? ' · ' + info.menuName : ''} (${label})`,
        quantity: 1,
        unit_price: info.amount,
        currency_id: 'CLP',
      }],
      payer: { email: info.email || user.email },
      external_reference: info.orderId,
      notification_url: `${SUPABASE_URL}/functions/v1/payments?source=mp`,
      back_urls: site ? { success: back('ok'), pending: back('pendiente'), failure: back('error') } : undefined,
      auto_return: site ? 'approved' : undefined,
    }),
  });
  const sandbox = token().startsWith('TEST-');
  return json({ url: sandbox ? pref.sandbox_init_point || pref.init_point : pref.init_point, amount: info.amount });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const url = new URL(req.url);
  try {
    if (url.searchParams.get('source') === 'mp') return await webhook(req, url);
    const input = await req.json().catch(() => ({}));
    if (input.op === 'checkout') return await checkout(req, input);
    if (input.op === 'confirm') {
      const user = await currentUser(req);
      if (!/^\d+$/.test(String(input.paymentId || ''))) throw new UserError('Pago no encontrado');
      return json(await processPayment(String(input.paymentId), user.id));
    }
    return json({ error: 'Operación desconocida' }, 400);
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (e instanceof UserError) return json({ error: msg }, 400);
    console.error(`payments: ${msg}`);
    return json({ error: 'No se pudo procesar el pago. Intenta de nuevo.' }, 500);
  }
});
