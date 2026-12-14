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
    <div className="container mx-auto px-4 py-10 md:py-14">
      <h1 className="title-page text-center mb-3 animate-fade-in">Nuestros menús</h1>
      <p className="lead text-center max-w-2xl mx-auto mb-8">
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
          <div key={title} className="rounded-lg border border-line bg-surface p-3 text-center">
            <Icon className="w-6 h-6 mx-auto text-primary-ink mb-1" aria-hidden="true" />
            <p className="font-semibold">{title}</p>
            <p className="text-xs text-muted">{hint}</p>
          </div>
        ))}
      </section>
      <div className="max-w-2xl mx-auto mb-6 flex flex-col sm:flex-row items-center justify-center gap-3 text-center">
        <span className="text-sm">¿Quieres elegir tú los platos?</span>
        <Link to="/arma-tu-menu" className="btn-secondary">
          Arma tu propio menú
        </Link>
      </div>
      {user?.role === 'admin' && (
        <p className="notice-warning max-w-2xl mx-auto mb-6 text-sm text-center" role="status">
          Estás como administrador: ves los menús como los ven los clientes. Los pedidos se hacen con una cuenta de cliente;
          los menús se editan en el <Link to="/admin" className="underline font-semibold">panel</Link>.
        </p>
      )}
      {error && (
        <div className="notice-danger mb-8 text-center" role="alert">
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
          className="input rounded-full pl-10"
        />
      </div>
      <div className="flex gap-2 md:gap-3 mb-8 overflow-x-auto md:flex-wrap md:justify-center -mx-4 px-4 pb-1 scrollbar-none">
        {types.map((t) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={`shrink-0 min-h-[2.75rem] px-5 ${type === t ? 'chip-active shadow-sm' : 'chip hover:bg-primary-soft'}`}
            aria-pressed={type === t}
          >
            {t === 'All' ? 'Todos' : serviceLabel(t)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card overflow-hidden animate-pulse">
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
            <p className="title-card text-xl mb-4">No hay menús que coincidan</p>
            <button
              onClick={() => {
                setType('All');
                setQuery('');
              }}
              className="btn-primary"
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
                className={`card flex flex-col hover:shadow-card-hover transition-shadow overflow-hidden ${
                  selected ? 'ring-2 ring-primary-ink' : ''
                }`}
                aria-label={`Menú ${menu.name}`}
              >
                <div className="relative">
                  <ProductImage src={cover} fallback={illustrationFor(menu.serviceType)} alt={menu.name} loading="lazy" className="w-full h-48 object-cover" />
                  <span className="badge absolute top-2 left-2 bg-surface/95 text-foreground">
                    {serviceLabel(menu.serviceType)}
                  </span>
                  {selected && (
                    <span className="badge bg-primary text-foreground absolute top-2 right-2">
                      <Check className="w-3.5 h-3.5" /> En tu pedido
                    </span>
                  )}
                </div>
                <div className="flex flex-col flex-1 p-5 sm:p-6">
                  <h3 className="title-card text-xl">{menu.name}</h3>
                  {menu.description && <p className="text-muted mt-1">{menu.description}</p>}
                  <p className="mt-4 mb-1 text-sm font-semibold">Incluye por persona:</p>
                  <MenuItemsList items={menu.items} />
                  <div className="mt-auto pt-5 flex items-end justify-between gap-3">
                    <div>
                      <p className="price text-2xl leading-none">{formatPrice(menu.pricePerPerson)}</p>
                      <p className="text-xs text-muted mt-1">por persona</p>
                      <p className="text-xs text-muted mt-1 inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> Desde {menu.minPeople} personas
                      </p>
                    </div>
                    {user?.role !== 'admin' &&
                      (selected ? (
                        <button
                          onClick={openCartEvent}
                          className="btn bg-accent-ink text-white hover:bg-accent-ink/90"
                        >
                          Ver mi pedido
                        </button>
                      ) : (
                        <button
                          onClick={() => choose(menu)}
                          className="btn-primary"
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
