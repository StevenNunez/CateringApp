/** Datos de contacto del negocio (un solo lugar para cambiarlos). */
import { BUSINESS_WHATSAPP } from '../shared/whatsapp.js';

export const CONTACT_EMAIL = 'soporte@cateringapps.com'; // TODO: correo real del negocio
export const CONTACT_PHONE = '+56 9 3093 8222';
export const CONTACT_PHONE_HREF = `tel:+${BUSINESS_WHATSAPP}`;
/** Chat de WhatsApp del negocio (sin mensaje). */
export const WHATSAPP_URL = `https://wa.me/${BUSINESS_WHATSAPP}`;

/**
 * Redes sociales. Deja la URL vacía para ocultar el ícono en el pie de página.
 * Ejemplo: instagram: 'https://instagram.com/tu_cuenta'
 */
export const SOCIAL_LINKS = {
  instagram: '',
  facebook: '',
  whatsapp: WHATSAPP_URL,
};
