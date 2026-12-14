
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, UtensilsCrossed, PartyPopper } from 'lucide-react';
import { useMenus } from '../hooks/useMenus';
import { serviceLabel, CUSTOM_MIN_PEOPLE, DEPOSIT_PERCENT } from '../shared/pricing';
import { formatPrice } from '../utils/format';
import ProductImage from '../components/ProductImage';
import { illustrationFor, menuCover } from '../utils/images';

function Home() {
  const { menus, loading, error } = useMenus();
  const featured = menus.slice(0, 3);

  useEffect(() => {
    if (error) {
      console.error('Error in Home:', error);
    }
  }, [error]);

  return (
    <div className="flex flex-col min-h-screen">
      <main className="flex-1">

        <section className="relative w-full min-h-[70vh] md:min-h-[80vh] flex items-center justify-center text-center">
          <img
            src="/landin.jpg"
            alt="Mesa de catering con comida preparada"
            className="absolute inset-0 w-full h-full object-cover"
            fetchpriority="high"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/50 to-black/60"></div>
          <div className="relative z-10 px-4 py-16 max-w-3xl animate-fade-in">
            <p className="text-sm font-semibold uppercase tracking-wider text-primary-soft">Catering Apps</p>
            <h1 className="mt-3 text-4xl md:text-6xl font-headline font-bold text-white leading-tight">
              Catering para tu evento, del menú a la mesa
            </h1>
            <p className="text-white/90 mt-5 text-lg md:text-xl leading-relaxed">
              Elige un menú o arma el tuyo, dinos cuántas personas son y reserva pagando el {DEPOSIT_PERCENT}%. Llevamos la
              comida y, si quieres, la vajilla y los garzones.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
              <Link to="/products" className="btn-primary text-base px-8 min-h-[3.25rem]">
                Ver menús
              </Link>
              <Link
                to="/arma-tu-menu"
                className="btn text-base px-8 min-h-[3.25rem] border border-white/70 text-white hover:bg-white/10"
              >
                Arma tu menú
              </Link>
            </div>
          </div>
        </section>

        <section className="py-16 md:py-20 bg-surface border-y border-line" aria-labelledby="como-funciona">
          <div className="container mx-auto px-4">
            <p className="eyebrow text-center">Fácil y sin llamadas</p>
            <h2 id="como-funciona" className="title-section text-center mt-2 mb-10">
              Cómo funciona
            </h2>
            <ol className="grid md:grid-cols-3 gap-6">
              {[
                {
                  icon: UtensilsCrossed,
                  title: 'Elige tu menú',
                  description: `Toma uno de nuestros menús o arma uno a tu medida desde ${CUSTOM_MIN_PEOPLE} personas.`,
                },
                {
                  icon: CalendarCheck,
                  title: 'Reserva la fecha',
                  description: `Elige día y hora de entrega y paga el ${DEPOSIT_PERCENT}% con Mercado Pago o transferencia.`,
                },
                {
                  icon: PartyPopper,
                  title: 'Disfruta tu evento',
                  description: 'Llegamos con todo listo para servir. El saldo se paga el día de la entrega.',
                },
              ].map((step, index) => (
                <li key={step.title} className="card p-6 flex gap-4 items-start">
                  <span
                    className="shrink-0 w-12 h-12 rounded-full bg-primary-soft text-primary-ink flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <step.icon className="w-6 h-6" />
                  </span>
                  <div>
                    <p className="eyebrow">Paso {index + 1}</p>
                    <h3 className="title-card">{step.title}</h3>
                    <p className="text-muted mt-1">{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="py-16 md:py-24">
          <div className="container mx-auto px-4">
            <h2 className="title-section text-center mb-10 animate-fade-in">Nuestros menús</h2>
            {error && (
              <div
                className="notice-danger text-center mb-6 animate-fade-in"
                role="alert"
                aria-live="assertive"
              >
                {error}
              </div>
            )}
            <div className="grid md:grid-cols-3 gap-8 animate-fade-in">
              {loading ? (
                Array.from({ length: 3 }).map((_, index) => (
                  <div
                    key={index}
                    className="card overflow-hidden"
                  >
                    <div className="w-full h-56 bg-secondary animate-pulse" />
                    <div className="p-6 space-y-3">
                      <div className="h-7 w-3/4 bg-secondary rounded animate-pulse" />
                      <div className="h-4 w-full bg-secondary rounded animate-pulse" />
                      <div className="h-4 w-1/2 bg-secondary rounded animate-pulse" />
                      <div className="mt-4 flex justify-between items-center">
                        <div className="h-6 w-1/4 bg-secondary rounded animate-pulse" />
                        <div className="h-9 w-1/3 bg-secondary rounded animate-pulse" />
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                featured.map((menu) => (
                  <div
                    key={menu.id}
                    className="card overflow-hidden hover:shadow-card-hover transition-shadow duration-300"
                    role="region"
                    aria-label={`Menú ${menu.name}`}
                  >
                    <ProductImage
                      src={menuCover(menu)}
                      fallback={illustrationFor(menu.serviceType)}
                      alt={menu.name}
                      className="w-full h-56 object-cover transition-transform duration-300 hover:scale-105"
                    />
                    <div className="p-6 space-y-2">
                      <p className="eyebrow">{serviceLabel(menu.serviceType)}</p>
                      <h3 className="title-card text-xl">{menu.name}</h3>
                      <p className="text-muted line-clamp-2">{menu.description}</p>
                      <div className="mt-4 flex justify-between items-center">
                        <span className="price text-lg">
                          {formatPrice(menu.pricePerPerson)} <span className="text-sm font-normal text-muted">por persona</span>
                        </span>
                        <Link to="/products" className="link font-medium" aria-label={`Ver el menú ${menu.name}`}>
                          Ver menú →
                        </Link>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="mt-12 flex flex-col sm:flex-row gap-3 justify-center animate-fade-in">
              <Link to="/products" className="btn-primary text-base px-8">
                Ver todos los menús
              </Link>
              <Link to="/arma-tu-menu" className="btn-secondary text-base px-8">
                ¿Ninguno te calza? Arma tu menú
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

export default Home;