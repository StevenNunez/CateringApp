import { Link } from 'react-router-dom';
import { Mail, Phone, Clock, UtensilsCrossed } from 'lucide-react';
import { CONTACT_EMAIL, CONTACT_PHONE, CONTACT_PHONE_HREF } from '../constants/contact';

function Contact() {
  return (
    <div className="container mx-auto px-4 py-16 font-sans text-foreground">
      <h2 className="text-4xl font-headline font-bold text-center mb-4">Contáctanos</h2>
      <p className="text-muted text-center max-w-xl mx-auto mb-10">
        ¿Dudas sobre un pedido, un menú especial o un evento grande? Escríbenos o llámanos y te ayudamos a planificarlo.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 max-w-2xl mx-auto">
        <a
          href={`mailto:${CONTACT_EMAIL}`}
          className="flex items-center gap-4 rounded-xl bg-white/60 p-5 shadow-sm hover:shadow-md transition-shadow"
        >
          <span className="rounded-full bg-primary/15 p-3 text-primary"><Mail className="w-6 h-6" /></span>
          <span>
            <span className="block text-sm text-muted">Correo</span>
            <span className="font-medium break-all">{CONTACT_EMAIL}</span>
          </span>
        </a>
        <a
          href={CONTACT_PHONE_HREF}
          className="flex items-center gap-4 rounded-xl bg-white/60 p-5 shadow-sm hover:shadow-md transition-shadow"
        >
          <span className="rounded-full bg-primary/15 p-3 text-primary"><Phone className="w-6 h-6" /></span>
          <span>
            <span className="block text-sm text-muted">Teléfono / WhatsApp</span>
            <span className="font-medium">{CONTACT_PHONE}</span>
          </span>
        </a>
      </div>
      <div className="max-w-2xl mx-auto mt-6 flex items-start gap-3 rounded-xl bg-secondary p-5 text-sm">
        <Clock className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        <p>
          Entregamos entre las 10:00 y las 20:00. Para pedidos del mismo día, pide con al menos 2 horas de
          anticipación.
        </p>
      </div>
      <div className="text-center mt-10">
        <Link
          to="/products"
          className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-foreground rounded-lg font-medium hover:bg-primary/90 shadow-md"
        >
          <UtensilsCrossed className="w-5 h-5" />
          Ver el menú
        </Link>
      </div>
    </div>
  );
}

export default Contact;
