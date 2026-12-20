import { Link } from 'react-router-dom';
import { useContext } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { Mail, Phone, Instagram, Facebook, MessageCircle } from 'lucide-react';
import { CONTACT_EMAIL, CONTACT_PHONE, CONTACT_PHONE_HREF, SOCIAL_LINKS } from '../constants/contact';

const SOCIAL = [
  { key: 'instagram', label: 'Instagram', Icon: Instagram },
  { key: 'facebook', label: 'Facebook', Icon: Facebook },
  { key: 'whatsapp', label: 'WhatsApp', Icon: MessageCircle },
].filter((s) => SOCIAL_LINKS[s.key]);

const linkClass = 'text-foreground hover:text-primary-ink transition-colors duration-200';

function Footer() {
  const { user } = useContext(AuthContext);
  const currentYear = new Date().getFullYear();
  const isAdmin = user?.role === 'admin';

  const nav = [
    { to: '/', label: 'Inicio' },
    { to: '/products', label: 'Menús' },
    ...(isAdmin ? [] : [{ to: '/arma-tu-menu', label: 'Arma tu menú' }]),
    ...(user && !isAdmin ? [{ to: '/orders', label: 'Mis pedidos' }] : []),
    ...(isAdmin ? [{ to: '/admin', label: 'Panel de administración' }] : []),
    { to: '/contact', label: 'Contacto' },
  ];

  return (
    <footer className="bg-surface border-t border-line pt-12 pb-24 print:hidden">
      <div className="container mx-auto px-4">
        <div className={`grid grid-cols-1 gap-8 ${SOCIAL.length ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          <div>
            <h3 className="title-card mb-3">Contáctanos</h3>
            <p className="text-muted mb-4">Te ayudamos a planificar la comida de tu próximo evento.</p>
            <ul className="space-y-2">
              <li className="flex items-center gap-2">
                <Mail className="w-5 h-5 text-primary-ink" aria-hidden="true" />
                <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>
                  {CONTACT_EMAIL}
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Phone className="w-5 h-5 text-primary-ink" aria-hidden="true" />
                <a href={CONTACT_PHONE_HREF} className={linkClass}>
                  {CONTACT_PHONE}
                </a>
              </li>
            </ul>
          </div>

          <nav aria-label="Pie de página">
            <h3 className="title-card mb-3">Navegación</h3>
            <ul className="space-y-2">
              {nav.map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className={linkClass}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {SOCIAL.length > 0 && (
            <div>
              <h3 className="title-card mb-3">Síguenos</h3>
              <div className="flex gap-2">
                {SOCIAL.map(({ key, label, Icon }) => (
                  <a
                    key={key}
                    href={SOCIAL_LINKS[key]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-ghost w-11 px-0"
                    aria-label={`Visitar nuestro ${label}`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="mt-8 pt-8 border-t border-line text-center text-sm text-muted">
          <p>
            &copy; {currentYear} Catering Apps. Todos los derechos reservados. Hecho por{' '}
            <a
              href="https://github.com/StevenNunez?tab=repositories"
              target="_blank"
              rel="noopener noreferrer"
              className="link"
            >
              Steven Nuñez
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
