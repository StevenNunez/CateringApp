import { useState, useEffect, useContext, useRef, useMemo } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { ShoppingCart, Minus, Plus, X, Calendar, Clock, MapPin, Users, ChevronDown, Trash2, ConciergeBell, UtensilsCrossed, CupSoda, Check, Info, Phone, MessageSquare } from 'lucide-react';
import { listMenus, listProducts, getAvailableTimes, placeOrder, placeCustomOrder, isAuthError } from '../api/backend';
import { formatPrice, parseLocalDate, toLocalDateString } from '../utils/format';
import { readCart, writeCart, clearCart } from '../utils/cart';
import { menuPricePerPerson, serviceLabel, depositAmount, DEPOSIT_PERCENT, CUSTOM_MIN_PEOPLE, suggestedWaiters } from '../shared/pricing';
import { categoryLabel } from '../constants/categories';
import MenuItemsList from './MenuItemsList';
import { SERVICE, TABLEWARE, RENTAL, isFood, suggestedTablecloths } from '../shared/catalog';

const PHONE_KEY = 'cateringapp-phone';
const phoneOk = (v) => {
  const d = (v || '').replace(/\D/g, '').length;
  return d >= 8 && d <= 15 && v.trim().length <= 30;
};

const inputClass = (invalid) =>
  `pl-10 p-3 border rounded-lg bg-background text-foreground focus:ring-2 focus:ring-primary w-full transition ${
    invalid ? 'border-red-500' : 'border-secondary'
  }`;

/** Orden de los otros extras (bebidas, vajilla y garzones tienen su sección). */
const EXTRA_ORDER = ['Desserts', 'Breakfast', 'Lunch', 'Dinner', 'Combos'];
const extraRank = (c) => {
  const i = EXTRA_ORDER.indexOf(c);
  return i < 0 ? EXTRA_ORDER.length : i;
};

/** Botones − cantidad + para un producto. */
function Stepper({ product, value, onChange, max = 1000, unitLabel }) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(value - 1)}
        disabled={value === 0}
        className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
        aria-label={`Quitar una unidad de ${product.name}`}
      >
        <Minus className="w-4 h-4" />
      </button>
      <span className="min-w-8 text-center text-sm font-medium tabular-nums" aria-live="polite">
        {value}
        {unitLabel ? ` ${unitLabel}` : ''}
      </span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
        aria-label={`Agregar una unidad de ${product.name}`}
      >
        <Plus className="w-4 h-4" />
      </button>
    </div>
  );
}

