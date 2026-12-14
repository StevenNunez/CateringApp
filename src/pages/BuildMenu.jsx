import { useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Minus, Plus, ChefHat, Users } from 'lucide-react';
import { AuthContext } from '../contexts/AuthContext';
import { listProducts } from '../api/backend';
import { formatPrice } from '../utils/format';
import { SERVICE_TYPES, serviceLabel, CUSTOM_MIN_PEOPLE, DEPOSIT_PERCENT } from '../shared/pricing';
import { categoryLabel } from '../constants/categories';
import { isFood } from '../shared/catalog';
import { illustrationFor } from '../utils/images';
import { readCart, chooseCustomMenu } from '../utils/cart';
import { openCartEvent } from '../components/Navbar';
import ProductImage from '../components/ProductImage';
import { portionText } from '../components/MenuItemsList';

const MAX_PORTIONS = 10;
const MAX_DISHES = 15;
/** Categorías que se muestran primero según el servicio elegido. */
const FIRST = {
  Breakfast: ['Breakfast', 'Beverages'],
  CoffeeBreak: ['Breakfast', 'Desserts', 'Beverages'],
  Lunch: ['Lunch', 'Beverages', 'Desserts'],
  Dinner: ['Dinner', 'Lunch', 'Beverages', 'Desserts'],
  Cocktail: ['Combos', 'Beverages', 'Desserts'],
};

