import { useContext } from 'react';
import { MessageCircle } from 'lucide-react';
import { AuthContext } from '../contexts/AuthContext';
import { waLink, BUSINESS_WHATSAPP, customerQuestion } from '../shared/whatsapp';

/** Botón flotante para que el cliente escriba por WhatsApp (no se muestra al admin). */
export default function WhatsAppButton() {
  const { user } = useContext(AuthContext);
  if (user?.role === 'admin') return null;
  return (
    <a
      href={waLink(BUSINESS_WHATSAPP, customerQuestion(null))}
      target="_blank"
      rel="noopener noreferrer"
      className="fixed bottom-4 right-4 z-30 print:hidden inline-flex items-center gap-2 rounded-full bg-success text-white shadow-card-hover h-12 px-3 sm:h-14 sm:px-4 font-semibold hover:bg-success/90 transition-colors"
      aria-label="Escríbenos por WhatsApp"
    >
      <MessageCircle className="w-6 h-6" aria-hidden="true" />
      <span className="hidden sm:inline">WhatsApp</span>
    </a>
  );
}
