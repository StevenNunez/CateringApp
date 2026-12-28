
import { useState, useEffect, useContext, useCallback, useRef } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { ShoppingBag, Calendar, Clock, MapPin, Users, Wallet, MessageCircle } from 'lucide-react';
import { waLink, BUSINESS_WHATSAPP, customerQuestion, cancelRequestMessage } from '../shared/whatsapp';
import { canRequestCancel, refundSentence } from '../shared/cancellation';
import { useCancellationPolicy } from '../components/CancellationPolicy';
import { getStatusText } from '../constants/orderStatus';
import { listOrders, isAuthError, getPaymentSettings, confirmMercadoPago } from '../api/backend';
import PayOptions from '../components/PayOptions';
import { hasBankData } from '../shared/payments';
import ProductImage from '../components/ProductImage';
import { formatPrice, formatLongDate, orderCode, sortByCreatedAtDesc } from '../utils/format';
import OrderProgress from '../components/OrderProgress';
import MenuItemsList from '../components/MenuItemsList';
import { serviceLabel, paymentSummary, DEPOSIT_PERCENT } from '../shared/pricing';
import ServingLine from '../components/ServingLine';

const PAYMENT_STYLE = {
  paid: 'bg-success-soft border-success/30 text-success',
  deposit: 'bg-info-soft border-info/30 text-info',
  partial: 'bg-warning-soft border-warning/30 text-warning',
  unpaid: 'bg-warning-soft border-warning/30 text-warning',
};

/** Estado de pago de un pedido: abono, saldo o pagado. */
export function PaymentBox({ order, settings, onPaid }) {
  const p = paymentSummary(order);
  const dueNow = order.paymentPlan === 'full' ? p.total : p.deposit;
  return (
    <div className={`rounded-lg border p-3 text-sm ${PAYMENT_STYLE[p.state]}`} aria-label="Pago">
      <p className="flex items-center gap-2 font-semibold">
        <Wallet className="w-4 h-4" /> {p.label}
      </p>
      <dl className="mt-1 grid grid-cols-2 gap-x-2">
        <dt>Total</dt>
        <dd className="text-right">{formatPrice(p.total)}</dd>
        <dt>Pagado</dt>
        <dd className="text-right">{formatPrice(p.paid)}</dd>
        <dt className="font-semibold">Saldo</dt>
        <dd className="text-right font-semibold">{formatPrice(p.balance)}</dd>
      </dl>
      <PayOptions order={order} settings={settings} onPaid={onPaid} />
      {p.state === 'unpaid' && settings && !settings.mercadopagoEnabled && !hasBankData(settings) && order.status !== 'Cancelled' && (
        <p className="mt-2 text-xs">
          Para reservar, {order.paymentPlan === 'full' ? 'el pago total' : `el abono del ${DEPOSIT_PERCENT}%`} es de{' '}
          <strong>{formatPrice(dueNow)}</strong>. Estamos activando los medios de pago: los datos para pagar aparecerán aquí
          mismo apenas estén listos.
        </p>
      )}
    </div>
  );
}

/** Cancelar: cuánto se devuelve hoy y pedirlo por WhatsApp; o el estado de la devolución. */
function CancelInfo({ order, policy }) {
  if (order.status === 'Cancelled') {
    if (!(order.amountPaid > 0)) return null;
    const text = order.refundedAt
      ? `Te devolvimos ${formatPrice(order.refundAmount)}.`
      : order.refundAmount > 0
        ? `Te devolveremos ${formatPrice(order.refundAmount)} de lo pagado. Si pagaste por transferencia, envíanos tus datos bancarios por WhatsApp.`
        : 'Según la política de cancelación, lo pagado no tiene devolución.';
    return (
      <p className="mt-3 notice-info text-sm" role="status">
        <strong>Devolución:</strong> {text}
      </p>
    );
  }
  if (!canRequestCancel(order) || !policy) return null;
  return (
    <details className="mt-1 text-sm">
      <summary className="cursor-pointer text-muted min-h-[2.75rem] flex items-center">¿Necesitas cancelar?</summary>
      <div className="mt-1 space-y-2">
        <p>{refundSentence(order, policy)}</p>
        <p className="text-muted">
          Revisa la <Link to="/contact#cancelaciones" className="link">política de cancelación</Link>. Si prefieres cambiar la
          fecha, escríbenos y vemos si hay disponibilidad.
        </p>
        <a
          href={waLink(BUSINESS_WHATSAPP, cancelRequestMessage(order))}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary btn-sm"
        >
          <MessageCircle className="w-4 h-4" aria-hidden="true" /> Pedir cancelación por WhatsApp
        </a>
      </div>
    </details>
  );
}