/** El cliente arma su propio menú: elige los platos y las porciones por persona. */
export default function BuildMenu() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const saved = readCart()?.custom;
  const [serviceType, setServiceType] = useState(saved?.serviceType || 'Lunch');
  const [items, setItems] = useState(saved?.items || {});
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listProducts()
      .then((p) => setProducts(p.filter(isFood)))
      .catch((e) => toast.error('No se pudieron cargar los platos: ' + e.message))
      .finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => {
    const order = FIRST[serviceType] || [];
    const rank = (c) => (order.includes(c) ? order.indexOf(c) : order.length);
    const byCat = new Map();
    for (const p of products) byCat.set(p.category, [...(byCat.get(p.category) || []), p]);
    return [...byCat.entries()]
      .sort(([a], [b]) => rank(a) - rank(b) || categoryLabel(a).localeCompare(categoryLabel(b), 'es'))
      .map(([cat, list]) => [cat, list.sort((a, b) => a.name.localeCompare(b.name, 'es'))]);
  }, [products, serviceType]);

  const chosen = products.filter((p) => items[p.id] > 0);
  const perPerson = Math.round(chosen.reduce((s, p) => s + p.price * items[p.id], 0));

  const setPortions = (product, value) => {
    const v = Math.max(0, Math.min(MAX_PORTIONS, Math.round(value * 2) / 2));
    if (v > 0 && !items[product.id] && chosen.length >= MAX_DISHES) {
      toast.info(`Tu menú puede tener hasta ${MAX_DISHES} platos.`);
      return;
    }
    const next = { ...items };
    if (v > 0) next[product.id] = v;
    else delete next[product.id];
    setItems(next);
  };

  const continueOrder = () => {
    if (!user) {
      navigate('/login', { state: { from: location.pathname, reason: 'Inicia sesión para armar tu pedido' } });
      return;
    }
    if (chosen.length === 0) {
      toast.error('Elige al menos un plato para tu menú.');
      return;
    }
    chooseCustomMenu({ serviceType, items });
    openCartEvent();
  };

  return (
    <div className="container mx-auto px-4 py-8 md:py-16 font-sans">
      <div className="text-center max-w-2xl mx-auto mb-8">
        <ChefHat className="w-10 h-10 mx-auto text-primary mb-2" aria-hidden="true" />
        <h1 className="text-3xl md:text-4xl font-headline font-bold mb-3">Arma tu menú</h1>
        <p className="text-muted">
          Elige el servicio y los platos que quieres, con las porciones por persona. Te mostramos el precio por persona al
          instante; después indicas cuántas personas son (desde {CUSTOM_MIN_PEOPLE}), la fecha y el lugar. Pagas el{' '}
          {DEPOSIT_PERCENT}% al reservar y el resto el día de la entrega.
        </p>
      </div>

      {user?.role === 'admin' && (
        <p className="max-w-2xl mx-auto mb-6 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm text-center" role="status">
          Estás como administrador: puedes ver esta página, pero los pedidos se hacen con una cuenta de cliente.
        </p>
      )}

      <fieldset className="mb-8">
        <legend className="block w-full text-center font-semibold mb-3">1. ¿Qué servicio es?</legend>
        <div className="flex gap-2 md:gap-3 overflow-x-auto md:flex-wrap md:justify-center -mx-4 px-4 pb-1">
          {SERVICE_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setServiceType(t)}
              aria-pressed={serviceType === t}
              className={`shrink-0 px-5 py-2 rounded-full font-medium text-sm transition-colors ${
                serviceType === t ? 'bg-primary shadow-md' : 'bg-secondary hover:bg-primary/80'
              }`}
            >
              {serviceLabel(t)}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid lg:grid-cols-[1fr_320px] gap-8 items-start">
        <section aria-label="Platos">
          <h2 className="font-semibold mb-3">2. Elige los platos y las porciones por persona</h2>
          {loading ? (
            <p className="text-muted animate-pulse">Cargando platos…</p>
          ) : (
            groups.map(([cat, list]) => (
              <div key={cat} className="mb-8">
                <h3 className="text-xl font-headline font-bold mb-3">{categoryLabel(cat)}</h3>
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {list.map((p) => {
                    const q = items[p.id] || 0;
                    return (
                      <article
                        key={p.id}
                        aria-label={`Plato ${p.name}`}
                        className={`rounded-xl overflow-hidden shadow-md bg-background flex flex-col ${q ? 'ring-2 ring-primary' : ''}`}
                      >
                        <ProductImage
                          src={p.imageUrl}
                          fallback={illustrationFor(p.category)}
                          alt={p.name}
                          className="w-full h-32 object-cover"
                        />
                        <div className="p-4 flex flex-col flex-1">
                          <p className="font-semibold leading-tight">{p.name}</p>
                          <p className="text-sm text-muted line-clamp-2 mt-1">{p.description}</p>
                          <div className="mt-auto pt-3 flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold">{formatPrice(p.price)}</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPortions(p, q - 0.5)}
                                disabled={q === 0}
                                className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
                                aria-label={`Quitar media porción de ${p.name}`}
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="w-10 text-center text-sm font-medium tabular-nums" aria-live="polite">
                                {q ? portionText(q) : '0'}
                              </span>
                              <button
                                type="button"
                                onClick={() => setPortions(p, q === 0 ? 1 : q + 0.5)}
                                disabled={q >= MAX_PORTIONS}
                                className="p-1.5 bg-secondary rounded-md hover:bg-primary disabled:opacity-40"
                                aria-label={`Agregar ${q === 0 ? 'una porción' : 'media porción'} de ${p.name}`}
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </section>

        <aside className="lg:sticky lg:top-24 rounded-xl shadow-lg bg-background p-5 space-y-3" aria-label="Tu menú">
          <ProductImage src={null} fallback={illustrationFor(serviceType)} alt={serviceLabel(serviceType)} className="w-full h-28 object-cover rounded-lg" />
          <h2 className="text-lg font-headline font-bold">Tu menú · {serviceLabel(serviceType)}</h2>
          {chosen.length === 0 ? (
            <p className="text-sm text-muted">Aún no eliges platos. Usa el botón + en cada plato.</p>
          ) : (
            <ul className="text-sm space-y-1">
              {chosen.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>
                    <span className="text-muted tabular-nums">{portionText(items[p.id])} ×</span> {p.name}
                  </span>
                  <span className="text-muted">{formatPrice(p.price * items[p.id])}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end justify-between border-t border-secondary pt-3">
            <span className="text-sm text-muted inline-flex items-center gap-1">
              <Users className="w-4 h-4" /> Desde {CUSTOM_MIN_PEOPLE} personas
            </span>
            <span className="text-right">
              <span className="block text-2xl font-semibold text-primary">{formatPrice(perPerson)}</span>
              <span className="text-xs text-muted">por persona</span>
            </span>
          </div>
          {user?.role !== 'admin' && (
            <button
              type="button"
              onClick={continueOrder}
              disabled={chosen.length === 0}
              className="w-full px-4 py-3 rounded-lg bg-primary font-semibold shadow-md hover:bg-primary/90 disabled:opacity-50"
            >
              Continuar con mi pedido
            </button>
          )}
          <p className="text-xs text-muted text-center">
            ¿Prefieres algo ya armado? <Link to="/products" className="text-primary hover:underline">Ver menús de la casa</Link>
          </p>
        </aside>
      </div>
    </div>
  );
}
