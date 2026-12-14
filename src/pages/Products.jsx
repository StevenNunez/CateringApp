import { useState, useEffect, useContext, useMemo } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { Check, Users, Search, ChefHat, Truck, UtensilsCrossed, ConciergeBell } from 'lucide-react';
import { useMenus } from '../hooks/useMenus';
import { formatPrice } from '../utils/format';
import ProductImage from '../components/ProductImage';
import { SERVICE_TYPES, serviceLabel, DEPOSIT_PERCENT } from '../shared/pricing';
import { readCart, chooseMenu } from '../utils/cart';
import { openCartEvent } from '../components/Navbar';
import MenuItemsList from '../components/MenuItemsList';
import { illustrationFor, menuCover } from '../utils/images';

function Products() {
  const { user } = useContext(AuthContext);
  const { menus, loading, error } = useMenus();
  const [type, setType] = useState('All');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(() => readCart()?.menuId || null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const sync = () => setSelectedId(readCart()?.menuId || null);
    window.addEventListener('cartUpdated', sync);
    return () => window.removeEventListener('cartUpdated', sync);
  }, []);

  const types = useMemo(() => {
    const present = new Set(menus.map((m) => m.serviceType));
    return ['All', ...SERVICE_TYPES.filter((t) => present.has(t))];
  }, [menus]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return menus.filter(
      (m) =>
        (type === 'All' || m.serviceType === type) &&
        (!q || `${m.name} ${m.description} ${m.items.map((i) => i.product?.name).join(' ')}`.toLowerCase().includes(q))
    );
  }, [menus, type, query]);

  const choose = (menu) => {
    if (!user) {
      navigate('/login', { state: { from: location.pathname, reason: 'Inicia sesión para armar tu pedido' } });
      return;
    }
    const prev = readCart()?.menuId;
    chooseMenu(menu);
    if (prev && prev !== menu.id) toast.info(`Cambiaste tu pedido al menú "${menu.name}".`);
    openCartEvent();
  };

  return (
    <div className="container mx-auto px-4 py-8 md:py-16 font-sans bg-background text-foreground">
      <h2 className="text-3xl md:text-4xl font-headline font-bold text-center mb-3 animate-fade-in">Nuestros Menús</h2>
      <p className="text-center text-muted max-w-2xl mx-auto mb-8">
        Elige el servicio y el menú para tu evento. Después indicas cuántas personas son, cómo se sirve, la fecha y el
        lugar. Pagas el {DEPOSIT_PERCENT}% al reservar y el resto el día de la entrega.
      </p>
      <section aria-label="Qué incluye" className="max-w-3xl mx-auto mb-8 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        {[
          [ChefHat, 'Comida lista para servir', 'Incluida en el menú'],
          [Truck, 'Entrega en tu dirección', 'Incluida, a la hora que elijas'],
          [UtensilsCrossed, 'Vajilla y manteles', 'Opcional: desechables o vajilla completa'],
          [ConciergeBell, 'Bebidas y garzones', 'Opcional: los sumas al pedir'],
        ].map(([Icon, title, hint]) => (
          <div key={title} className="rounded-lg border border-secondary p-3 text-center">
            <Icon className="w-6 h-6 mx-auto text-primary mb-1" aria-hidden="true" />
            <p className="font-semibold">{title}</p>
            <p className="text-xs text-muted">{hint}</p>
          </div>
        ))}
      </section>
      <div className="max-w-2xl mx-auto mb-6 flex flex-col sm:flex-row items-center justify-center gap-3 text-center">
        <span className="text-sm">¿Quieres elegir tú los platos?</span>
        <Link to="/arma-tu-menu" className="px-4 py-2 rounded-full border-2 border-primary font-semibold hover:bg-primary">
          Arma tu propio menú
        </Link>
      </div>
      {user?.role === 'admin' && (
        <p className="max-w-2xl mx-auto mb-6 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm text-center" role="status">
          Estás como administrador: ves los menús como los ven los clientes. Los pedidos se hacen con una cuenta de cliente;
          los menús se editan en el <Link to="/admin" className="underline font-semibold">panel</Link>.
        </p>
      )}
      {error && (
        <div className="mb-8 p-4 bg-red-100 text-red-600 rounded-lg text-center" role="alert">
          {error}
        </div>
      )}
      <div className="relative max-w-md mx-auto mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar un menú o un plato…"
          aria-label="Buscar en los menús"
          className="w-full pl-10 pr-3 py-3 rounded-full border border-secondary bg-white/60 focus:ring-2 focus:ring-primary focus:outline-none"
        />
      </div>
      <div className="flex gap-2 md:gap-3 mb-8 overflow-x-auto md:flex-wrap md:justify-center -mx-4 px-4 pb-1 [scrollbar-width:none]">
        {types.map((t) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={`shrink-0 px-5 py-2 rounded-full font-medium text-sm transition-colors duration-300 ${
              type === t ? 'bg-primary text-foreground shadow-md' : 'bg-secondary text-foreground hover:bg-primary/80'
            }`}
            aria-pressed={type === t}
          >
            {t === 'All' ? 'Todos' : serviceLabel(t)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-xl shadow-md overflow-hidden animate-pulse">
              <div className="h-48 bg-secondary" />
              <div className="p-6 space-y-3">
                <div className="h-7 w-2/3 bg-secondary rounded" />
                <div className="h-4 w-full bg-secondary rounded" />
                <div className="h-4 w-1/2 bg-secondary rounded" />
              </div>
            </div>
          ))
        ) : visible.length === 0 ? (
          <div className="col-span-full text-center py-12">
            <p className="text-xl font-headline font-semibold mb-4">No hay menús que coincidan</p>
            <button
              onClick={() => {
                setType('All');
                setQuery('');
              }}
              className="px-6 py-3 bg-primary rounded-lg shadow-md hover:bg-primary/90"
            >
              Ver todos los menús
            </button>
          </div>
        ) : (
          visible.map((menu) => {
            const selected = selectedId === menu.id;
            const cover = menuCover(menu);
            return (
              <article
                key={menu.id}
                className={`flex flex-col bg-background rounded-xl shadow-md hover:shadow-lg transition-shadow overflow-hidden ${
                  selected ? 'ring-2 ring-primary' : ''
                }`}
                aria-label={`Menú ${menu.name}`}
              >
                <div className="relative">
                  <ProductImage src={cover} fallback={illustrationFor(menu.serviceType)} alt={menu.name} loading="lazy" className="w-full h-48 object-cover" />
                  <span className="absolute top-2 left-2 px-2.5 py-0.5 text-xs font-medium bg-background/90 rounded-full">
                    {serviceLabel(menu.serviceType)}
                  </span>
                  {selected && (
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold bg-primary rounded-full">
                      <Check className="w-3.5 h-3.5" /> En tu pedido
                    </span>
                  )}
                </div>
                <div className="flex flex-col flex-1 p-6">
                  <h3 className="text-xl font-headline font-bold">{menu.name}</h3>
                  {menu.description && <p className="text-muted mt-1">{menu.description}</p>}
                  <p className="mt-4 mb-1 text-sm font-semibold">Incluye por persona:</p>
                  <MenuItemsList items={menu.items} />
                  <div className="mt-auto pt-5 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-2xl font-semibold text-primary leading-none">{formatPrice(menu.pricePerPerson)}</p>
                      <p className="text-xs text-muted mt-1">por persona</p>
                      <p className="text-xs text-muted mt-1 inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> Desde {menu.minPeople} personas
                      </p>
                    </div>
                    {user?.role !== 'admin' &&
                      (selected ? (
                        <button
                          onClick={openCartEvent}
                          className="px-4 py-2 rounded-lg font-medium bg-accent text-white shadow-md"
                        >
                          Ver mi pedido
                        </button>
                      ) : (
                        <button
                          onClick={() => choose(menu)}
                          className="px-4 py-2 rounded-lg font-medium bg-primary hover:bg-primary/90 shadow-md"
                          aria-label={`Elegir el menú ${menu.name}`}
                        >
                          Elegir este menú
                        </button>
                      ))}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

export default Products;