function Orders() {
  const { user, loading: authLoading } = useContext(AuthContext);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [paySettings, setPaySettings] = useState(null);
  const policy = useCancellationPolicy();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const reload = useCallback(async () => {
    try {
      setOrders(sortByCreatedAtDesc(await listOrders()));
    } catch (err) {
      toast.error('Error al cargar los pedidos: ' + err.message);
    }
  }, []);

  // Vuelta desde Mercado Pago: ?pago=ok|pendiente|error&payment_id=...
  useEffect(() => {
    const result = params.get('pago');
    if (!result || authLoading || !user) return;
    const paymentId = params.get('payment_id');
    setParams({}, { replace: true });
    if (result === 'error') {
      toast.error('El pago no se completó. Puedes intentarlo de nuevo.');
      return;
    }
    if (result === 'pendiente') {
      toast.info('Tu pago quedó pendiente en Mercado Pago. Te avisaremos por correo cuando se apruebe.');
      return;
    }
    (async () => {
      try {
        if (paymentId && /^\d+$/.test(paymentId)) await confirmMercadoPago(paymentId);
        toast.success('¡Pago recibido! Gracias.');
      } catch {
        toast.info('Estamos confirmando tu pago; puede tardar unos minutos.');
      }
      reload();
    })();
  }, [params, setParams, authLoading, user, reload]);

  useEffect(() => {
    if (!user || user.role === 'admin') return;
    getPaymentSettings().then(setPaySettings, () => setPaySettings(null));
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      toast.error('Por favor, inicia sesión para ver tus pedidos.');
      navigate('/login');
      return;
    }
    if (user.role === 'admin') {
      toast.error('Los administradores deben ver los pedidos en el panel de administración.');
      navigate('/admin');
      return;
    }

    const fetchOrders = async () => {
      setLoading(true);
      setError(null);
      try {
        setOrders(sortByCreatedAtDesc(await listOrders()));
      } catch (err) {
        console.error('Error fetching orders:', err);
        if (isAuthError(err)) {
          toast.info('Sesión expirada, por favor inicia sesión nuevamente.');
          navigate('/login');
          return;
        }
        setError('Error al cargar los pedidos: ' + err.message);
        toast.error('Error al cargar los pedidos: ' + err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchOrders();
  }, [user, authLoading, navigate]);

  // En vivo: revisa cada 30 s (con la pestaña visible) y al volver a la app; avisa si cambió un estado o un pago.
  const seen = useRef(null);
  useEffect(() => {
    if (!orders.length) return;
    const prev = seen.current;
    if (prev) {
      for (const o of orders) {
        const before = prev.get(o.id);
        if (!before) continue;
        if (before.status !== o.status) {
          toast.info(`Tu pedido ${orderCode(o.id)} ahora está: ${getStatusText(o.status)}`, { autoClose: 8000 });
        } else if ((o.amountPaid || 0) > before.paid) {
          toast.success(`Registramos tu pago del pedido ${orderCode(o.id)}. ¡Gracias!`, { autoClose: 8000 });
        }
      }
    }
    seen.current = new Map(orders.map((o) => [o.id, { status: o.status, paid: o.amountPaid || 0 }]));
  }, [orders]);

  useEffect(() => {
    if (authLoading || !user || user.role === 'admin') return;
    const refresh = () => {
      if (document.visibilityState === 'visible') listOrders().then((list) => setOrders(sortByCreatedAtDesc(list)), () => {});
    };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [user, authLoading]);

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center text-muted animate-pulse">
          <ShoppingBag className="w-12 h-12 mx-auto mb-4" />
          <p className="text-lg font-semibold">Cargando tu cuenta…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-6xl px-4 py-10 sm:py-14">
      <h1 className="title-page text-center mb-8 sm:mb-10">Mis pedidos</h1>
      {error && (
        <div
          className="notice-danger mb-8 text-center animate-fade-in"
          role="alert"
          aria-live="assertive"
        >
          {error}
        </div>
      )}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {Array.from({ length: 3 }).map((_, index) => (
            <div
              key={index}
              className="card p-6 animate-pulse"
            >
              <div className="h-6 w-1/3 bg-secondary rounded mb-4"></div>
              <div className="h-4 w-2/3 bg-secondary rounded mb-2"></div>
              <div className="h-4 w-1/2 bg-secondary rounded mb-2"></div>
              <div className="h-4 w-3/4 bg-secondary rounded mb-6"></div>
              <div className="flex items-center gap-2">
                <div className="w-12 h-12 bg-secondary rounded-lg"></div>
                <div className="flex-1">
                  <div className="h-4 w-1/2 bg-secondary rounded mb-1"></div>
                  <div className="h-3 w-1/3 bg-secondary rounded"></div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-in">
          <ShoppingBag className="w-16 h-16 text-muted mb-4" />
          <p className="title-section mb-2">
            No tienes pedidos
          </p>
          <p className="text-muted mb-6">
            Elige un menú y haz tu primer pedido.
          </p>
          <Link
            to="/products"
            className="btn-primary"
          >
            Ver menús
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start animate-fade-in">
          {orders.map((order) => (
            <div
              key={order.id}
              className="relative card p-5 sm:p-6"
              role="region"
              aria-label={`Pedido ${orderCode(order.id)}`}
            >
              <h2 className="title-card text-xl">Pedido {orderCode(order.id)}</h2>
              <p className="text-xs text-muted mb-4">Hecho el {formatLongDate(order.createdAt)}</p>
              <div className="mb-5">
                <OrderProgress status={order.status} />
              </div>
              <div className="space-y-2 mb-6">
                <p className="flex items-center gap-2 text-muted">
                  <Calendar className="w-5 h-5" />
                  <span className="first-letter:uppercase">{formatLongDate(order.eventDate)}</span>
                </p>
                <p className="flex items-center gap-2 text-muted">
                  <Clock className="w-5 h-5" />
                  Entrega a las {order.deliveryTime || '—'}
                </p>
                <p className="flex items-start gap-2 text-muted break-words">
                  <MapPin className="w-5 h-5 shrink-0" />
                  {order.address || 'Sin dirección'}
                </p>
                <p className="flex items-center gap-2 text-muted">
                  <Users className="w-5 h-5" />
                  {order.peopleCount ? `${order.peopleCount} personas` : '—'}
                </p>
              </div>
              {order.menuName ? (
                <div className="mb-4">
                  <p className="eyebrow">{serviceLabel(order.serviceType)}</p>
                  <p className="font-semibold">
                    {order.menuName}
                    {order.pricePerPerson ? (
                      <span className="font-normal text-muted"> · {formatPrice(order.pricePerPerson)} por persona</span>
                    ) : null}
                  </p>
                  <MenuItemsList items={order.items || []} className="mt-1" />
                </div>
              ) : (
                Array.isArray(order.items) &&
                order.items.length > 0 && (
                  <ul className="mb-4 space-y-2">
                    {order.items.map((item, i) => (
                      <li key={item.productId || i} className="flex items-center gap-3">
                        <ProductImage src={item.imageUrl} size="48x48" alt={item.name || 'Producto'} className="w-10 h-10 rounded-lg object-cover" />
                        <span className="text-sm">
                          {item.name} · {formatPrice(item.price)} × {item.quantity || 1}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              )}
              {order.menuName && <ServingLine order={order} />}
              {order.extras?.length > 0 && (
                <div className="mb-4">
                  <p className="text-sm font-semibold mb-1">Extras</p>
                  <ul className="space-y-1 text-sm">
                    {order.extras.map((e) => (
                      <li key={e.productId} className="flex justify-between gap-2">
                        <span>
                          {e.quantity} × {e.name}
                        </span>
                        <span className="text-muted">{formatPrice(e.price * e.quantity)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <PaymentBox order={order} settings={paySettings} onPaid={reload} />
              <a
                href={waLink(BUSINESS_WHATSAPP, customerQuestion(order))}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 link text-sm inline-flex items-center gap-1 min-h-[2.75rem]"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" /> ¿Dudas con este pedido? Escríbenos por WhatsApp
              </a>
              <CancelInfo order={order} policy={policy} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default Orders;