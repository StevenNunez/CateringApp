
import { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { useNavigate, Link } from 'react-router-dom';
import { Calendar as CalendarIcon, ShoppingCart, X, Check, Trash2, ImagePlus, MessageCircle } from 'lucide-react';
import { waLink, statusMessage, paymentMessage } from '../shared/whatsapp';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import {
  listProducts,
  listOrders,
  createProduct,
  updateProduct,
  deleteProduct,
  updateOrderStatus,
  updateOrderPayment,
  cancelOrder,
  markRefunded,
  uploadProductImage,
  getPaymentSettings,
  isAuthError,
} from '../api/backend';
import { formatPrice, formatDate, isSameDay, sortByCreatedAtDesc, orderCode } from '../utils/format';
import { CATEGORIES, categoryLabel } from '../constants/categories';
import { ORDER_STATUSES, getStatusText, getStatusColor } from '../constants/orderStatus';
import ProductImage from './ProductImage';
import MenusAdmin from './MenusAdmin';
import { illustrationFor } from '../utils/images';
import PaymentSettingsAdmin from './PaymentSettingsAdmin';
import ShoppingList from './ShoppingList';
import FinanceAdmin from './FinanceAdmin';
import CostsAdmin from './CostsAdmin';
import AgendaAdmin from './AgendaAdmin';
import ServingLine from './ServingLine';
import { canCustomersPay } from '../shared/payments';
import { usesStock, TABLEWARE, RENTAL } from '../shared/catalog';
import StaffAdmin from './StaffAdmin';
import SetupChecklist from './SetupChecklist';
import CancellationPolicyAdmin from './CancellationPolicyAdmin';
import CancelOrderDialog from './CancelOrderDialog';
import { useCancellationPolicy } from './CancellationPolicy';

const TABLEWARE_OR_RENTAL = [TABLEWARE, RENTAL];
import MenuItemsList from './MenuItemsList';
import { serviceLabel, paymentSummary, DEPOSIT_PERCENT } from '../shared/pricing';

/** Registro de pagos de un pedido (abono, total o un monto a mano). */
function PaymentControls({ order, onSave }) {
  const p = paymentSummary(order);
  const [amount, setAmount] = useState(String(p.paid));
  const [saving, setSaving] = useState(false);
  const save = async (value) => {
    setSaving(true);
    try {
      await onSave(order.id, value);
      setAmount(String(value));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="rounded-lg border border-line bg-background/60 p-3 text-sm space-y-2" aria-label={`Pagos del pedido ${orderCode(order.id)}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{p.label}</p>
        {p.paid > 0 && waLink(order.contactPhone) && (
          <a
            href={waLink(order.contactPhone, paymentMessage(order, window.location.origin))}
            target="_blank"
            rel="noopener noreferrer"
            className="link text-sm inline-flex items-center gap-1"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" /> Enviar comprobante por WhatsApp
          </a>
        )}
      </div>
      {order.transferReportedAt && (
        <p className="text-info font-semibold" role="status">
          El cliente avisó una transferencia el {new Date(order.transferReportedAt).toLocaleString('es-CL')}. Revisa tu cuenta y registra el pago.
        </p>
      )}
      <p className="text-muted">
        {order.paymentPlan === 'full' ? 'Eligió pagar el total.' : `Eligió abono del ${DEPOSIT_PERCENT}%.`} Pagado{' '}
        {formatPrice(p.paid)} de {formatPrice(p.total)} · saldo {formatPrice(p.balance)}
      </p>
      <div className="flex flex-wrap gap-2">
        {p.paid < p.deposit && (
          <button disabled={saving} onClick={() => save(p.deposit)} className="btn-secondary btn-sm">
            Registrar abono ({formatPrice(p.deposit)})
          </button>
        )}
        {p.paid < p.total && (
          <button disabled={saving} onClick={() => save(p.total)} className="btn-secondary btn-sm">
            Registrar pago total
          </button>
        )}
      </div>
      <div className="flex gap-2 items-center">
        <label className="text-muted" htmlFor={`paid-${order.id}`}>
          Monto pagado
        </label>
        <input
          id={`paid-${order.id}`}
          type="number"
          min="0"
          max={p.total}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="input w-32 min-h-[2.25rem] py-1"
        />
        <button
          disabled={saving || Number(amount) === p.paid}
          onClick={() => {
            const v = Math.round(Number(amount));
            if (!(v >= 0 && v <= p.total)) {
              toast.error(`El monto debe estar entre $0 y ${formatPrice(p.total)}.`);
              return;
            }
            save(v);
          }}
          className="btn-primary btn-sm"
        >
          Guardar
        </button>
      </div>
    </div>
  );
}

/** Pedido cancelado con pagos: cuánto se devuelve y anotar que ya se devolvió. */
function RefundControls({ order, onRefunded }) {
  const [amount, setAmount] = useState(String(order.refundAmount || 0));
  const [saving, setSaving] = useState(false);
  const paid = order.amountPaid || 0;
  const kept = paid - (order.refundAmount || 0);
  const value = Math.round(Number(amount));
  const invalid = !(String(amount).trim() !== '' && value >= 0 && value <= paid);
  return (
    <div className="rounded-lg border border-line bg-background/60 p-3 text-sm space-y-2" aria-label={`Devolución del pedido ${orderCode(order.id)}`}>
      <p className="font-semibold">
        {order.cancelledBy === 'business' ? 'Cancelado por nosotros' : order.cancelledBy === 'customer' ? 'Cancelado por el cliente' : 'Cancelado'}
        {order.cancelledAt && ` el ${new Date(order.cancelledAt).toLocaleDateString('es-CL')}`}
      </p>
      <p className="text-muted">
        Pagó {formatPrice(paid)} · devolución {formatPrice(order.refundAmount || 0)} · te quedas con {formatPrice(kept)}
      </p>
      {order.refundedAt ? (
        <p className="text-success font-semibold" role="status">
          Devolución hecha el {new Date(order.refundedAt).toLocaleDateString('es-CL')}.
        </p>
      ) : order.refundAmount > 0 || order.cancelledBy == null ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`refund-${order.id}`}>Monto devuelto</label>
          <input
            id={`refund-${order.id}`}
            type="number"
            min="0"
            max={paid}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={invalid}
            className="input w-32 min-h-[2.25rem] py-1"
          />
          <button
            disabled={saving || invalid}
            onClick={async () => {
              setSaving(true);
              try {
                await onRefunded(order.id, value);
              } finally {
                setSaving(false);
              }
            }}
            className="btn-primary btn-sm"
          >
            Marcar devolución hecha
          </button>
        </div>
      ) : (
        <p className="text-muted">Según tu política, este pedido no tiene devolución.</p>
      )}
    </div>
  );
}

/** Abre WhatsApp con el aviso del estado actual ya escrito; el admin solo toca enviar. */
function WhatsAppNotify({ order }) {
  const href = waLink(order.contactPhone, statusMessage(order, window.location.origin));
  if (!href) {
    return <p className="text-sm text-muted self-center">Sin teléfono para avisar por WhatsApp.</p>;
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="btn bg-success text-white hover:bg-success/90"
      aria-label={`Avisar por WhatsApp: ${getStatusText(order.status)} (pedido ${orderCode(order.id)})`}
    >
      <MessageCircle className="w-4 h-4" aria-hidden="true" />
      Avisar por WhatsApp: {getStatusText(order.status)}
    </a>
  );
}

function StatusSelect({ order, statuses, onChange }) {
  return (
    <select
      value={order.status || 'Pending'}
      onChange={(e) => onChange(order.id, e.target.value)}
      disabled={order.status === 'Cancelled'}
      title={order.status === 'Cancelled' ? 'Un pedido cancelado no se puede reabrir' : undefined}
      className="input min-w-[10rem]"
      aria-label={`Actualizar estado del pedido ${orderCode(order.id)}`}
    >
      {statuses.map((status) => (
        <option key={status} value={status}>
          {getStatusText(status)}
        </option>
      ))}
    </select>
  );
}

function AdminDashboard() {
  const { user } = useContext(AuthContext);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [activeTab, setActiveTab] = useState('agenda');
  const [paySettings, setPaySettings] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const cancelPolicy = useCancellationPolicy();

  useEffect(() => {
    getPaymentSettings().then(setPaySettings, () => setPaySettings(null));
  }, []);
  const [selectedDate, setSelectedDate] = useState(null);
  const [form, setForm] = useState({
    name: '',
    price: '',
    description: '',
    stock: '',
    imageUrl: '',
    category: 'Breakfast',
    isVegetarian: false,
    isCombo: false,
    returnable: false,
  });
  const [editingId, setEditingId] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null);
  const navigate = useNavigate();
  const categories = CATEGORIES;
  const statuses = ORDER_STATUSES;

  useEffect(() => {
    if (!user || user?.role !== 'admin') {
      setLoading(false);
      return;
    }
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [productsData, ordersData] = await Promise.all([listProducts(), listOrders()]);
      setProducts(productsData);
      setOrders(sortByCreatedAtDesc(ordersData));
    } catch (error) {
      console.error('Error al cargar datos:', error);
      if (isAuthError(error)) {
        toast.info('No tienes permiso o la sesión expiró. Inicia sesión nuevamente.');
        navigate('/login');
        return;
      }
      setError('Error al cargar datos: ' + error.message);
      toast.error('Error al cargar datos: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const uploadImage = async () => {
    if (!imageFile) return form.imageUrl || null;
    setUploading(true);
    try {
      return await uploadProductImage(imageFile);
    } catch (error) {
      console.error('Error uploading image:', error);
      setError('Error al subir la imagen: ' + error.message);
      toast.error('Error al subir la imagen: ' + error.message);
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    let imageUrl = form.imageUrl;

    if (imageFile) {
      imageUrl = await uploadImage();
      if (!imageUrl) return;
    }

    const input = {
      name: form.name.trim(),
      price: Math.max(0, Math.round(Number(form.price) || 0)),
      description: form.description,
      stock: Math.max(0, parseInt(form.stock, 10) || 0),
      imageUrl: imageUrl || null,
      category: form.category || 'Breakfast',
      isVegetarian: form.isVegetarian,
      isCombo: form.isCombo,
      returnable: TABLEWARE_OR_RENTAL.includes(form.category) && form.returnable,
    };
    if (!input.name) {
      setError('El nombre es obligatorio');
      return;
    }

    try {
      if (editingId) await updateProduct(editingId, input);
      else await createProduct(input);
      setForm({
        name: '',
        price: '',
        description: '',
        stock: '',
        imageUrl: '',
        category: 'Breakfast',
        isVegetarian: false,
        isCombo: false,
        returnable: false,
      });
      setImageFile(null);
      setEditingId(null);
      fetchData();
      toast.success(editingId ? 'Producto actualizado' : 'Producto creado');
    } catch (error) {
      console.error('Error saving product:', error);
      setError('Error al guardar el producto: ' + error.message);
      toast.error('Error al guardar el producto');
    }
  };

  const handleEdit = (product) => {
    setForm({
      name: product.name || '',
      price: product.price != null ? String(product.price) : '',
      description: product.description || '',
      stock: product.stock != null ? String(product.stock) : '',
      imageUrl: product.imageUrl || '',
      category: product.category || 'Breakfast',
      isVegetarian: product.isVegetarian || false,
      isCombo: product.isCombo || false,
      returnable: product.returnable || false,
    });
    setEditingId(product.id);
    setImageFile(null);
    setError(null);
  };

  const handleDelete = async (productId) => {
    try {
      await deleteProduct(productId);
      fetchData();
      toast.success('Producto eliminado');
      setShowDeleteConfirm(null);
    } catch (error) {
      console.error('Error deleting product:', error);
      setError('Error al eliminar el producto');
      toast.error('Error al eliminar el producto');
    }
  };

  const handleUpdateStatus = async (orderId, newStatus) => {
    if (newStatus === 'Cancelled') {
      // Se confirma en CancelOrderDialog: quién cancela y cuánto se devuelve.
      setCancelling(orders.find((o) => o.id === orderId) || null);
      return;
    }
    try {
      await updateOrderStatus(orderId, newStatus);
      setOrders((prev) =>
        prev.map((order) =>
          order.id === orderId ? { ...order, status: newStatus } : order
        )
      );
      if (newStatus === 'Cancelled') {
        // El stock de los extras volvió: recarga los productos para mostrarlo.
        listProducts().then(setProducts).catch(() => {});
      }
      toast.success(`Estado actualizado a ${getStatusText(newStatus)}`);
    } catch (error) {
      console.error('Error updating status:', error);
      toast.error('Error al actualizar el estado: ' + error.message);
    }
  };

  const handleCancel = async ({ cancelledBy, refundAmount }) => {
    try {
      const updated = await cancelOrder(cancelling.id, { cancelledBy, refundAmount });
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)));
      setCancelling(null);
      // El stock de los extras volvió: recarga los productos para mostrarlo.
      listProducts().then(setProducts).catch(() => {});
      toast.success(refundAmount > 0 ? `Pedido cancelado. Devuelve ${formatPrice(refundAmount)} al cliente.` : 'Pedido cancelado');
    } catch (error) {
      console.error('Error cancelling order:', error);
      toast.error('No se pudo cancelar el pedido: ' + error.message);
    }
  };

  const handleRefunded = async (orderId, amount) => {
    try {
      const updated = await markRefunded(orderId, amount);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)));
      toast.success(`Devolución de ${formatPrice(amount)} anotada`);
    } catch (error) {
      toast.error('No se pudo anotar la devolución: ' + error.message);
    }
  };

  const handleSavePayment = async (orderId, amountPaid) => {
    try {
      await updateOrderPayment(orderId, amountPaid);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, amountPaid } : o)));
      toast.success(`Pago registrado: ${formatPrice(amountPaid)}`);
    } catch (error) {
      console.error('Error updating payment:', error);
      toast.error('No se pudo registrar el pago: ' + error.message);
      throw error;
    }
  };

  const handleImageChange = (e) => {
    setImageFile(e.target.files[0]);
  };

  const pendingCount = orders.filter((o) => o.status === 'Pending').length;

  const filteredOrders = selectedDate
    ? orders.filter((order) => isSameDay(order.eventDate, selectedDate))
    : orders;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center text-muted animate-pulse">
          <ShoppingCart className="w-12 h-12 mx-auto mb-4" />
          <p className="text-lg font-semibold">Cargando datos…</p>
        </div>
      </div>
    );
  }

  if (!user || user.role !== 'admin') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-4 text-center">
        <p className="title-section mb-3">Acceso restringido</p>
        <p className="text-muted mb-6">
          Debes ser administrador para acceder a este panel.
        </p>
        <Link
          to="/login"
          className="btn-primary"
        >
          Iniciar sesión
        </Link>
      </div>
    );
  }

  const resetForm = () => {
    setForm({
      name: '',
      price: '',
      description: '',
      stock: '',
      imageUrl: '',
      category: 'Breakfast',
      isVegetarian: false,
      isCombo: false,
      returnable: false,
    });
    setEditingId(null);
    setImageFile(null);
  };

  return (
    <div className="container mx-auto px-4 py-10 sm:py-14">
      <h1 className="title-page text-center mb-8 sm:mb-10 print:hidden">Panel de administración</h1>
      {error && <div className="notice-danger mb-6 text-center animate-fade-in">{error}</div>}

      {paySettings && !canCustomersPay(paySettings) && (
        <div className="notice-danger print:hidden max-w-3xl mx-auto mb-6 flex flex-col sm:flex-row items-center gap-3" role="alert">
          <p className="flex-1 text-sm">
            <strong>Tus clientes todavía no pueden pagar.</strong> Completa los datos de transferencia (banco, número de
            cuenta, titular y RUT) o activa Mercado Pago. Mientras tanto, no ven cómo pagar el abono.
          </p>
          <button onClick={() => setActiveTab('payments')} className="btn-danger">
            Completar pagos
          </button>
        </div>
      )}

      {!loading && <SetupChecklist products={products} paySettings={paySettings} activeTab={activeTab} onGo={setActiveTab} />}

      <nav
        id="admin-tabs"
        className="-mx-4 px-4 mb-8 scroll-mt-20 print:hidden overflow-x-auto scrollbar-none sm:overflow-visible"
        aria-label="Secciones del panel"
      >
        <div className="flex gap-2 w-max sm:w-auto sm:flex-wrap sm:justify-center">
          {[
            ['agenda', 'Agenda', 'Ver agenda de servicios'],
            ['products', 'Productos', 'Ver productos'],
            ['menus', 'Menús', 'Ver menús'],
            ['orders', 'Pedidos', 'Ver pedidos'],
            ['staff', 'Personal', 'Ver personal'],
            ['shopping', 'Compras', 'Ver lista de compras'],
            ['finance', 'Finanzas', 'Ver finanzas'],
            ['costs', 'Recetas y costos', 'Ver recetas y costos'],
            ['payments', 'Pagos', 'Ver datos de pago'],
          ].map(([id, label, aria]) => (
            <button
              key={id}
              aria-pressed={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`btn whitespace-nowrap ${
                activeTab === id ? 'bg-primary text-foreground shadow-sm' : 'bg-surface border border-line hover:bg-secondary'
              }`}
              aria-label={aria}
            >
              {label}
              {id === 'orders' && pendingCount > 0 && (
                <span
                  className="inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-danger text-white text-xs font-bold"
                  aria-label={`${pendingCount} pendientes`}
                >
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {activeTab === 'products' && (
        <div className="animate-fade-in">
          <section className="panel mb-10">
            <h2 className="title-section mb-6">{editingId ? 'Editar producto' : 'Crear producto'}</h2>
            <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label htmlFor="name" className="label">Nombre</label>
                <input
                  type="text"
                  id="name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="input"
                  required
                />
              </div>
              <div>
                <label htmlFor="price" className="label">Precio (CLP)</label>
                <input
                  type="number"
                  id="price"
                  inputMode="numeric"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="input"
                  required
                  min="0"
                  step="1"
                />
              </div>
              <div className="col-span-full">
                <label htmlFor="description" className="label">Descripción</label>
                <textarea
                  id="description"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="input"
                  rows="3"
                />
              </div>
              <div>
                <label htmlFor="stock" className="label">
                  {usesStock({ category: form.category }) ? 'Stock' : 'Cuántos tienes por día (0 = sin límite)'}
                </label>
                <input
                  type="number"
                  id="stock"
                  inputMode="numeric"
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="input"
                  required
                  min="0"
                />
              </div>
              <div>
                <label htmlFor="category" className="label">Categoría</label>
                <select
                  id="category"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="input"
                  required
                >
                  {categories.map((category) => (
                    <option key={category} value={category}>
                      {categoryLabel(category)}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isVegetarian}
                  onChange={(e) => setForm({ ...form, isVegetarian: e.target.checked })}
                  className="h-5 w-5"
                />
                <span>Opción vegetariana</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isCombo}
                  onChange={(e) => setForm({ ...form, isCombo: e.target.checked })}
                  className="h-5 w-5"
                />
                <span>Combo para eventos</span>
              </label>
              {TABLEWARE_OR_RENTAL.includes(form.category) && (
                <label className="flex items-center gap-2 col-span-full">
                  <input
                    type="checkbox"
                    checked={form.returnable}
                    onChange={(e) => setForm({ ...form, returnable: e.target.checked })}
                    className="h-5 w-5"
                  />
                  <span>Se retira después del evento (vajilla o manteles propios)</span>
                </label>
              )}
              <div className="col-span-full flex flex-wrap items-center gap-4">
                {form.imageUrl && (
                  <ProductImage src={form.imageUrl} alt="Vista previa" className="w-24 h-24 object-cover rounded-lg" />
                )}
                <div>
                  <span className="label">Foto del producto</span>
                  <label htmlFor="image" className="btn-secondary cursor-pointer">
                    <ImagePlus className="w-4 h-4" aria-hidden="true" />
                    {form.imageUrl || imageFile ? 'Cambiar foto' : 'Subir foto'}
                  </label>
                  <input type="file" id="image" accept="image/*" onChange={handleImageChange} className="sr-only" />
                  <p className="text-xs text-muted mt-1">
                    {imageFile ? imageFile.name : 'JPG o PNG. Una foto real del plato vende mucho más.'}
                  </p>
                </div>
              </div>
              <div className="flex gap-3 col-span-full">
                <button
                  type="submit"
                  className="btn-primary flex-1"
                  disabled={uploading}
                  aria-label={editingId ? 'Actualizar producto' : 'Crear producto'}
                >
                  {uploading ? 'Subiendo…' : editingId ? 'Actualizar producto' : 'Crear producto'}
                </button>
                {editingId && (
                  <button type="button" onClick={resetForm} className="btn-secondary flex-1" aria-label="Cancelar edición">
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </section>

          <h2 className="title-section mb-6">Productos</h2>
          {products.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-12 animate-fade-in">
              <ShoppingCart className="w-16 h-16 text-muted mb-4" aria-hidden="true" />
              <p className="title-card">No hay productos</p>
              <p className="text-muted">Agrega productos desde el formulario de arriba.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 animate-fade-in">
              {products.map((product) => (
                <article key={product.id} className="card p-4 flex flex-col hover:shadow-card-hover transition-shadow">
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    fallback={illustrationFor(product.category)}
                    className="w-full h-40 object-cover rounded-lg mb-3"
                  />
                  <p className="eyebrow">{categoryLabel(product.category)}</p>
                  <h3 className="title-card">{product.name}</h3>
                  <p className="price">{formatPrice(product.price)}</p>
                  <p className="text-sm text-muted mt-1">
                    {usesStock(product)
                      ? `Stock: ${product.stock}`
                      : product.stock > 0
                        ? `Tienes ${product.stock} por día`
                        : 'Sin límite por día'}
                    {product.returnable && ' · se retira después del evento'}
                  </p>
                  {(product.isVegetarian || product.isCombo) && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {product.isVegetarian && (
                        <span className="badge bg-success-soft text-success">
                          <Check className="w-3 h-3" aria-hidden="true" /> Vegetariano
                        </span>
                      )}
                      {product.isCombo && (
                        <span className="badge bg-primary-soft text-primary-ink">
                          <Check className="w-3 h-3" aria-hidden="true" /> Combo para eventos
                        </span>
                      )}
                    </div>
                  )}
                  <div className="mt-auto pt-4 flex gap-2">
                    <button
                      onClick={() => handleEdit(product)}
                      className="btn-secondary flex-1"
                      aria-label={`Editar ${product.name}`}
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => setShowDeleteConfirm(product.id)}
                      className="btn-danger-ghost flex-1"
                      aria-label={`Eliminar ${product.name}`}
                    >
                      Eliminar
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="animate-fade-in space-y-6">
          <h2 className="title-section">Pedidos</h2>
          <div className="panel flex flex-col md:flex-row gap-6 md:items-start">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <CalendarIcon className="w-5 h-5 text-primary-ink" aria-hidden="true" />
                <h3 className="title-card">Filtrar por fecha</h3>
              </div>
              <Calendar locale="es-CL" onChange={setSelectedDate} value={selectedDate} className="admin-calendar" />
            </div>
            <div className="space-y-3">
              <p className="text-muted text-sm">
                {selectedDate
                  ? `Mostrando pedidos del ${formatDate(selectedDate)}.`
                  : 'Mostrando todos los pedidos. Toca un día para ver solo esos.'}
              </p>
              {selectedDate && (
                <button onClick={() => setSelectedDate(null)} className="btn-secondary" aria-label="Mostrar todos los pedidos">
                  Mostrar todos los pedidos
                </button>
              )}
            </div>
          </div>
          {filteredOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-12">
              <ShoppingCart className="w-16 h-16 text-muted mb-4" aria-hidden="true" />
              <p className="title-card">No hay pedidos</p>
              <p className="text-muted">
                {selectedDate ? 'No hay pedidos para esta fecha.' : 'No hay pedidos registrados.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="card p-2 overflow-x-auto hidden md:block">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line">
                      {['Pedido #', 'Cliente', 'Fecha', 'Hora', 'Menú', 'Personas', 'Total', 'Pago', 'Estado', 'Acciones'].map((h) => (
                        <th key={h} className="p-3 text-left eyebrow">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((order) => (
                      <tr key={order.id} className="border-b border-line/60 last:border-0 hover:bg-secondary/40 transition-colors align-top">
                        <td className="p-3 font-mono" title={order.id}>{orderCode(order.id)}</td>
                        <td className="p-3">
                          {order.userName || 'Sin nombre'}
                          <span className="block text-xs text-muted">{order.userEmail || 'Sin email'}</span>
                        </td>
                        <td className="p-3 whitespace-nowrap">{formatDate(order.eventDate)}</td>
                        <td className="p-3">{order.deliveryTime || 'Sin hora'}</td>
                        <td className="p-3">{order.menuName || '—'}</td>
                        <td className="p-3 tabular-nums">{order.peopleCount || 'N/A'}</td>
                        <td className="p-3 price">{formatPrice(order.total)}</td>
                        <td className="p-3">
                          {paymentSummary(order).label}
                          {order.transferReportedAt && (
                            <span className="block mt-1 text-xs font-semibold text-info">Transferencia informada</span>
                          )}
                        </td>
                        <td className="p-3">
                          <span className={`badge ${getStatusColor(order.status)}`}>{getStatusText(order.status)}</span>
                        </td>
                        <td className="p-3">
                          <StatusSelect order={order} statuses={statuses} onChange={handleUpdateStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {filteredOrders.map((order) => (
                  <article key={order.id} className="card p-4 sm:p-6 space-y-4">
                    <header className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="title-card">Pedido {orderCode(order.id)}</h3>
                        <p className="text-sm text-muted">
                          {formatDate(order.eventDate)} · {order.deliveryTime || 'Sin hora'}
                        </p>
                      </div>
                      <span className={`badge ${getStatusColor(order.status)}`}>{getStatusText(order.status)}</span>
                    </header>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                      <dt className="text-muted">Cliente</dt>
                      <dd>{order.userName || 'Sin nombre'}</dd>
                      <dt className="text-muted">Email</dt>
                      <dd className="break-all">{order.userEmail || 'Sin email'}</dd>
                      <dt className="text-muted">Dirección</dt>
                      <dd>{order.address || 'Sin dirección'}</dd>
                      <dt className="text-muted">Personas</dt>
                      <dd>{order.peopleCount || 'No especificado'}</dd>
                      <dt className="text-muted">Total</dt>
                      <dd className="price">{formatPrice(order.total)}</dd>
                    </dl>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="md:hidden sm:flex-1">
                        <StatusSelect order={order} statuses={statuses} onChange={handleUpdateStatus} />
                      </div>
                      <WhatsAppNotify order={order} />
                    </div>
                    {order.menuName ? (
                      <div>
                        <p className="eyebrow">{serviceLabel(order.serviceType)}</p>
                        <p className="font-semibold">
                          {order.menuName}
                          {order.pricePerPerson ? <span className="font-normal text-muted"> · {formatPrice(order.pricePerPerson)} por persona</span> : null}
                        </p>
                        <MenuItemsList items={order.items || []} className="mt-1" />
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {(order.items || []).map((item, index) => (
                          <li key={index} className="flex items-center gap-2">
                            <ProductImage src={item.imageUrl} size="48x48" alt={item.name || 'Producto'} className="w-10 h-10 rounded-lg object-cover" />
                            <span className="text-sm">
                              {item.name} · {formatPrice(item.price)} x {item.quantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {order.menuName && <ServingLine order={order} forAdmin />}
                    {order.extras?.length > 0 && (
                      <div>
                        <p className="font-semibold text-sm">Extras</p>
                        <ul className="text-sm space-y-0.5">
                          {order.extras.map((e) => (
                            <li key={e.productId}>
                              {e.quantity} × {e.name} · {formatPrice(e.price * e.quantity)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {order.status === 'Cancelled' && order.amountPaid > 0 ? (
                      <RefundControls order={order} onRefunded={handleRefunded} />
                    ) : (
                      <PaymentControls order={order} onSave={handleSavePayment} />
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'menus' && <MenusAdmin products={products} />}

      {activeTab === 'payments' && (
        <>
          <PaymentSettingsAdmin onSaved={setPaySettings} />
          <CancellationPolicyAdmin />
        </>
      )}

      {activeTab === 'agenda' && (
        <AgendaAdmin
          orders={orders}
          products={products}
          onOrderChange={(o) => setOrders((prev) => prev.map((x) => (x.id === o.id ? o : x)))}
          onGoToStaff={() => setActiveTab('staff')}
        />
      )}

      {activeTab === 'staff' && <StaffAdmin orders={orders} />}

      {activeTab === 'shopping' && <ShoppingList orders={orders} onGoToCosts={() => setActiveTab('costs')} />}

      {activeTab === 'finance' && <FinanceAdmin orders={orders} onGoToCosts={() => setActiveTab('costs')} />}

      {activeTab === 'costs' && <CostsAdmin products={products} />}

      {cancelling && cancelPolicy && (
        <CancelOrderDialog order={cancelling} policy={cancelPolicy} onClose={() => setCancelling(null)} onConfirm={handleCancel} />
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-foreground/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="card p-6 max-w-md w-full shadow-xl">
            <h3 className="title-card mb-3">¿Eliminar este producto?</h3>
            <p className="text-muted mb-6">
              Se borra del catálogo y no se puede deshacer. Los pedidos antiguos no cambian.
            </p>
            <div className="flex gap-4">
              <button
                onClick={() => handleDelete(showDeleteConfirm)}
                className="btn-danger flex-1"
                aria-label="Confirmar eliminación"
              >
                Eliminar
              </button>
              <button
                onClick={() => setShowDeleteConfirm(null)}
                className="btn-secondary flex-1"
                aria-label="Cancelar eliminación"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDashboard;