
import { useState, useEffect, useContext } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { useProducts } from '../hooks/useProducts';
import { Leaf, Package, X, Search, Check } from 'lucide-react';
import { addToCart as addToCartApi, isAuthError } from '../api/backend';
import { formatPrice } from '../utils/format';
import ProductImage from '../components/ProductImage';
import { CATEGORIES, categoryLabel } from '../constants/categories';
import { openCartEvent } from '../components/Navbar';

/** Aviso de stock para el cliente (sin mostrar el número exacto del inventario). */
function StockNote({ stock }) {
  if (stock === 0) return <span className="text-sm font-medium text-red-600">Sin stock</span>;
  if (stock <= 10) return <span className="text-sm font-medium text-amber-700">¡Quedan {stock}!</span>;
  return null;
}

/** Contenido del aviso al añadir: con botón para ir directo al carrito. */
const AddedToast = ({ name }) => (
  <div className="flex items-center justify-between gap-3">
    <span>
      <strong>{name}</strong> añadido al carrito
    </span>
    <button onClick={openCartEvent} className="shrink-0 rounded bg-white/20 px-2 py-1 text-sm font-semibold hover:bg-white/30">
      Ver carrito
    </button>
  </div>
);

function ProductDetailModal({ product, user, onClose, onAddToCart }) {
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!product) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={`Detalles de ${product.name}`}
      onClick={onClose}
    >
      <div
        className="bg-background rounded-lg shadow-lg p-6 w-full max-w-lg mx-4 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-foreground hover:text-primary transition"
          aria-label="Cerrar modal"
        >
          <X className="w-6 h-6" />
        </button>
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          className="w-full h-64 object-cover rounded-lg mb-4"
        />
        <h3 className="text-2xl font-headline font-bold text-foreground mb-2">
          {product.name}
        </h3>
        <p className="text-muted mb-4">{product.description}</p>
        <p className="text-foreground mb-2">
          <span className="font-semibold">Precio:</span> {formatPrice(product.price)}
        </p>
        <p className="text-foreground mb-2">
          <span className="font-semibold">Categoría:</span> {categoryLabel(product.category)}
        </p>
        <p className="mb-2">
          <StockNote stock={product.stock} />
        </p>
        <div className="flex gap-2 mb-4">
          {product.isVegetarian && (
            <span className="flex items-center gap-1 text-green-600 text-sm">
              <Leaf className="w-4 h-4" />
              Vegetariano
            </span>
          )}
          {product.isCombo && (
            <span className="flex items-center gap-1 text-primary text-sm">
              <Package className="w-4 h-4" />
              Combo
            </span>
          )}
        </div>
        {user?.role !== 'admin' && (
          <button
            onClick={() => {
              onAddToCart(product);
              onClose();
            }}
            className={`w-full p-3 rounded-lg font-medium text-foreground transition transform hover:scale-105 shadow-md ${
              product.stock === 0
                ? 'bg-gray-400 cursor-not-allowed'
                : 'bg-primary hover:bg-primary/90'
            }`}
            disabled={product.stock === 0}
            aria-label={`Añadir ${product.name} al carrito`}
          >
            {product.stock === 0 ? 'Sin stock' : 'Añadir al Carrito'}
          </button>
        )}
      </div>
    </div>
  );
}

