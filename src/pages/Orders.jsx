
import { useState, useEffect, useContext, useCallback } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { ShoppingBag, Calendar, Clock, MapPin, Users, Wallet, UserCheck } from 'lucide-react';
import { listOrders, isAuthError, getPaymentSettings, confirmMercadoPago } from '../api/backend';
import PayOptions from '../components/PayOptions';
import ProductImage from '../components/ProductImage';
import { formatPrice, formatLongDate, orderCode, sortByCreatedAtDesc } from '../utils/format';
import OrderProgress from '../components/OrderProgress';
import MenuItemsList from '../components/MenuItemsList';
import { serviceLabel, paymentSummary, DEPOSIT_PERCENT } from '../shared/pricing';

const PAYMENT_STYLE = {
  paid: 'bg-green-50 border-green-200 text-green-800',
  deposit: 'bg-blue-50 border-blue-200 text-blue-800',
  partial: 'bg-amber-50 border-amber-200 text-amber-800',
  unpaid: 'bg-amber-50 border-amber-200 text-amber-800',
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
      {p.state === 'unpaid' && !settings?.mercadopagoEnabled && !settings?.bankName && (
        <p className="mt-2 text-xs">
          Para reservar, {order.paymentPlan === 'full' ? 'el pago total' : `el abono del ${DEPOSIT_PERCENT}%`} es de{' '}
          <strong>{formatPrice(dueNow)}</strong>. Te contactaremos para coordinarlo.
        </p>
      )}
    </div>
  );
}

function Orders() {
  const { user, loading: authLoading } = useContext(AuthContext);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [paySettings, setPaySettings] = useState(null);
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

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background dark:bg-dark-background">
        <div className="text-center text-muted dark:text-dark-muted animate-pulse">
          <ShoppingBag className="w-12 h-12 mx-auto mb-4" />
          <p className="text-lg font-semibold">Verificando autenticación...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-16 font-sans bg-background text-foreground dark:bg-dark-background dark:text-dark-foreground">
      <h2 className="text-4xl font-headline font-bold text-center mb-12">Mis Pedidos</h2>
      {error && (
        <div
          className="mb-8 p-4 bg-red-100 dark:bg-red-900/50 text-red-500 dark:text-red-400 rounded-lg text-center animate-fade-in"
          role="alert"
          aria-live="assertive"
        >
          {error}
        </div>
      )}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, index) => (
            <div
              key={index}
              className="bg-background dark:bg-dark-background rounded-lg shadow-md p-6 animate-pulse"
            >
              <div className="h-6 w-1/3 bg-secondary dark:bg-dark-secondary rounded mb-4"></div>
              <div className="h-4 w-2/3 bg-secondary dark:bg-dark-secondary rounded mb-2"></div>
              <div className="h-4 w-1/2 bg-secondary dark:bg-dark-secondary rounded mb-2"></div>
              <div className="h-4 w-3/4 bg-secondary dark:bg-dark-secondary rounded mb-6"></div>
              <div className="flex items-center gap-2">
                <div className="w-12 h-12 bg-secondary dark:bg-dark-secondary rounded-lg"></div>
                <div className="flex-1">
                  <div className="h-4 w-1/2 bg-secondary dark:bg-dark-secondary rounded mb-1"></div>
                  <div className="h-3 w-1/3 bg-secondary dark:bg-dark-secondary rounded"></div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-in">
          <ShoppingBag className="w-16 h-16 text-muted dark:text-dark-muted mb-4" />
          <p className="text-2xl font-headline font-semibold text-foreground dark:text-dark-foreground mb-2">
            No tienes pedidos
          </p>
          <p className="text-muted dark:text-dark-muted mb-6">
            Elige un menú y haz tu primer pedido.
          </p>
          <Link
            to="/products"
            className="px-6 py-3 bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-shadow duration-300 shadow-md"
          >
            Ver menús
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in">
          {orders.map((order) => (
            <div
              key={order.id}
              className="relative bg-background dark:bg-dark-background rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-300"
              role="region"
              aria-label={`Pedido ${orderCode(order.id)}`}
            >
              <h3 className="text-xl font-headline font-bold">Pedido {orderCode(order.id)}</h3>
              <p className="text-xs text-muted mb-4">Hecho el {formatLongDate(order.createdAt)}</p>
              <div className="mb-5">
                <OrderProgress status={order.status} />
              </div>
              <div className="space-y-2 mb-6">
                <p className="flex items-center gap-2 text-muted dark:text-dark-muted">
                  <Calendar className="w-5 h-5" />
                  <span className="first-letter:uppercase">{formatLongDate(order.eventDate)}</span>
                </p>
                <p className="flex items-center gap-2 text-muted dark:text-dark-muted">
                  <Clock className="w-5 h-5" />
                  Entrega a las {order.deliveryTime || '—'}
                </p>
                <p className="flex items-start gap-2 text-muted dark:text-dark-muted break-words">
                  <MapPin className="w-5 h-5 shrink-0" />
                  {order.address || 'Sin dirección'}
                </p>
                <p className="flex items-center gap-2 text-muted dark:text-dark-muted">
                  <Users className="w-5 h-5" />
                  {order.peopleCount ? `${order.peopleCount} personas` : '—'}
                </p>
                {order.waiters > 0 && (
                  <p className="flex items-center gap-2 text-muted dark:text-dark-muted">
                    <UserCheck className="w-5 h-5" />
                    {order.waiters} {order.waiters === 1 ? 'garzón' : 'garzones'} · {formatPrice(order.waiters * order.waiterPrice)}
                  </p>
                )}
              </div>
              {order.menuName ? (
                <div className="mb-4">
                  <p className="text-xs uppercase tracking-wide text-muted">{serviceLabel(order.serviceType)}</p>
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default Orders;