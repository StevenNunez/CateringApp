
import { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { useNavigate, Link } from 'react-router-dom';
import { Calendar as CalendarIcon, ShoppingCart, X, Check, Trash2 } from 'lucide-react';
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
    <div className="rounded-lg border border-secondary p-3 text-sm space-y-2" aria-label={`Pagos del pedido ${orderCode(order.id)}`}>
      <p className="font-semibold">{p.label}</p>
      {order.transferReportedAt && (
        <p className="text-blue-700 font-semibold" role="status">
          El cliente avisó una transferencia el {new Date(order.transferReportedAt).toLocaleString('es-CL')}. Revisa tu cuenta y registra el pago.
        </p>
      )}
      <p className="text-muted">
        {order.paymentPlan === 'full' ? 'Eligió pagar el total.' : `Eligió abono del ${DEPOSIT_PERCENT}%.`} Pagado{' '}
        {formatPrice(p.paid)} de {formatPrice(p.total)} · saldo {formatPrice(p.balance)}
      </p>
      <div className="flex flex-wrap gap-2">
        {p.paid < p.deposit && (
          <button disabled={saving} onClick={() => save(p.deposit)} className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-primary">
            Registrar abono ({formatPrice(p.deposit)})
          </button>
        )}
        {p.paid < p.total && (
          <button disabled={saving} onClick={() => save(p.total)} className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-primary">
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
          className="w-32 p-1.5 border border-secondary rounded-lg bg-background"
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
          className="px-3 py-1.5 rounded-lg bg-primary disabled:opacity-50"
        >
          Guardar
        </button>
      </div>
    </div>
  );
}

function AdminDashboard() {
  const { user } = useContext(AuthContext);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [activeTab, setActiveTab] = useState('agenda');
  const [paySettings, setPaySettings] = useState(null);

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
    try {
      await updateOrderStatus(orderId, newStatus);
      setOrders((prev) =>
        prev.map((order) =>
          order.id === orderId ? { ...order, status: newStatus } : order
        )
      );
      toast.success(`Estado actualizado a ${getStatusText(newStatus)}`);
    } catch (error) {
      console.error('Error updating status:', error);
      toast.error('Error al actualizar el estado: ' + error.message);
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
      <div className="flex items-center justify-center min-h-screen bg-background dark:bg-dark-background">
        <div className="text-center text-muted dark:text-dark-muted animate-pulse">
          <ShoppingCart className="w-12 h-12 mx-auto mb-4" />
          <p className="text-lg font-semibold">Cargando datos...</p>
        </div>
      </div>
    );
  }

  if (!user || user.role !== 'admin') {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-background dark:bg-dark-background">
        <p className="text-2xl font-headline font-bold text-foreground dark:text-dark-foreground mb-4">
          Acceso Restringido
        </p>
        <p className="text-muted dark:text-dark-muted mb-6">
          Debes ser administrador para acceder a este panel.
        </p>
        <Link
          to="/login"
          className="px-6 py-3 bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-shadow duration-300 shadow-md"
        >
          Iniciar Sesión
        </Link>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-16 font-sans bg-background text-foreground dark:bg-dark-background dark:text-dark-foreground">
      <h1 className="text-4xl font-headline font-bold text-center mb-12 print:hidden">Panel de Administración</h1>
      {error && (
        <div className="mb-6 p-4 bg-red-100 dark:bg-red-900/50 text-red-500 dark:text-red-400 rounded-lg text-center animate-fade-in">
          {error}
        </div>
      )}

      {paySettings && !canCustomersPay(paySettings) && (
        <div className="print:hidden max-w-3xl mx-auto mb-6 p-4 rounded-lg border border-red-200 bg-red-50 text-red-800 flex flex-col sm:flex-row items-center gap-3" role="alert">
          <p className="flex-1 text-sm">
            <strong>Tus clientes todavía no pueden pagar.</strong> Completa los datos de transferencia (banco, número de
            cuenta, titular y RUT) o activa Mercado Pago. Mientras tanto, no ven cómo pagar el abono.
          </p>
          <button onClick={() => setActiveTab('payments')} className="px-4 py-2 rounded-lg bg-red-600 text-white font-semibold">
            Completar pagos
          </button>
        </div>
      )}

      <div className="flex flex-wrap justify-center gap-3 mb-8 print:hidden" aria-label="Secciones del panel">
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
            className={`px-5 py-3 rounded-lg font-medium transition-all duration-300 shadow-md ${
              activeTab === id
                ? 'bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground'
                : 'bg-secondary text-foreground dark:bg-dark-secondary dark:text-dark-foreground hover:bg-primary/80 dark:hover:bg-dark-primary/80'
            }`}
            aria-label={aria}
          >
            {label}
            {id === 'orders' && pendingCount > 0 && (
              <span className="ml-2 inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-red-600 text-white text-xs font-bold" aria-label={`${pendingCount} pendientes`}>
                {pendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeTab === 'products' && (
        <div className="animate-fade-in">
          <div className="bg-background dark:bg-dark-background rounded-lg shadow-lg p-6 mb-12">
            <h2 className="text-2xl font-headline font-bold mb-6">
              {editingId ? 'Editar Producto' : 'Crear Producto'}
            </h2>
            <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="relative">
                <input
                  type="text"
                  id="name"
                  placeholder=""
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full p-3 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary peer"
                  required
                />
                <label
                  htmlFor="name"
                  className="absolute left-3 -top-2.5 text-sm text-muted dark:text-dark-muted bg-background dark:bg-dark-background px-1 transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-sm"
                >
                  Nombre
                </label>
              </div>
              <div className="relative">
                <input
                  type="number"
                  id="price"
                  placeholder="Precio (CLP)"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full p-3 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary peer"
                  required
                  min="0"
                  step="1"
                />
                <label
                  htmlFor="price"
                  className="absolute left-3 -top-2.5 text-sm text-muted dark:text-dark-muted bg-background dark:bg-dark-background px-1 transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-sm"
                >
                  Precio (CLP)
                </label>
              </div>
              <div className="relative col-span-full">
                <textarea
                  id="description"
                  placeholder=""
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full p-3 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary peer"
                  rows="4"
                />
                <label
                  htmlFor="description"
                  className="absolute left-3 -top-2.5 text-sm text-muted dark:text-dark-muted bg-background dark:bg-dark-background px-1 transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-sm"
                >
                  Descripción
                </label>
              </div>
              <div className="relative">
                <input
                  type="number"
                  id="stock"
                  placeholder=""
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="w-full p-3 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary peer"
                  required
                  min="0"
                />
                <label
                  htmlFor="stock"
                  className="absolute left-3 -top-2.5 text-sm text-muted dark:text-dark-muted bg-background dark:bg-dark-background px-1 transition-all peer-placeholder-shown:top-3 peer-placeholder-shown:text-base peer-focus:-top-2.5 peer-focus:text-sm"
                >
                  {usesStock({ category: form.category }) ? 'Stock' : 'Cuántos tienes por día (0 = sin límite)'}
                </label>
              </div>
              <div className="relative">
                <select
                  id="category"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full p-3 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary"
                  required
                >
                  {categories.map((category) => (
                    <option key={category} value={category}>
                      {categoryLabel(category)}
                    </option>
                  ))}
                </select>
                <label
                  htmlFor="category"
                  className="absolute left-3 -top-2.5 text-sm text-muted dark:text-dark-muted bg-background dark:bg-dark-background px-1"
                >
                  Categoría
                </label>
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isVegetarian}
                  onChange={(e) => setForm({ ...form, isVegetarian: e.target.checked })}
                  className="h-5 w-5 text-primary focus:ring-primary dark:text-dark-primary dark:focus:ring-dark-primary"
                />
                <span className="text-muted dark:text-dark-muted">Opción Vegetariana</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isCombo}
                  onChange={(e) => setForm({ ...form, isCombo: e.target.checked })}
                  className="h-5 w-5 text-primary focus:ring-primary dark:text-dark-primary dark:focus:ring-dark-primary"
                />
                <span className="text-muted dark:text-dark-muted">Combo para Eventos</span>
              </label>
              {TABLEWARE_OR_RENTAL.includes(form.category) && (
                <label className="flex items-center gap-2 col-span-full">
                  <input
                    type="checkbox"
                    checked={form.returnable}
                    onChange={(e) => setForm({ ...form, returnable: e.target.checked })}
                    className="h-5 w-5 text-primary focus:ring-primary dark:text-dark-primary dark:focus:ring-dark-primary"
                  />
                  <span className="text-muted dark:text-dark-muted">Se retira después del evento (vajilla o manteles propios)</span>
                </label>
              )}
              <div className="relative col-span-full">
                <input
                  type="file"
                  id="image"
                  accept="image/*"
                  onChange={handleImageChange}
                  className="w-full p-3 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground"
                />
                <label
                  htmlFor="image"
                  className="absolute left-3 -top-2.5 text-sm text-muted dark:text-dark-muted bg-background dark:bg-dark-background px-1"
                >
                  Imagen del producto
                </label>
                {uploading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-background dark:bg-dark-background bg-opacity-75 rounded-lg">
                    <div className="animate-spin rounded-full h-6 w-6 border-t-2 border-primary dark:border-dark-primary"></div>
                  </div>
                )}
              </div>
              {form.imageUrl && (
                <ProductImage
                  src={form.imageUrl}
                  alt="Vista previa"
                  className="w-32 h-32 object-cover rounded-lg mt-2 col-span-full"
                />
              )}
              <div className="flex gap-4 col-span-full">
                <button
                  type="submit"
                  className={`flex-1 p-3 rounded-lg text-foreground dark:text-dark-foreground font-medium transition-all duration-300 shadow-md ${
                    uploading
                      ? 'bg-gray-400 cursor-not-allowed'
                      : 'bg-primary hover:bg-primary/90 dark:bg-dark-primary dark:hover:bg-dark-primary/90'
                  }`}
                  disabled={uploading}
                  aria-label={editingId ? 'Actualizar producto' : 'Crear producto'}
                >
                  {uploading ? 'Subiendo...' : editingId ? 'Actualizar Producto' : 'Crear Producto'}
                </button>
                {editingId && (
                  <button
                    type="button"
                    onClick={() => {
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
                    }}
                    className="flex-1 p-3 rounded-lg bg-secondary text-foreground dark:bg-dark-secondary dark:text-dark-foreground hover:bg-secondary/90 dark:hover:bg-dark-secondary/90 transition-all duration-300 shadow-md"
                    aria-label="Cancelar edición"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </div>

          <h2 className="text-2xl font-headline font-bold mb-6">Productos</h2>
          {products.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-12 animate-fade-in">
              <ShoppingCart className="w-16 h-16 text-muted dark:text-dark-muted mb-4" />
              <p className="text-lg font-semibold text-foreground dark:text-dark-foreground">
                No hay productos
              </p>
              <p className="text-muted dark:text-dark-muted">
                Agrega productos desde el formulario de arriba.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in">
              {products.map((product) => (
                <div
                  key={product.id}
                  className="bg-background dark:bg-dark-background rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow duration-300"
                >
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    fallback={illustrationFor(product.category)}
                    className="w-full h-48 object-cover rounded-lg mb-4"
                  />
                  <h3 className="text-xl font-headline font-semibold mb-2">{product.name}</h3>
                  <p className="text-muted dark:text-dark-muted">{formatPrice(product.price)}</p>
                  <p className="text-muted dark:text-dark-muted">
                    {usesStock(product)
                      ? `Stock: ${product.stock}`
                      : product.stock > 0
                        ? `Tienes ${product.stock} por día`
                        : 'Sin límite por día'}
                    {product.returnable && ' · se retira después del evento'}
                  </p>
                  <p className="text-muted dark:text-dark-muted">Categoría: {categoryLabel(product.category)}</p>
                  {product.isVegetarian && (
                    <p className="text-green-600 dark:text-green-400 flex items-center gap-1">
                      <Check className="w-4 h-4" /> Vegetariano
                    </p>
                  )}
                  {product.isCombo && (
                    <p className="text-primary dark:text-dark-primary flex items-center gap-1">
                      <Check className="w-4 h-4" /> Combo para Eventos
                    </p>
                  )}
                  <div className="mt-4 flex gap-4">
                    <button
                      onClick={() => handleEdit(product)}
                      className="flex-1 bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground px-4 py-2 rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-all duration-300 shadow-md"
                      aria-label={`Editar ${product.name}`}
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => setShowDeleteConfirm(product.id)}
                      className="flex-1 bg-red-500 text-foreground dark:bg-red-600 dark:text-dark-foreground px-4 py-2 rounded-lg hover:bg-red-600 dark:hover:bg-red-700 transition-all duration-300 shadow-md"
                      aria-label={`Eliminar ${product.name}`}
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="animate-fade-in">
          <h2 className="text-2xl font-headline font-bold mb-6">Pedidos</h2>
          <div className="mb-8 bg-background dark:bg-dark-background rounded-lg shadow-lg p-6">
            <div className="flex items-center gap-2 mb-4">
              <CalendarIcon className="w-6 h-6 text-primary dark:text-dark-primary" />
              <h3 className="text-lg font-headline font-semibold">Filtrar por Fecha</h3>
            </div>
            <Calendar
              locale="es-CL"
              onChange={setSelectedDate}
              value={selectedDate}
              className="rounded-lg shadow-md bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground border-none"
            />
            <button
              onClick={() => setSelectedDate(null)}
              className="mt-4 px-6 py-3 bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-all duration-300 shadow-md"
              aria-label="Mostrar todos los pedidos"
            >
              Mostrar Todos los Pedidos
            </button>
          </div>
          {filteredOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-12">
              <ShoppingCart className="w-16 h-16 text-muted dark:text-dark-muted mb-4" />
              <p className="text-lg font-semibold text-foreground dark:text-dark-foreground">
                No hay pedidos
              </p>
              <p className="text-muted dark:text-dark-muted">
                {selectedDate
                  ? 'No hay pedidos para esta fecha.'
                  : 'No hay pedidos registrados.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-background dark:bg-dark-background rounded-lg shadow-lg p-6 overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-secondary dark:bg-dark-secondary">
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Pedido #</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Cliente</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Email</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Fecha</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Hora</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Dirección</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Menú</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Personas</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Total</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Pago</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Estado</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((order) => (
                      <tr
                        key={order.id}
                        className="border-b border-secondary dark:border-dark-secondary hover:bg-secondary/50 dark:hover:bg-dark-secondary/50 transition-colors"
                      >
                        <td className="p-3 font-mono text-sm" title={order.id}>{orderCode(order.id)}</td>
                        <td className="p-3">{order.userName || 'Sin nombre'}</td>
                        <td className="p-3">{order.userEmail || 'Sin email'}</td>
                        <td className="p-3">{formatDate(order.eventDate)}</td>
                        <td className="p-3">{order.deliveryTime || 'Sin hora'}</td>
                        <td className="p-3">{order.address || 'Sin dirección'}</td>
                        <td className="p-3">{order.menuName || '—'}</td>
                        <td className="p-3">{order.peopleCount || 'N/A'}</td>
                        <td className="p-3">{formatPrice(order.total)}</td>
                        <td className="p-3 text-sm">
                          {paymentSummary(order).label}
                          {order.transferReportedAt && (
                            <span className="block mt-1 text-xs font-semibold text-blue-700">Transferencia informada</span>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-1 text-xs font-medium text-white rounded-full ${getStatusColor(
                              order.status
                            )}`}
                          >
                            {getStatusText(order.status)}
                          </span>
                        </td>
                        <td className="p-3">
                          <select
                            value={order.status || 'Pending'}
                            onChange={(e) => handleUpdateStatus(order.id, e.target.value)}
                            className="p-2 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary"
                            aria-label={`Actualizar estado del pedido ${orderCode(order.id)}`}
                          >
                            {statuses.map((status) => (
                              <option key={status} value={status}>
                                {getStatusText(status)}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredOrders.map((order) => (
                <div
                  key={order.id}
                  className="bg-background dark:bg-dark-background rounded-lg shadow-md p-6"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <h3 className="text-lg font-headline font-semibold mb-2">
                        Pedido {orderCode(order.id)}
                      </h3>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Cliente:</span> {order.userName || 'Sin nombre'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Email:</span> {order.userEmail || 'Sin email'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Fecha:</span> {formatDate(order.eventDate)}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Hora de entrega:</span> {order.deliveryTime || 'Sin hora'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Dirección:</span> {order.address || 'Sin dirección'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Personas:</span> {order.peopleCount || 'No especificado'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Estado:</span>{' '}
                        <span className={`inline-block px-2 py-1 text-xs font-medium text-white rounded-full ${getStatusColor(order.status)}`}>
                          {getStatusText(order.status)}
                        </span>
                      </p>
                      <p className="font-semibold mt-2">
                        Total: {formatPrice(order.total)}
                      </p>
                    </div>
                    <div className="space-y-4">
                      {order.menuName ? (
                        <div>
                          <p className="text-xs uppercase tracking-wide text-muted">{serviceLabel(order.serviceType)}</p>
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
                      <PaymentControls order={order} onSave={handleSavePayment} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="animate-fade-in">
          <h2 className="text-2xl font-headline font-bold mb-6">Pedidos</h2>
          <div className="mb-8 bg-background dark:bg-dark-background rounded-lg shadow-lg p-6">
            <div className="flex items-center gap-2 mb-4">
              <CalendarIcon className="w-6 h-6 text-primary dark:text-dark-primary" />
              <h3 className="text-lg font-headline font-semibold">Filtrar por Fecha</h3>
            </div>
            <Calendar
              locale="es-CL"
              onChange={setSelectedDate}
              value={selectedDate}
              className="rounded-lg shadow-md bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground border-none"
            />
            <button
              onClick={() => setSelectedDate(null)}
              className="mt-4 px-6 py-3 bg-primary text-foreground dark:bg-dark-primary dark:text-dark-foreground rounded-lg hover:bg-primary/90 dark:hover:bg-dark-primary/90 transition-all duration-300 shadow-md"
              aria-label="Mostrar todos los pedidos"
            >
              Mostrar Todos los Pedidos
            </button>
          </div>
          {filteredOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-12">
              <ShoppingCart className="w-16 h-16 text-muted dark:text-dark-muted mb-4" />
              <p className="text-lg font-semibold text-foreground dark:text-dark-foreground">
                No hay pedidos
              </p>
              <p className="text-muted dark:text-dark-muted">
                {selectedDate
                  ? 'No hay pedidos para esta fecha.'
                  : 'No hay pedidos registrados.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-background dark:bg-dark-background rounded-lg shadow-lg p-6 overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-secondary dark:bg-dark-secondary">
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Pedido #</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Cliente</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Email</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Fecha</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Hora</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Dirección</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Menú</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Personas</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Total</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Pago</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Estado</th>
                      <th className="p-3 text-left text-muted dark:text-dark-muted font-medium">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((order) => (
                      <tr
                        key={order.id}
                        className="border-b border-secondary dark:border-dark-secondary hover:bg-secondary/50 dark:hover:bg-dark-secondary/50 transition-colors"
                      >
                        <td className="p-3 font-mono text-sm" title={order.id}>{orderCode(order.id)}</td>
                        <td className="p-3">{order.userName || 'Sin nombre'}</td>
                        <td className="p-3">{order.userEmail || 'Sin email'}</td>
                        <td className="p-3">{formatDate(order.eventDate)}</td>
                        <td className="p-3">{order.deliveryTime || 'Sin hora'}</td>
                        <td className="p-3">{order.address || 'Sin dirección'}</td>
                        <td className="p-3">{order.menuName || '—'}</td>
                        <td className="p-3">{order.peopleCount || 'N/A'}</td>
                        <td className="p-3">{formatPrice(order.total)}</td>
                        <td className="p-3 text-sm">
                          {paymentSummary(order).label}
                          {order.transferReportedAt && (
                            <span className="block mt-1 text-xs font-semibold text-blue-700">Transferencia informada</span>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-1 text-xs font-medium text-white rounded-full ${getStatusColor(
                              order.status
                            )}`}
                          >
                            {getStatusText(order.status)}
                          </span>
                        </td>
                        <td className="p-3">
                          <select
                            value={order.status || 'Pending'}
                            onChange={(e) => handleUpdateStatus(order.id, e.target.value)}
                            className="p-2 border border-secondary dark:border-dark-secondary rounded-lg bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary"
                            aria-label={`Actualizar estado del pedido ${orderCode(order.id)}`}
                          >
                            {statuses.map((status) => (
                              <option key={status} value={status}>
                                {getStatusText(status)}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredOrders.map((order) => (
                <div
                  key={order.id}
                  className="bg-background dark:bg-dark-background rounded-lg shadow-md p-6"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <h3 className="text-lg font-headline font-semibold mb-2">
                        Pedido {orderCode(order.id)}
                      </h3>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Cliente:</span> {order.userName || 'Sin nombre'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Email:</span> {order.userEmail || 'Sin email'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Fecha:</span> {formatDate(order.eventDate)}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Hora de entrega:</span> {order.deliveryTime || 'Sin hora'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Dirección:</span> {order.address || 'Sin dirección'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Personas:</span> {order.peopleCount || 'No especificado'}
                      </p>
                      <p className="text-muted dark:text-dark-muted">
                        <span className="font-medium">Estado:</span>{' '}
                        <span className={`inline-block px-2 py-1 text-xs font-medium text-white rounded-full ${getStatusColor(order.status)}`}>
                          {getStatusText(order.status)}
                        </span>
                      </p>
                      <p className="font-semibold mt-2">
                        Total: {formatPrice(order.total)}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold mb-2">Productos:</p>
                      <ul className="space-y-2">
                        {order.items && order.items.length > 0 ? (
                          order.items.map((item, index) => (
                            <li key={index} className="flex items-center gap-2">
                              <ProductImage
                                src={item.imageUrl}
                                size="48x48"
                                alt={item.name || 'Producto'}
                                className="w-12 h-12 rounded-lg object-cover"
                              />
                              <div>
                                <p className="text-foreground dark:text-dark-foreground">{item.name}</p>
                                <p className="text-sm text-muted dark:text-dark-muted">
                                  {formatPrice(item.price)} x {item.quantity}
                                </p>
                              </div>
                            </li>
                          ))
                        ) : (
                          <li className="text-muted dark:text-dark-muted">Sin productos</li>
                        )}
                      </ul>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'menus' && <MenusAdmin products={products} />}

      {activeTab === 'payments' && <PaymentSettingsAdmin onSaved={setPaySettings} />}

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

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-background dark:bg-dark-background rounded-lg p-6 max-w-md w-full shadow-xl">
            <h3 className="text-lg font-headline font-bold mb-4">Confirmar Eliminación</h3>
            <p className="text-muted dark:text-dark-muted mb-6">
              ¿Estás seguro de que deseas eliminar este producto? Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-4">
              <button
                onClick={() => handleDelete(showDeleteConfirm)}
                className="flex-1 bg-red-500 text-foreground dark:bg-red-600 dark:text-dark-foreground px-4 py-2 rounded-lg hover:bg-red-600 dark:hover:bg-red-700 transition-all duration-300 shadow-md"
                aria-label="Confirmar eliminación"
              >
                Eliminar
              </button>
              <button
                onClick={() => setShowDeleteConfirm(null)}
                className="flex-1 bg-secondary text-foreground dark:bg-dark-secondary dark:text-dark-foreground px-4 py-2 rounded-lg hover:bg-secondary/90 dark:hover:bg-dark-secondary/90 transition-all duration-300 shadow-md"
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