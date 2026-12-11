import { defineStorage } from '@aws-amplify/backend';

/** Imágenes de productos: cualquiera las ve, solo admin las sube o borra. */
export const storage = defineStorage({
  name: 'cateringappImages',
  access: (allow) => ({
    'products/*': [
      allow.guest.to(['read']),
      allow.authenticated.to(['read']),
      allow.groups(['admin']).to(['read', 'write', 'delete']),
    ],
  }),
});
