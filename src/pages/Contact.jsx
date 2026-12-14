import { Link } from 'react-router-dom';
import { Mail, Phone, Clock, UtensilsCrossed } from 'lucide-react';
import { CONTACT_EMAIL, CONTACT_PHONE, CONTACT_PHONE_HREF } from '../constants/contact';

function Contact() {
  return (
    <div className="container mx-auto px-4 py-10 md:py-14">
      <h1 className="title-page text-center mb-4">Contáctanos</h1>
      <p className="lead text-center max-w-xl mx-auto mb-10">
        ¿Dudas sobre un pedido, un menú especial o un evento grande? Escríbenos o llámanos y te ayudamos a planificarlo.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 max-w-2xl mx-auto">
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="card flex items-center gap-4 p-5 hover:shadow-card-hover transition-shadow"
        >
          <span className="rounded-full bg-primary-soft p-3 text-primary-ink"><Mail className="w-6 h-6" /></span>
          <span>
            <span className="block text-sm text-muted">Correo</span>
            <span className="font-medium break-all">{CONTACT_EMAIL}</span>
          </span>
        </a>
        <a
          href={CONTACT_PHONE_HREF}
          className="card flex items-center gap-4 p-5 hover:shadow-card-hover transition-shadow"
        >
          <span className="rounded-full bg-primary-soft p-3 text-primary-ink"><Phone className="w-6 h-6" /></span>
          <span>
            <span className="block text-sm text-muted">Teléfono / WhatsApp</span>
            <span className="font-medium">{CONTACT_PHONE}</span>
          </span>
        </a>
      </div>
      <div className="max-w-2xl mx-auto mt-6 flex items-start gap-3 rounded-card bg-secondary p-5 text-sm">
        <Clock className="w-5 h-5 text-primary-ink shrink-0 mt-0.5" />
        <p>
          Entregamos entre las 10:00 y las 20:00. Para pedidos del mismo día, pide con al menos 2 horas de
          anticipación.
        </p>
      </div>
      <div className="text-center mt-10">
        <Link
          to="/products"
          className="btn-primary"
        >
          <UtensilsCrossed className="w-5 h-5" />
          Ver el menú
        </Link>
      </div>
    </div>
  );
}

export default Contact;