/** Una línea de "Qué incluye tu pedido". */
function Included({ ok, children }) {
  return (
    <li className="flex gap-2">
      {ok ? <Check className="w-4 h-4 mt-0.5 text-green-700 shrink-0" aria-label="Incluido" /> : <X className="w-4 h-4 mt-0.5 text-muted shrink-0" aria-label="No incluido" />}
      <span className={ok ? '' : 'text-muted'}>{children}</span>
    </li>
  );
}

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
  const [contactPhone, setContactPhone] = useState(() => localStorage.getItem(PHONE_KEY) || '');
  const [notes, setNotes] = useState('');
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

  // Los horarios dependen de la fecha y de cuántas personas son (cada horario
  // tiene un tope de personas). Si la hora elegida sigue libre, se mantiene.
  const timesPeople = Math.min(Math.max(parseInt(cart?.peopleCount, 10) || 1, 1), 10000);
  const timesDateRef = useRef('');
  useEffect(() => {
    let cancelled = false;
    if (!eventDate || !user || user.role === 'admin' || !parseLocalDate(eventDate)) {
      timesDateRef.current = '';
      setAvailableTimes([]);
      setDeliveryTime('');
      return undefined;
    }
    const newDate = timesDateRef.current !== eventDate;
    timesDateRef.current = eventDate;
    if (newDate) setLoadingTimes(true);
    const timer = setTimeout(async () => {
      try {
        const times = await getAvailableTimes(eventDate, timesPeople);
        if (cancelled) return;
        setAvailableTimes(times);
        setDeliveryTime((current) => (current && times.includes(current) ? current : times[0] || ''));
      } catch (error) {
        if (cancelled) return;
        handleApiError('Error al cargar horarios', error);
        setAvailableTimes([]);
        setDeliveryTime('');
      } finally {
        if (!cancelled) setLoadingTimes(false);
      }
    }, newDate ? 0 : 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDate, user, timesPeople]);

  // El menú del pedido: uno de la carta o el que armó el cliente.
  const menu = useMemo(() => {
    if (cart?.custom) {
      const items = Object.entries(cart.custom.items || {})
        .map(([productId, portions]) => ({ productId, portions, product: products.find((p) => p.id === productId) }))
        .filter((i) => i.product && i.portions > 0);
      if (!items.length) return null;
      return { id: null, custom: true, name: 'Menú a tu medida', serviceType: cart.custom.serviceType, minPeople: CUSTOM_MIN_PEOPLE, items };
    }
    return menus.find((m) => m.id === cart?.menuId) || null;
  }, [menus, products, cart]);
  const waiter = useMemo(() => products.find((p) => p.category === SERVICE) || null, [products]);
  const servingOptions = useMemo(() => products.filter((p) => p.category === TABLEWARE).sort((a, b) => a.price - b.price), [products]);
  const rentals = useMemo(() => products.filter((p) => p.category === RENTAL).sort((a, b) => a.name.localeCompare(b.name, 'es')), [products]);
  const menuProductIds = useMemo(() => new Set(menu?.items.map((i) => i.productId)), [menu]);
  const menuDrinks = useMemo(() => (menu?.items || []).filter((i) => i.product?.category === 'Beverages'), [menu]);
  const drinkOptions = useMemo(
    () => products.filter((p) => p.category === 'Beverages' && !menuProductIds.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [products, menuProductIds]
  );
  const extraOptions = useMemo(
    () =>
      products
        .filter((p) => !menuProductIds.has(p.id) && isFood(p) && p.category !== 'Beverages')
        .sort((a, b) => extraRank(a.category) - extraRank(b.category) || a.name.localeCompare(b.name, 'es')),
    [products, menuProductIds]
  );
  // Vajilla: una forma de servir por pedido (o "solo la comida"), por persona.
  const serving = cart?.serving === 'none' ? 'none' : servingOptions.find((p) => p.id === cart?.serving) || null;
  const extras = useMemo(
    () =>
      Object.entries(cart?.extras || {})
        .map(([productId, quantity]) => ({ product: products.find((p) => p.id === productId), quantity }))
        .filter((e) => e.product && e.quantity > 0 && e.product.category !== TABLEWARE),
    [cart, products]
  );

  const people = parseInt(cart?.peopleCount, 10) || 0;
  const perPerson = menu ? menuPricePerPerson(menu) : 0;
  const menuTotal = perPerson * people;
  const servingSum = serving && serving !== 'none' ? serving.price * people : 0;
  const extrasSum = extras.reduce((s, e) => s + e.product.price * e.quantity, 0) + servingSum;
  const waiters = waiter ? cart?.extras?.[waiter.id] || 0 : 0;
  const sumOf = (list) => list.reduce((s, e) => s + e.product.price * e.quantity, 0);
  const drinks = extras.filter((e) => e.product.category === 'Beverages');
  const rentalLines = extras.filter((e) => e.product.category === RENTAL);
  const otherExtras = extras.filter((e) => isFood(e.product) && e.product.category !== 'Beverages');
  const otherExtrasSum = sumOf(otherExtras);
  const needsServing = servingOptions.length > 0 && !serving;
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
    const limit = product.category === SERVICE ? 100 : product.category === RENTAL ? 1000 : product.stock;
    const q = Math.max(0, Math.min(quantity, limit, 1000));
    const next = { ...(cart.extras || {}) };
    if (q > 0) next[product.id] = q;
    else delete next[product.id];
    update({ extras: next });
  };

  const handleCheckout = async () => {
    if (!menu) return;
    if (!eventDate || !deliveryTime || !address.trim() || peopleInvalid || needsServing || !phoneOk(contactPhone)) {
      setTriedSubmit(true);
      toast.error(
        peopleInvalid && people > 0 && people < menu.minPeople
          ? `${menu.custom ? 'Los menús a tu medida son' : 'Este menú es'} para ${menu.minPeople} personas o más.`
          : needsServing && eventDate && deliveryTime && address.trim() && !peopleInvalid
            ? 'Elige cómo se sirve la comida (vajilla o solo la comida).'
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
      const common = {
        peopleCount: people,
        eventDate,
        deliveryTime,
        address: address.trim(),
        contactPhone: contactPhone.trim(),
        notes: notes.trim(),
        extras: [
          ...extras.map((e) => ({ productId: e.product.id, quantity: e.quantity })),
          ...(serving && serving !== 'none' ? [{ productId: serving.id, quantity: people }] : []),
        ],
        paymentPlan,
      };
      const result = menu.custom
        ? await placeCustomOrder({
            serviceType: menu.serviceType,
            items: menu.items.map((i) => ({ productId: i.productId, portions: Number(i.portions) })),
            ...common,
          })
        : await placeOrder({ menuId: menu.id, ...common });
      clearCart();
      localStorage.setItem(PHONE_KEY, contactPhone.trim());
      setNotes('');
      setEventDate('');
      setDeliveryTime('');
      setAddress('');
      setPaymentPlan('deposit');
      setTriedSubmit(false);
      toast.success(
        `¡Pedido recibido! Para reservarlo, paga ${paymentPlan === 'full' ? 'el total' : `el abono (${DEPOSIT_PERCENT}%)`} de ${formatPrice(result?.dueNow ?? payNow)} aquí en "Mis pedidos". También te lo enviamos por correo.`,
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
      <div className="flex flex-wrap gap-3 justify-center">
        <Link to="/products" onClick={onClose} className="px-6 py-3 bg-primary rounded-lg shadow-md hover:bg-primary/90">
          Ver menús
        </Link>
        <Link to="/arma-tu-menu" onClick={onClose} className="px-6 py-3 border-2 border-primary rounded-lg hover:bg-primary">
          Arma tu menú
        </Link>
      </div>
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
          <p className="text-sm text-muted">Personas, cómo se sirve, bebidas, fecha y lugar</p>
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
                  {menu.custom ? (
                    <Link to="/arma-tu-menu" onClick={onClose} className="text-primary font-medium hover:underline">
                      Editar mi menú
                    </Link>
                  ) : (
                    <Link to="/products" onClick={onClose} className="text-primary font-medium hover:underline">
                      Cambiar menú
                    </Link>
                  )}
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

              {/* Cómo se sirve */}
              {servingOptions.length > 0 && (
                <fieldset
                  aria-label="Cómo se sirve"
                  className={`rounded-lg border p-4 space-y-2 ${triedSubmit && needsServing ? 'border-red-500' : 'border-secondary'}`}
                >
                  <legend className="px-1 font-medium flex items-center gap-2">
                    <UtensilsCrossed className="w-5 h-5 text-primary" aria-hidden="true" /> ¿Cómo se sirve?
                  </legend>
                  <p className="text-xs text-muted">La comida llega lista para servir. Elige si también llevamos platos, cubiertos, vasos y servilletas.</p>
                  {[{ id: 'none', name: 'Solo la comida', description: 'Tú pones platos, cubiertos, vasos y servilletas.', price: 0 }, ...servingOptions].map((o) => {
                    const checked = o.id === 'none' ? serving === 'none' : serving?.id === o.id;
                    return (
                      <label
                        key={o.id}
                        className={`flex gap-3 rounded-lg border p-3 cursor-pointer ${checked ? 'border-primary bg-primary/10' : 'border-secondary'}`}
                      >
                        <input type="radio" name="serving" checked={checked} onChange={() => update({ serving: o.id })} className="mt-1" />
                        <span className="flex-1">
                          <span className="flex justify-between gap-2">
                            <span className="font-medium">{o.name}</span>
                            <span className="text-sm whitespace-nowrap">{o.price ? `${formatPrice(o.price)} c/persona` : 'Sin costo'}</span>
                          </span>
                          {o.description && <span className="block text-xs text-muted">{o.description}</span>}
                          {checked && o.price > 0 && people > 0 && (
                            <span className="block text-xs font-medium mt-1">
                              Para {people} personas: {formatPrice(o.price * people)}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                  {triedSubmit && needsServing && <p className="text-sm text-red-600">Elige una opción.</p>}
                  {rentals.map((p) => {
                    const q = cart.extras?.[p.id] || 0;
                    const tip = /mantel/i.test(p.name) ? suggestedTablecloths(people) : 0;
                    return (
                      <div key={p.id} className="flex items-center gap-3 pt-2 border-t border-secondary" aria-label={`Montaje ${p.name}`}>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium">{p.name}</p>
                          <p className="text-xs text-muted">
                            {p.description ? `${p.description} ` : ''}
                            {formatPrice(p.price)} c/u.
                          </p>
                          {tip > 0 && q !== tip && (
                            <button type="button" onClick={() => setExtra(p, tip)} className="text-xs text-primary font-medium hover:underline">
                              Usar sugerencia ({tip}, una por mesa de 8)
                            </button>
                          )}
                        </div>
                        <Stepper product={p} value={q} onChange={(n) => setExtra(p, n)} />
                      </div>
                    );
                  })}
                </fieldset>
              )}

              {/* Bebidas */}
              {(drinkOptions.length > 0 || menuDrinks.length > 0) && (
                <section aria-label="Bebidas" className="rounded-lg border border-secondary p-4">
                  <p className="font-medium flex items-center gap-2">
                    <CupSoda className="w-5 h-5 text-primary" aria-hidden="true" /> Bebidas
                  </p>
                  <p className="text-xs text-muted">
                    {menuDrinks.length > 0
                      ? `Tu menú ya trae ${menuDrinks.map((i) => i.product.name).join(' y ')} para cada persona. Puedes sumar más.`
                      : `Tu menú no trae bebidas.${people > 0 ? ` Calcula al menos ${people} (una por persona).` : ''}`}
                  </p>
                  <ul className="mt-2 divide-y divide-secondary">
                    {drinkOptions.map((p) => {
                      const q = cart.extras?.[p.id] || 0;
                      return (
                        <li key={p.id} className="flex items-center gap-3 py-2" aria-label={`Bebida ${p.name}`}>
                          <div className="flex-1 min-w-0">
                            <p className="truncate">{p.name}</p>
                            <p className="text-xs text-muted">
                              {formatPrice(p.price)} c/u
                              {p.stock === 0 && <span className="text-red-600"> · sin stock</span>}
                            </p>
                          </div>
                          <Stepper product={p} value={q} onChange={(n) => setExtra(p, n)} max={p.stock} />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* Garzones */}
              {waiter && (
                <section aria-label="Servicio de garzones" className="rounded-lg border border-secondary p-4">
                  <div className="flex items-start gap-3">
                    <ConciergeBell className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
                    <div className="flex-1">
                      <p className="font-medium">¿Quieres garzones?</p>
                      <p className="text-xs text-muted">
                        {waiter.description || 'Sirven, reponen y retiran durante el evento.'} {formatPrice(waiter.price)} c/u.
                        {people > 0 && ` Para ${people} personas sugerimos ${suggestedWaiters(people)}.`}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    {people > 0 && waiters !== suggestedWaiters(people) ? (
                      <button
                        type="button"
                        onClick={() => setExtra(waiter, suggestedWaiters(people))}
                        className="text-sm text-primary font-medium hover:underline"
                      >
                        Usar sugerencia ({suggestedWaiters(people)})
                      </button>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExtra(waiter, waiters - 1)}
                        disabled={waiters === 0}
                        className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
                        aria-label="Quitar un garzón"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="min-w-14 whitespace-nowrap text-center text-sm font-medium" aria-live="polite">
                        {waiters} {waiters === 1 ? 'garzón' : 'garzones'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExtra(waiter, waiters + 1)}
                        className="p-1.5 bg-secondary rounded-md hover:bg-primary"
                        aria-label="Agregar un garzón"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* Extras */}
              <section aria-label="Extras">
                <button
                  onClick={() => setShowExtras((v) => !v)}
                  className="w-full flex items-center justify-between rounded-lg bg-secondary/60 px-4 py-3 text-left"
                  aria-expanded={showExtras}
                >
                  <span>
                    <span className="font-medium">Agregar extras</span>
                    <span className="block text-xs text-muted">Postres u otros platos que no trae el menú</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    {otherExtras.length > 0 && <span className="font-semibold">{formatPrice(otherExtrasSum)}</span>}
                    <ChevronDown className={`w-5 h-5 transition-transform ${showExtras ? 'rotate-180' : ''}`} />
                  </span>
                </button>
                {(showExtras ? extraOptions : otherExtras.map((e) => e.product)).length > 0 && (
                  <ul className="mt-2 divide-y divide-secondary">
                    {(showExtras ? extraOptions : otherExtras.map((e) => e.product)).map((p) => {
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
                <h3 className="text-lg font-headline font-semibold">Fecha, lugar y contacto</h3>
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
                      No quedan horarios para esa fecha y ese número de personas. Prueba con otro día.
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
                <div>
                  <label htmlFor="contactPhone" className="block text-sm font-medium text-muted mb-1">
                    Teléfono de contacto <span className="font-normal">(para coordinar la entrega)</span>
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" />
                    <input
                      id="contactPhone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="+56 9 1234 5678"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      maxLength={30}
                      className={inputClass(triedSubmit && !phoneOk(contactPhone))}
                      required
                    />
                  </div>
                  {triedSubmit && !phoneOk(contactPhone) && <p className="mt-1 text-sm text-red-600">Escribe un teléfono válido, ej: +56 9 1234 5678.</p>}
                </div>
                <div>
                  <label htmlFor="notes" className="block text-sm font-medium text-muted mb-1">
                    Indicaciones para el servicio <span className="font-normal">(opcional)</span>
                  </label>
                  <div className="relative">
                    <MessageSquare className="absolute left-3 top-3 w-5 h-5 text-muted" />
                    <textarea
                      id="notes"
                      rows={3}
                      maxLength={500}
                      placeholder="Ej: 2 personas celíacas y 1 vegetariana. Edificio con conserjería, piso 3; recibe Marta."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className={inputClass(false)}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted">Alergias o dietas, cómo llegar, quién recibe, horario de montaje… ({notes.length}/500)</p>
                </div>
              </section>

              {/* Qué incluye */}
              <section aria-label="Qué incluye tu pedido" className="rounded-lg bg-secondary/40 p-4">
                <p className="font-medium flex items-center gap-2 mb-2">
                  <Info className="w-5 h-5 text-primary" aria-hidden="true" /> Qué incluye tu pedido
                </p>
                <ul className="space-y-1 text-sm">
                  <Included ok>
                    {menu.name} para {people || 0} personas, lista para servir
                  </Included>
                  <Included ok>Entrega en tu dirección{eventDate && deliveryTime ? ` el ${eventDate.split('-').reverse().join('-')} a las ${deliveryTime}` : ''}</Included>
                  {servingOptions.length > 0 && (
                    <Included ok={serving && serving !== 'none'}>
                      {serving && serving !== 'none'
                        ? `${serving.name} para ${people || 0} personas`
                        : serving === 'none'
                          ? 'Platos, cubiertos, vasos y servilletas: los pones tú'
                          : 'Vajilla: elige arriba cómo se sirve'}
                    </Included>
                  )}
                  {rentals.length > 0 && (
                    <Included ok={rentalLines.length > 0}>
                      {rentalLines.length > 0 ? rentalLines.map((e) => `${e.quantity} × ${e.product.name}`).join(', ') : 'Sin manteles'}
                    </Included>
                  )}
                  <Included ok={menuDrinks.length > 0 || drinks.length > 0}>
                    {[
                      ...menuDrinks.map((i) => `${i.product.name} (en el menú)`),
                      ...drinks.map((e) => `${e.quantity} × ${e.product.name}`),
                    ].join(', ') || 'Sin bebidas'}
                  </Included>
                  {waiter && (
                    <Included ok={waiters > 0}>
                      {waiters > 0 ? `${waiters} ${waiters === 1 ? 'garzón' : 'garzones'} para servir y retirar` : 'Sin garzones: tú sirves'}
                    </Included>
                  )}
                </ul>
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
              {servingSum > 0 && (
                <div className="flex justify-between">
                  <span>
                    {serving.name}: {formatPrice(serving.price)} × {people}
                  </span>
                  <span>{formatPrice(servingSum)}</span>
                </div>
              )}
              {rentalLines.length > 0 && (
                <div className="flex justify-between">
                  <span>Montaje ({rentalLines.map((e) => `${e.quantity} × ${e.product.name}`).join(', ')})</span>
                  <span>{formatPrice(sumOf(rentalLines))}</span>
                </div>
              )}
              {drinks.length > 0 && (
                <div className="flex justify-between">
                  <span>Bebidas ({drinks.reduce((s, e) => s + e.quantity, 0)})</span>
                  <span>{formatPrice(sumOf(drinks))}</span>
                </div>
              )}
              {otherExtras.length > 0 && (
                <div className="flex justify-between">
                  <span>Extras ({otherExtras.reduce((s, e) => s + e.quantity, 0)})</span>
                  <span>{formatPrice(otherExtrasSum)}</span>
                </div>
              )}
              {waiters > 0 && (
                <div className="flex justify-between">
                  <span>
                    Garzones: {formatPrice(waiter.price)} × {waiters}
                  </span>
                  <span>{formatPrice(waiter.price * waiters)}</span>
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
