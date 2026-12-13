import { useState, useEffect, useContext, useRef, useMemo } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { ShoppingCart, Minus, Plus, X, Calendar, Clock, MapPin, Users, ChevronDown, Trash2 } from 'lucide-react';
import { listMenus, listProducts, getAvailableTimes, placeOrder, isAuthError } from '../api/backend';
import { formatPrice, parseLocalDate, toLocalDateString } from '../utils/format';
import { readCart, writeCart, clearCart } from '../utils/cart';
import { menuPricePerPerson, serviceLabel, depositAmount, DEPOSIT_PERCENT } from '../shared/pricing';
import { categoryLabel } from '../constants/categories';
import MenuItemsList from './MenuItemsList';

const inputClass = (invalid) =>
  `pl-10 p-3 border rounded-lg bg-background text-foreground focus:ring-2 focus:ring-primary w-full transition ${
    invalid ? 'border-red-500' : 'border-secondary'
  }`;

/** Orden de los extras: primero lo que más se agrega (bebidas), después el resto. */
const EXTRA_ORDER = ['Beverages', 'Desserts', 'Breakfast', 'Lunch', 'Dinner', 'Combos'];
const extraRank = (c) => {
  const i = EXTRA_ORDER.indexOf(c);
  return i < 0 ? EXTRA_ORDER.length : i;
};

