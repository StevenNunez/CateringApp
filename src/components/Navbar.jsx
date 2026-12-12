import { useContext, useState, useEffect } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { ShoppingCart, Menu, X, LogOut } from 'lucide-react';
import { toast } from 'react-toastify';
import CartModal from './CartModal';
import { getCartCount } from '../api/backend';

/** Abre el carrito desde cualquier parte: window.dispatchEvent(new Event('openCart')). */
export const openCartEvent = () => window.dispatchEvent(new Event('openCart'));

const linkClass = ({ isActive }) =>
  `text-base font-medium transition-colors duration-200 hover:text-primary ${
    isActive ? 'text-primary underline underline-offset-8 decoration-2' : 'text-foreground'
  }`;

function Navbar() {
  const { user, logout } = useContext(AuthContext);
  const [cartCount, setCartCount] = useState(0);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const isClient = !!user && user.role !== 'admin';

  // Cerrar el menú del celular al cambiar de página.
  useEffect(() => setIsMenuOpen(false), [location.pathname]);

  useEffect(() => {
    const fetchCartCount = async () => {
      if (!isClient) {
        setCartCount(0);
        return;
      }
      try {
        setCartCount(await getCartCount());
      } catch (error) {
        // El contador es secundario: no molestamos al usuario con un toast.
        console.error('Error fetching cart count:', error);
      }
    };
    const onOpenCart = () => openCart();

    fetchCartCount();
    window.addEventListener('cartUpdated', fetchCartCount);
    window.addEventListener('openCart', onOpenCart);
    return () => {
      window.removeEventListener('cartUpdated', fetchCartCount);
      window.removeEventListener('openCart', onOpenCart);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleLogout = async () => {
    try {
      await logout();
      toast.success('Sesión cerrada');
      navigate('/');
    } catch (error) {
      toast.error('Error al cerrar sesión: ' + error.message);
    }
  };

  function openCart() {
    if (!user) {
      navigate('/login', { state: { from: location.pathname, reason: 'Inicia sesión para ver tu carrito' } });
      return;
    }
    if (user.role === 'admin') {
      toast.info('Los administradores no usan el carrito.');
      return;
    }
    setIsCartOpen(true);
  }

  const links = !user
    ? [
        { to: '/', label: 'Inicio', end: true },
        { to: '/products', label: 'Menú' },
        { to: '/contact', label: 'Contacto' },
      ]
    : user.role === 'admin'
      ? [{ to: '/admin', label: 'Panel de Administración' }]
      : [
          { to: '/', label: 'Inicio', end: true },
          { to: '/products', label: 'Menú' },
          { to: '/orders', label: 'Mis Pedidos' },
        ];

  const cartButton = isClient && (
    <button
      onClick={openCart}
      className="relative p-2 text-foreground hover:text-primary transition-colors duration-200"
      aria-label={`Abrir carrito con ${cartCount} ítems`}
    >
      <ShoppingCart className="w-6 h-6" />
      {cartCount > 0 && (
        <span className="absolute -top-0.5 -right-1 min-w-5 h-5 px-1 bg-primary text-white text-xs font-bold rounded-full flex items-center justify-center">
          {cartCount > 99 ? '99+' : cartCount}
        </span>
      )}
    </button>
  );

  const accountActions = user ? (
    <button
      onClick={handleLogout}
      className="flex items-center gap-1.5 text-base font-medium text-muted hover:text-red-600 transition-colors duration-200"
      aria-label="Cerrar sesión"
    >
      <LogOut className="w-4 h-4" />
      Cerrar Sesión
    </button>
  ) : (
    <>
      <NavLink to="/login" className={linkClass} aria-label="Iniciar sesión">
        Iniciar Sesión
      </NavLink>
      <Link
        to="/signup"
        className="px-4 py-2 rounded-lg bg-primary text-foreground font-medium hover:bg-primary/90 transition-colors"
        aria-label="Registrarse"
      >
        Registrarse
      </Link>
    </>
  );

  return (
    <>
      <nav className="bg-background/95 backdrop-blur text-foreground px-4 py-3 border-b border-secondary shadow-sm sticky top-0 z-40">
        <div className="container mx-auto flex justify-between items-center gap-4">
          <Link
            to={user?.role === 'admin' ? '/admin' : '/'}
            className="text-2xl font-bold font-headline text-primary"
            aria-label="Ir a la página principal"
          >
            Catering Apps
          </Link>

          <div className="hidden md:flex items-center gap-7">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end} className={linkClass}>
                {l.label}
              </NavLink>
            ))}
            {cartButton}
            {user && <span className="h-6 w-px bg-secondary" aria-hidden="true" />}
            {accountActions}
          </div>

          {/* En el celular el carrito queda siempre a mano, fuera del menú. */}
          <div className="flex md:hidden items-center gap-1">
            {cartButton}
            <button
              className="p-2 rounded-lg hover:bg-secondary transition-colors duration-200"
              onClick={() => setIsMenuOpen((v) => !v)}
              aria-label={isMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
              aria-expanded={isMenuOpen}
              aria-controls="mobile-menu"
            >
              {isMenuOpen ? <X className="w-7 h-7" /> : <Menu className="w-7 h-7" />}
            </button>
          </div>
        </div>

        {isMenuOpen && (
          <div id="mobile-menu" className="md:hidden mt-3 border-t border-secondary animate-slide-in">
            <div className="flex flex-col items-center gap-5 py-6">
              {links.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} className={linkClass}>
                  {l.label}
                </NavLink>
              ))}
              {accountActions}
            </div>
          </div>
        )}
      </nav>
      <CartModal isOpen={isCartOpen} onClose={() => setIsCartOpen(false)} />
    </>
  );
}

export default Navbar;
