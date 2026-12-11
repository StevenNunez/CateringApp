import { useState, useEffect, useContext, useRef } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { ShoppingCart, Minus, Plus, Trash2, X, Calendar, Clock, MapPin, Users } from 'lucide-react';
import { apiFetch, isAuthError } from '../api/client';
import { formatPrice, parseLocalDate, toLocalDateString } from '../utils/format';

const PLACEHOLDER_IMG = 'https://placehold.co/48x48?text=Producto';

function CartModal({ isOpen, onClose }) {
  const { user, loading: authLoading } = useContext(AuthContext);
  const [cartItems, setCartItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingTimes, setLoadingTimes] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [eventDate, setEventDate] = useState('');
  const [deliveryTime, setDeliveryTime] = useState('');
  const [address, setAddress] = useState('');
  const [peopleCount, setPeopleCount] = useState('');
  const [availableTimes, setAvailableTimes] = useState([]);
  const navigate = useNavigate();
  const firstInputRef = useRef(null);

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
    if (isOpen && firstInputRef.current) {
      firstInputRef.current.focus();
    }
  }, [isOpen, loading]);

  // Cerrar con Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const fetchCartItems = async () => {
      if (!user || user.role === 'admin' || !isOpen) {
        setCartItems([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data = await apiFetch('/cart');
        const items = (Array.isArray(data) ? data : [])
          .filter((item) => item.product)
          .map((item) => ({
            id: item.id,
            productId: item.productId,
            name: item.product.name || 'Sin nombre',
            price:
              typeof item.product.price === 'number'
                ? item.product.price
                : parseFloat(item.product.price) || 0,
            imageUrl:
              item.product.imageUrl && item.product.imageUrl.startsWith('http')
                ? item.product.imageUrl
                : PLACEHOLDER_IMG,
            quantity: item.quantity || 1,
          }));
        setCartItems(items);
      } catch (error) {
        handleApiError('Error al cargar el carrito', error);
      } finally {
        setLoading(false);
      }
    };
    fetchCartItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isOpen]);

  useEffect(() => {
    let cancelled = false;
    const fetchAvailableTimes = async () => {
      if (!eventDate || !user || user.role === 'admin') {
        setAvailableTimes([]);
        setDeliveryTime('');
        return;
      }
      if (!parseLocalDate(eventDate)) {
        return;
      }
      setLoadingTimes(true);
      try {
        const data = await apiFetch(`/available-times?date=${encodeURIComponent(eventDate)}`);
        if (cancelled) return;
        const times = Array.isArray(data) ? data : [];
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
    };
    fetchAvailableTimes();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDate, user]);

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

  const removeFromCart = async (item) => {
    setUpdatingId(item.id);
    try {
      await apiFetch(`/cart/${item.id}`, { method: 'DELETE' });
      setCartItems((prev) => prev.filter((i) => i.id !== item.id));
      toast.success('Producto eliminado del carrito');
      window.dispatchEvent(new Event('cartUpdated'));
    } catch (error) {
      handleApiError('Error al eliminar el producto', error);
    } finally {
      setUpdatingId(null);
    }
  };

  const updateQuantity = async (item, newQuantity) => {
    if (newQuantity < 1) {
      removeFromCart(item);
      return;
    }
    setUpdatingId(item.id);
    try {
      // Antes se enviaba el id de la línea del carrito como productId (bug).
      await apiFetch('/cart', {
        method: 'POST',
        body: { productId: item.productId, quantity: newQuantity },
      });
      setCartItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, quantity: newQuantity } : i))
      );
      window.dispatchEvent(new Event('cartUpdated'));
    } catch (error) {
      handleApiError('Error al actualizar la cantidad', error);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCheckout = async () => {
    if (!user) {
      toast.error('Por favor, inicia sesión para realizar el pedido.');
      navigate('/login');
      return;
    }
    if (!eventDate || !deliveryTime || !address.trim() || !peopleCount || cartItems.length === 0) {
      toast.error('Por favor, completa todos los campos de agendamiento y añade productos.');
      return;
    }
    const date = parseLocalDate(eventDate);
    if (!date) {
      toast.error('La fecha del evento es inválida.');
      return;
    }
    if (eventDate < toLocalDateString()) {
      toast.error('La fecha del evento no puede ser anterior a hoy.');
      return;
    }
    const people = parseInt(peopleCount, 10);
    if (isNaN(people) || people < 1) {
      toast.error('El número de personas debe ser mayor a 0.');
      return;
    }
    setSubmitting(true);
    try {
      // NOTA: el servidor debe recalcular precios/total y tomar el usuario del token;
      // estos valores se envían solo como referencia (ver docs/AUDITORIA.md, C3).
      await apiFetch('/orders', {
        method: 'POST',
        body: {
          eventDate, // "YYYY-MM-DD" en fecha local
          deliveryTime,
          address: address.trim(),
          peopleCount: people,
          items: cartItems.map((item) => ({
            productId: item.productId,
            name: item.name,
            price: item.price,
            quantity: item.quantity,
            imageUrl: item.imageUrl,
          })),
          total: cartTotal,
          userId: user.uid,
          userEmail: user.email || '',
          userName: user.displayName || 'Usuario',
          status: 'Pending',
        },
      });
      setCartItems([]);
      setEventDate('');
      setDeliveryTime('');
      setAddress('');
      setPeopleCount('');
      window.dispatchEvent(new Event('cartUpdated'));
      toast.success('¡Tu pedido ha sido confirmado con éxito!');
      onClose();
      navigate('/orders');
    } catch (error) {
      handleApiError('Error al realizar el pedido', error);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !user || user.role === 'admin' || authLoading) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 font-sans transition-opacity duration-300"
      role="dialog"
      aria-modal="true"
      aria-label="Carrito de compras"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative bg-background dark:bg-dark-background rounded-xl w-full max-w-lg mx-4 flex flex-col max-h-[90vh] shadow-xl animate-slide-in"
      >
        <div className="p-6 border-b border-secondary dark:border-dark-secondary">
          <h2 className="text-2xl font-headline font-bold text-foreground dark:text-dark-foreground">
            Tu Carrito
          </h2>
          <p className="text-sm text-muted dark:text-dark-muted">
            Revisa tus productos y agenda tu evento
          </p>
          <button
            onClick={onClose}
            className="absolute top-4 right-4 text-muted dark:text-dark-muted hover:text-primary dark:hover:text-dark-primary transition-colors duration-200"
            aria-label="Cerrar carrito"
          >
            <X className="w-7 h-7" />
          </button>
        </div>
        {loading ? (
          <div className="p-6 text-center text-muted dark:text-dark-muted animate-pulse">
            <ShoppingCart className="w-12 h-12 mx-auto mb-4" />
            <p className="text-lg">Cargando carrito...</p>
          </div>
        ) : cartItems.length > 0 ? (
          <>
            <div className="flex-grow overflow-y-auto p-6 space-y-6">
              <div className="space-y-4">
                {cartItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-4 pb-4 border-b border-secondary dark:border-dark-secondary"
                    aria-label={`Producto ${item.name}`}
                  >
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-12 h-12 rounded-lg object-cover"
                    />
                    <div className="flex-grow">
                      <p className="font-semibold text-foreground dark:text-dark-foreground">{item.name}</p>
                      <p className="text-sm text-muted dark:text-dark-muted">{formatPrice(item.price)}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          onClick={() => updateQuantity(item, item.quantity - 1)}
                          disabled={updatingId === item.id}
                          className="p-1.5 bg-secondary dark:bg-dark-secondary text-foreground dark:text-dark-foreground rounded-md hover:bg-primary dark:hover:bg-dark-primary hover:text-foreground dark:hover:text-dark-foreground transition-colors duration-200"
                          aria-label={`Reducir cantidad de ${item.name}`}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-sm font-medium">{item.quantity}</span>
                        <button
                          onClick={() => updateQuantity(item, item.quantity + 1)}
                          disabled={updatingId === item.id}
                          className="p-1.5 bg-secondary dark:bg-dark-secondary text-foreground dark:text-dark-foreground rounded-md hover:bg-primary dark:hover:bg-dark-primary hover:text-foreground dark:hover:text-dark-foreground transition-colors duration-200"
                          aria-label={`Aumentar cantidad de ${item.name}`}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <button
                      onClick={() => removeFromCart(item)}
                      disabled={updatingId === item.id}
                      className="text-muted dark:text-dark-muted hover:text-red-500 dark:hover:text-red-400 transition-colors duration-200"
                      aria-label={`Eliminar ${item.name} del carrito`}
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-6">
                <h3 className="text-lg font-headline font-semibold text-foreground dark:text-dark-foreground mb-4">
                  Detalles del Evento
                </h3>
                <div className="grid gap-4">
                  <div>
                    <label
                      htmlFor="eventDate"
                      className="block text-sm font-medium text-muted dark:text-dark-muted mb-1"
                    >
                      Fecha del Evento
                    </label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted dark:text-dark-muted" />
                      <input
                        id="eventDate"
                        type="date"
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        min={toLocalDateString()}
                        className={`pl-10 p-3 border rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary w-full transition ${
                          !eventDate && cartItems.length > 0 ? 'border-red-500 dark:border-red-400' : 'border-secondary dark:border-dark-secondary'
                        }`}
                        required
                        ref={firstInputRef}
                        aria-required="true"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="deliveryTime"
                      className="block text-sm font-medium text-muted dark:text-dark-muted mb-1"
                    >
                      Hora de Entrega
                    </label>
                    <div className="relative">
                      <Clock className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted dark:text-dark-muted" />
                      {loadingTimes ? (
                        <div className="p-3 text-muted dark:text-dark-muted animate-pulse">
                          Cargando horarios...
                        </div>
                      ) : (
                        <select
                          id="deliveryTime"
                          value={deliveryTime}
                          onChange={(e) => setDeliveryTime(e.target.value)}
                          className={`pl-10 p-3 border rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary w-full transition ${
                            !deliveryTime && cartItems.length > 0 ? 'border-red-500 dark:border-red-400' : 'border-secondary dark:border-dark-secondary'
                          }`}
                          required
                          aria-required="true"
                        >
                          <option value="">Selecciona una hora</option>
                          {availableTimes.length === 0 ? (
                            <option value="" disabled>No hay horarios disponibles</option>
                          ) : (
                            availableTimes.map((time) => (
                              <option key={time} value={time}>
                                {time}
                              </option>
                            ))
                          )}
                        </select>
                      )}
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="address"
                      className="block text-sm font-medium text-muted dark:text-dark-muted mb-1"
                    >
                      Dirección del Evento
                    </label>
                    <div className="relative">
                      <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted dark:text-dark-muted" />
                      <input
                        id="address"
                        type="text"
                        placeholder="Ingresa la dirección"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className={`pl-10 p-3 border rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary w-full transition ${
                          !address && cartItems.length > 0 ? 'border-red-500 dark:border-red-400' : 'border-secondary dark:border-dark-secondary'
                        }`}
                        required
                        aria-required="true"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="peopleCount"
                      className="block text-sm font-medium text-muted dark:text-dark-muted mb-1"
                    >
                      Número de Personas
                    </label>
                    <div className="relative">
                      <Users className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted dark:text-dark-muted" />
                      <input
                        id="peopleCount"
                        type="number"
                        placeholder="Ingresa el número de personas"
                        value={peopleCount}
                        onChange={(e) => setPeopleCount(e.target.value)}
                        min="1"
                        className={`pl-10 p-3 border rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary w-full transition ${
                          !peopleCount && cartItems.length > 0 ? 'border-red-500 dark:border-red-400' : 'border-secondary dark:border-dark-secondary'
                        }`}
                        required
                        aria-required="true"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-secondary dark:border-dark-secondary">
              <div className="flex justify-between items-center font-semibold text-lg mb-4 text-foreground dark:text-dark-foreground">
                <span>Total ({cartCount} ítems)</span>
                <span>{formatPrice(cartTotal)}</span>
              </div>
              <button
                onClick={handleCheckout}
                className="w-full bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground px-4 py-3 rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-shadow duration-300 shadow-md disabled:bg-gray-400 dark:disabled:bg-gray-600 disabled:cursor-not-allowed"
                disabled={loading || loadingTimes || submitting || cartItems.length === 0}
                aria-label="Realizar pedido"
              >
                {submitting ? 'Enviando pedido...' : 'Realizar Pedido'}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center flex-grow p-6 text-center animate-fade-in">
            <ShoppingCart className="w-16 h-16 text-muted dark:text-dark-muted mb-4" />
            <p className="text-xl font-headline font-semibold text-foreground dark:text-dark-foreground mb-2">
              Tu carrito está vacío
            </p>
            <p className="text-muted dark:text-dark-muted mb-6">
              Añade productos desde el menú para comenzar.
            </p>
            <Link
              to="/products"
              className="px-6 py-3 bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-shadow duration-300 shadow-md"
              onClick={onClose}
              aria-label="Explorar menú"
            >
              Explorar Menú
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default CartModal;