function CartModal({ isOpen, onClose }) {
  const { user, loading: authLoading } = useContext(AuthContext);
  const [cart, setCart] = useState(() => readCart());
  const [menus, setMenus] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingTimes, setLoadingTimes] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [eventDate, setEventDate] = useState('');
  const [deliveryTime, setDeliveryTime] = useState('');
  const [address, setAddress] = useState('');
  const [paymentPlan, setPaymentPlan] = useState('deposit');
  const [availableTimes, setAvailableTimes] = useState([]);
  const [showExtras, setShowExtras] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const navigate = useNavigate();
  const closeRef = useRef(null);

  const handleApiError = (prefix, error) => {
    console.error(prefix, error);
    if (isAuthError(error)) {
      toast.info('Sesión expirada, por favor inicia sesión nuevamente.');
      onClose();
      navigate('/login');
      return;
    }
    toast.error(`${prefix}: ${error.message}`);
  };

  useEffect(() => {
    if (isOpen) closeRef.current?.focus();
  }, [isOpen, loading]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // El pedido en armado puede cambiar desde la página de menús.
  useEffect(() => {
    const sync = () => setCart(readCart());
    window.addEventListener('cartUpdated', sync);
    return () => window.removeEventListener('cartUpdated', sync);
  }, []);

  useEffect(() => {
    if (!isOpen || !user || user.role === 'admin') return;
    setCart(readCart());
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [m, p] = await Promise.all([listMenus(), listProducts()]);
        if (cancelled) return;
        setMenus(m);
        setProducts(p);
      } catch (error) {
        if (!cancelled) handleApiError('Error al cargar tu pedido', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!eventDate || !user || user.role === 'admin' || !parseLocalDate(eventDate)) {
        setAvailableTimes([]);
        setDeliveryTime('');
        return;
      }
      setLoadingTimes(true);
      try {
        const times = await getAvailableTimes(eventDate);
        if (cancelled) return;
        setAvailableTimes(times);
        setDeliveryTime(times[0] || '');
      } catch (error) {
        if (cancelled) return;
        handleApiError('Error al cargar horarios', error);
        setAvailableTimes([]);
        setDeliveryTime('');
      } finally {
        if (!cancelled) setLoadingTimes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDate, user]);

  const menu = useMemo(() => menus.find((m) => m.id === cart?.menuId) || null, [menus, cart]);
  const menuProductIds = useMemo(() => new Set(menu?.items.map((i) => i.productId)), [menu]);
  const extraOptions = useMemo(
    () =>
      products
        .filter((p) => !menuProductIds.has(p.id))
        .sort((a, b) => extraRank(a.category) - extraRank(b.category) || a.name.localeCompare(b.name, 'es')),
    [products, menuProductIds]
  );
  const extras = useMemo(
    () =>
      Object.entries(cart?.extras || {})
        .map(([productId, quantity]) => ({ product: products.find((p) => p.id === productId), quantity }))
        .filter((e) => e.product && e.quantity > 0),
    [cart, products]
  );

  const people = parseInt(cart?.peopleCount, 10) || 0;
  const perPerson = menu ? menuPricePerPerson(menu) : 0;
  const menuTotal = perPerson * people;
  const extrasSum = extras.reduce((s, e) => s + e.product.price * e.quantity, 0);
  const total = menuTotal + extrasSum;
  const deposit = depositAmount(total);
  const payNow = paymentPlan === 'full' ? total : deposit;
  const peopleInvalid = !menu || people < (menu.minPeople || 1) || people > 10000;

  const update = (patch) => {
    const next = { ...cart, ...patch };
    setCart(next);
    writeCart(next);
  };
  const setExtra = (product, quantity) => {
    const q = Math.max(0, Math.min(quantity, product.stock, 1000));
    const next = { ...(cart.extras || {}) };
    if (q > 0) next[product.id] = q;
    else delete next[product.id];
    update({ extras: next });
  };

  const handleCheckout = async () => {
    if (!menu) return;
    if (!eventDate || !deliveryTime || !address.trim() || peopleInvalid) {
      setTriedSubmit(true);
      toast.error(
        peopleInvalid && people > 0 && people < menu.minPeople
          ? `Este menú es para ${menu.minPeople} personas o más.`
          : 'Completa los datos marcados en rojo.'
      );
      return;
    }
    if (!parseLocalDate(eventDate) || eventDate < toLocalDateString()) {
      toast.error('La fecha del evento no puede ser anterior a hoy.');
      return;
    }
    setSubmitting(true);
    try {
      // La base recalcula precios, total y stock: aquí solo van las elecciones del cliente.
      const result = await placeOrder({
        menuId: menu.id,
        peopleCount: people,
        eventDate,
        deliveryTime,
        address: address.trim(),
        extras: extras.map((e) => ({ productId: e.product.id, quantity: e.quantity })),
        paymentPlan,
      });
      clearCart();
      setEventDate('');
      setDeliveryTime('');
      setAddress('');
      setPaymentPlan('deposit');
      setTriedSubmit(false);
      toast.success(
        `¡Pedido recibido! Para reservarlo, el pago ${paymentPlan === 'full' ? 'total' : `del abono (${DEPOSIT_PERCENT}%)`} es de ${formatPrice(result?.dueNow ?? payNow)}. Te contactaremos para coordinarlo.`,
        { autoClose: 9000 }
      );
      onClose();
      navigate('/orders');
    } catch (error) {
      handleApiError('No se pudo hacer el pedido', error);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !user || user.role === 'admin' || authLoading) return null;

  const emptyState = (
    <div className="flex flex-col items-center justify-center flex-grow p-6 text-center animate-fade-in">
      <ShoppingCart className="w-16 h-16 text-muted mb-4" />
      <p className="text-xl font-headline font-semibold mb-2">Aún no eliges un menú</p>
      <p className="text-muted mb-6">Elige un desayuno, almuerzo o cena y aquí armas tu pedido.</p>
      <Link to="/products" onClick={onClose} className="px-6 py-3 bg-primary rounded-lg shadow-md hover:bg-primary/90">
        Ver menús
      </Link>
    </div>
  );

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Tu pedido"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative bg-background rounded-xl w-full max-w-lg mx-4 flex flex-col max-h-[92vh] shadow-xl animate-slide-in"
      >
        <div className="p-6 border-b border-secondary">
          <h2 className="text-2xl font-headline font-bold">Tu pedido</h2>
          <p className="text-sm text-muted">Personas, extras, fecha y lugar de tu evento</p>
          <button
            onClick={onClose}
            ref={closeRef}
            className="absolute top-4 right-4 text-muted hover:text-primary"
            aria-label="Cerrar pedido"
          >
            <X className="w-7 h-7" />
          </button>
        </div>

        {loading ? (
          <div className="p-6 text-center text-muted animate-pulse">
            <ShoppingCart className="w-12 h-12 mx-auto mb-4" />
            <p className="text-lg">Cargando tu pedido…</p>
          </div>
        ) : !cart || !menu ? (
          emptyState
        ) : (
          <>
            <div className="flex-grow overflow-y-auto p-6 space-y-6">
              {/* Menú elegido */}
              <section aria-label="Menú elegido" className="rounded-lg border border-secondary p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">{serviceLabel(menu.serviceType)}</p>
                    <h3 className="text-lg font-headline font-bold">{menu.name}</h3>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{formatPrice(perPerson)}</p>
                    <p className="text-xs text-muted">por persona</p>
                  </div>
                </div>
                <MenuItemsList items={menu.items} className="mt-2" />
                <div className="mt-3 flex gap-4 text-sm">
                  <Link to="/products" onClick={onClose} className="text-primary font-medium hover:underline">
                    Cambiar menú
                  </Link>
                  <button
                    onClick={() => {
                      clearCart();
                      toast.info('Quitaste el menú de tu pedido.');
                    }}
                    className="inline-flex items-center gap-1 text-muted hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" /> Quitar
                  </button>
                </div>
              </section>

              {/* Personas */}
              <div>
                <label htmlFor="peopleCount" className="block text-sm font-medium text-muted mb-1">
                  ¿Cuántas personas? <span className="font-normal">(mínimo {menu.minPeople})</span>
                </label>
                <div className="relative">
                  <Users className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
                  <input
                    id="peopleCount"
                    type="number"
                    inputMode="numeric"
                    min={menu.minPeople}
                    max="10000"
                    value={cart.peopleCount}
                    onChange={(e) => update({ peopleCount: e.target.value })}
                    className={inputClass((triedSubmit || people > 0) && peopleInvalid)}
                    aria-invalid={peopleInvalid}
                  />
                </div>
                {people > 0 && people < menu.minPeople && (
                  <p className="mt-1 text-sm text-red-600">Este menú es para {menu.minPeople} personas o más.</p>
                )}
              </div>

              {/* Extras */}
              <section aria-label="Extras">
                <button
                  onClick={() => setShowExtras((v) => !v)}
                  className="w-full flex items-center justify-between rounded-lg bg-secondary/60 px-4 py-3 text-left"
                  aria-expanded={showExtras}
                >
                  <span>
                    <span className="font-medium">Agregar extras</span>
                    <span className="block text-xs text-muted">Jugos, bebidas, agua u otros productos que no trae el menú</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    {extras.length > 0 && <span className="font-semibold">{formatPrice(extrasSum)}</span>}
                    <ChevronDown className={`w-5 h-5 transition-transform ${showExtras ? 'rotate-180' : ''}`} />
                  </span>
                </button>
                {(showExtras ? extraOptions : extras.map((e) => e.product)).length > 0 && (
                  <ul className="mt-2 divide-y divide-secondary">
                    {(showExtras ? extraOptions : extras.map((e) => e.product)).map((p) => {
                      const q = cart.extras?.[p.id] || 0;
                      return (
                        <li key={p.id} className="flex items-center gap-3 py-2" aria-label={`Extra ${p.name}`}>
                          <div className="flex-1 min-w-0">
                            <p className="truncate">{p.name}</p>
                            <p className="text-xs text-muted">
                              {categoryLabel(p.category)} · {formatPrice(p.price)} c/u
                              {p.stock === 0 && <span className="text-red-600"> · sin stock</span>}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setExtra(p, q - 1)}
                              disabled={q === 0}
                              className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
                              aria-label={`Quitar una unidad de ${p.name}`}
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="w-8 text-center text-sm font-medium tabular-nums" aria-live="polite">
                              {q}
                            </span>
                            <button
                              onClick={() => setExtra(p, q + 1)}
                              disabled={q >= p.stock}
                              className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
                              aria-label={`Agregar una unidad de ${p.name}`}
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Fecha, hora y lugar */}
              <section className="grid gap-4" aria-label="Datos del evento">
                <h3 className="text-lg font-headline font-semibold">Fecha y lugar</h3>
                <div>
                  <label htmlFor="eventDate" className="block text-sm font-medium text-muted mb-1">
                    Fecha del evento
                  </label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
                    <input
                      id="eventDate"
                      type="date"
                      value={eventDate}
                      onChange={(e) => setEventDate(e.target.value)}
                      min={toLocalDateString()}
                      className={inputClass(triedSubmit && !eventDate)}
                      required
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="deliveryTime" className="block text-sm font-medium text-muted mb-1">
                    Hora de entrega
                  </label>
                  <div className="relative">
                    <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
                    {loadingTimes ? (
                      <div className="p-3 pl-10 text-muted animate-pulse">Cargando horarios…</div>
                    ) : (
                      <select
                        id="deliveryTime"
                        value={deliveryTime}
                        onChange={(e) => setDeliveryTime(e.target.value)}
                        disabled={!eventDate}
                        className={inputClass(triedSubmit && !deliveryTime)}
                        required
                      >
                        <option value="">{eventDate ? 'Selecciona una hora' : 'Primero elige la fecha'}</option>
                        {availableTimes.map((time) => (
                          <option key={time} value={time}>
                            {time}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {eventDate && !loadingTimes && availableTimes.length === 0 && (
                    <p className="mt-1 text-sm text-amber-700" role="status">
                      No quedan horarios para esa fecha. Prueba con otro día.
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="address" className="block text-sm font-medium text-muted mb-1">
                    Dirección del evento
                  </label>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
                    <input
                      id="address"
                      type="text"
                      placeholder="Calle, número y comuna"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className={inputClass(triedSubmit && !address.trim())}
                      required
                    />
                  </div>
                </div>
              </section>

              {/* Pago */}
              <fieldset className="space-y-2">
                <legend className="text-lg font-headline font-semibold mb-2">Forma de pago</legend>
                <label className={`flex gap-3 rounded-lg border p-3 cursor-pointer ${paymentPlan === 'deposit' ? 'border-primary bg-primary/10' : 'border-secondary'}`}>
                  <input type="radio" name="paymentPlan" value="deposit" checked={paymentPlan === 'deposit'} onChange={() => setPaymentPlan('deposit')} className="mt-1" />
                  <span>
                    <span className="font-medium">Abono del {DEPOSIT_PERCENT}% ahora</span>
                    <span className="block text-sm text-muted">
                      {formatPrice(deposit)} para reservar y {formatPrice(total - deposit)} el día de la entrega
                    </span>
                  </span>
                </label>
                <label className={`flex gap-3 rounded-lg border p-3 cursor-pointer ${paymentPlan === 'full' ? 'border-primary bg-primary/10' : 'border-secondary'}`}>
                  <input type="radio" name="paymentPlan" value="full" checked={paymentPlan === 'full'} onChange={() => setPaymentPlan('full')} className="mt-1" />
                  <span>
                    <span className="font-medium">Pagar el total ahora</span>
                    <span className="block text-sm text-muted">{formatPrice(total)} y no pagas nada el día de la entrega</span>
                  </span>
                </label>
              </fieldset>
            </div>

            {/* Resumen */}
            <div className="p-6 border-t border-secondary space-y-1 text-sm">
              <div className="flex justify-between">
                <span>
                  {menu.name}: {formatPrice(perPerson)} × {people || 0} personas
                </span>
                <span>{formatPrice(menuTotal)}</span>
              </div>
              {extras.length > 0 && (
                <div className="flex justify-between">
                  <span>Extras ({extras.reduce((s, e) => s + e.quantity, 0)})</span>
                  <span>{formatPrice(extrasSum)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-lg pt-1">
                <span>Total</span>
                <span>{formatPrice(total)}</span>
              </div>
              <div className="flex justify-between text-primary font-semibold">
                <span>{paymentPlan === 'full' ? 'A pagar ahora (total)' : `A pagar ahora (${DEPOSIT_PERCENT}%)`}</span>
                <span>{formatPrice(payNow)}</span>
              </div>
              <button
                onClick={handleCheckout}
                className="mt-3 w-full bg-primary px-4 py-3 rounded-lg hover:bg-primary/90 shadow-md disabled:bg-gray-400 disabled:cursor-not-allowed"
                disabled={loadingTimes || submitting}
              >
                {submitting ? 'Enviando pedido…' : 'Confirmar pedido'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default CartModal;