function Products() {
  const { user } = useContext(AuthContext);
  const { products, loading, error } = useProducts();
  const [filteredProducts, setFilteredProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [isVegetarian, setIsVegetarian] = useState(false);
  const [isCombo, setIsCombo] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [addingId, setAddingId] = useState(null);
  const [addedId, setAddedId] = useState(null);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const present = new Set(products.map((product) => product.category));
    const known = CATEGORIES.filter((c) => present.has(c));
    const others = [...present].filter((c) => c && !CATEGORIES.includes(c));
    const uniqueCategories = ['All', ...known, ...others];
    setCategories(uniqueCategories);
    setFilteredProducts(products);
  }, [products]);

  useEffect(() => {
    let filtered = products;
    if (selectedCategory !== 'All') {
      filtered = filtered.filter((product) => product.category === selectedCategory);
    }
    if (isVegetarian) {
      filtered = filtered.filter((product) => product.isVegetarian);
    }
    if (isCombo) {
      filtered = filtered.filter((product) => product.isCombo);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter((p) => `${p.name} ${p.description || ''}`.toLowerCase().includes(q));
    }
    setFilteredProducts(filtered);
  }, [selectedCategory, isVegetarian, isCombo, query, products]);

  const addToCart = async (product) => {
    const productId = product.id;
    if (!user) {
      navigate('/login', {
        state: { from: location.pathname, reason: 'Inicia sesión para añadir productos a tu carrito' },
      });
      return;
    }
    if (user.role === 'admin') {
      return;
    }
    setAddingId(productId);
    try {
      await addToCartApi(productId, 1);
      toast.success(<AddedToast name={product.name} />, { toastId: `added-${productId}` });
      window.dispatchEvent(new Event('cartUpdated'));
      setAddedId(productId);
      setTimeout(() => setAddedId((id) => (id === productId ? null : id)), 1500);
    } catch (error) {
      console.error('Error adding to cart:', error);
      if (isAuthError(error)) {
        toast.info('Sesión expirada, por favor inicia sesión nuevamente.');
        navigate('/login');
        return;
      }
      toast.error('Error al añadir al carrito: ' + error.message);
    } finally {
      setAddingId(null);
    }
  };

  const resetFilters = () => {
    setSelectedCategory('All');
    setIsVegetarian(false);
    setIsCombo(false);
    setQuery('');
  };

  const openProductModal = (product) => {
    setSelectedProduct(product);
    setIsProductModalOpen(true);
  };

  const closeProductModal = () => {
    setIsProductModalOpen(false);
    setSelectedProduct(null);
  };


  return (
    <div className="container mx-auto px-4 py-8 md:py-16 font-sans bg-background text-foreground">
      <h2 className="text-3xl md:text-4xl font-headline font-bold text-center mb-6 md:mb-10 animate-fade-in">
        Nuestro Menú
      </h2>
      {error && (
        <div
          className="mb-8 p-4 bg-red-100 text-red-500 rounded-lg text-center animate-fade-in"
          role="alert"
          aria-live="assertive"
        >
          {error}
        </div>
      )}
      <div className="relative max-w-md mx-auto mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar un plato…"
          aria-label="Buscar en el menú"
          className="w-full pl-10 pr-3 py-3 rounded-full border border-secondary bg-white/60 focus:ring-2 focus:ring-primary focus:outline-none"
        />
      </div>
      {/* En el celular las categorías se deslizan en una sola fila. */}
      <div className="flex gap-2 md:gap-3 mb-4 md:mb-6 overflow-x-auto md:flex-wrap md:justify-center -mx-4 px-4 pb-1 [scrollbar-width:none]">
        {categories.map((category) => (
          <button
            key={category}
            onClick={() => setSelectedCategory(category)}
            className={`shrink-0 px-5 py-2 rounded-full font-medium text-sm transition-colors duration-300 ${
              selectedCategory === category
                ? 'bg-primary text-foreground shadow-md'
                : 'bg-secondary text-foreground hover:bg-primary/80'
            }`}
            aria-label={`Filtrar por categoría ${categoryLabel(category)}`}
            aria-pressed={selectedCategory === category}
          >
            {categoryLabel(category)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 mb-3 text-sm md:text-base">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={isVegetarian}
            onChange={(e) => setIsVegetarian(e.target.checked)}
            className="h-5 w-5 text-primary focus:ring-2 focus:ring-primary rounded appearance-none border-2 border-secondary checked:bg-primary checked:border-transparent transition-transform duration-200"
            aria-label="Filtrar por opciones vegetarianas"
          />
          <span className="text-muted flex items-center gap-1">
            <Leaf className="w-4 h-4 text-green-600" />
            Opciones Vegetarianas
          </span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={isCombo}
            onChange={(e) => setIsCombo(e.target.checked)}
            className="h-5 w-5 text-primary focus:ring-2 focus:ring-primary rounded appearance-none border-2 border-secondary checked:bg-primary checked:border-transparent transition-transform duration-200"
            aria-label="Filtrar por combos para eventos"
          />
          <span className="text-muted flex items-center gap-1">
            <Package className="w-4 h-4 text-primary" />
            Combos para Eventos
          </span>
        </label>
      </div>
      {!loading && (
        <p className="text-center text-sm text-muted mb-6" aria-live="polite">
          {filteredProducts.length === products.length
            ? `${products.length} productos`
            : `${filteredProducts.length} de ${products.length} productos`}
        </p>
      )}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in"
        key={`${selectedCategory}-${isVegetarian}-${isCombo}-${query ? 'q' : ''}`}
      >
        {loading ? (
          Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="bg-background rounded-xl shadow-md overflow-hidden animate-pulse"
            >
              <div className="w-full h-56 bg-secondary" />
              <div className="p-6 space-y-3">
                <div className="h-7 w-3/4 bg-secondary rounded" />
                <div className="h-4 w-full bg-secondary rounded" />
                <div className="h-4 w-1/2 bg-secondary rounded" />
                <div className="mt-4 flex justify-between items-center">
                  <div className="h-6 w-1/4 bg-secondary rounded" />
                  <div className="h-9 w-1/3 bg-secondary rounded" />
                </div>
              </div>
            </div>
          ))
        ) : filteredProducts.length === 0 ? (
          <div className="col-span-full flex flex-col items-center justify-center py-12 text-center animate-fade-in">
            <p className="text-xl font-headline font-semibold text-foreground mb-4">
              No hay productos que coincidan con los filtros seleccionados
            </p>
            <p className="text-muted mb-6">
              Intenta cambiar los filtros o explora todas las categorías.
            </p>
            <button
              onClick={resetFilters}
              className="px-6 py-3 bg-primary text-foreground rounded-lg hover:bg-primary/90 transition-shadow duration-300 shadow-md"
              aria-label="Restablecer filtros"
            >
              Restablecer Filtros
            </button>
          </div>
        ) : (
          filteredProducts.map((product) => (
            <div
              key={product.id}
              className="bg-background rounded-xl shadow-md hover:shadow-lg transition-shadow duration-300 overflow-hidden"
              role="region"
              aria-label={`Producto ${product.name}`}
            >
              <div className="relative overflow-hidden">
                <ProductImage
                  src={product.imageUrl}
                  alt={product.name}
                  loading="lazy"
                  className="w-full h-56 object-cover transition-transform duration-300 hover:scale-105 cursor-pointer"
                  onClick={() => openProductModal(product)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && openProductModal(product)}
                />
                {product.stock === 0 && (
                  <span className="absolute top-2 right-2 px-3 py-1 text-sm font-medium text-white bg-gray-600 rounded-full">
                    Sin stock
                  </span>
                )}
                <span className="absolute top-2 left-2 px-2.5 py-0.5 text-xs font-medium bg-background/90 text-foreground rounded-full">
                  {categoryLabel(product.category)}
                </span>
              </div>
              <div className="p-6 space-y-2">
                <h3 className="text-xl font-headline font-bold text-foreground">
                  {product.name}
                </h3>
                <p className="text-muted line-clamp-2">{product.description}</p>
                <div className="flex gap-2">
                  {product.isVegetarian && (
                    <span className="flex items-center gap-1 text-green-600 text-sm">
                      <Leaf className="w-4 h-4" />
                      Vegetariano
                    </span>
                  )}
                  {product.isCombo && (
                    <span className="flex items-center gap-1 text-primary text-sm">
                      <Package className="w-4 h-4" />
                      Combo
                    </span>
                  )}
                  {product.stock > 0 && <StockNote stock={product.stock} />}
                </div>
                <div className="mt-4 flex justify-between items-center">
                  <span className="text-lg font-semibold text-primary">
                    {formatPrice(product.price)}
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => openProductModal(product)}
                      className="px-4 py-2 rounded-lg font-medium text-foreground bg-secondary hover:bg-secondary/90 transition-shadow duration-300 shadow-sm"
                      aria-label={`Ver detalles de ${product.name}`}
                    >
                      Ver Detalles
                    </button>
                    {user?.role !== 'admin' && (
                      <button
                        onClick={() => addToCart(product)}
                        className={`min-w-[5.5rem] px-4 py-2 rounded-lg font-medium text-foreground transition-colors duration-300 ${
                          product.stock === 0
                            ? 'bg-gray-300 text-gray-600 cursor-not-allowed'
                            : addedId === product.id
                              ? 'bg-accent text-white'
                              : 'bg-primary hover:bg-primary/90 shadow-md'
                        }`}
                        disabled={product.stock === 0 || addingId === product.id}
                        aria-label={`Añadir ${product.name} al carrito`}
                      >
                        {product.stock === 0 ? (
                          'Sin stock'
                        ) : addingId === product.id ? (
                          'Añadiendo…'
                        ) : addedId === product.id ? (
                          <span className="inline-flex items-center gap-1"><Check className="w-4 h-4" />Listo</span>
                        ) : (
                          'Añadir'
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      {isProductModalOpen && (
        <ProductDetailModal
          product={selectedProduct}
          user={user}
          onClose={closeProductModal}
          onAddToCart={addToCart}
        />
      )}
    </div>
  );
}

export default Products;