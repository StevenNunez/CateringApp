import { defineAuth } from '@aws-amplify/backend';

/**
 * Login con correo y contraseña (Amazon Cognito).
 * Los administradores pertenecen al grupo "admin".
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: 'CODE',
      verificationEmailSubject: 'Tu código de verificación de CateringApp',
      verificationEmailBody: (createCode) =>
        `Hola! Tu código para activar tu cuenta de CateringApp es: ${createCode()}`,
    },
  },
  userAttributes: {
    fullname: { mutable: true, required: false },
  },
  groups: ['admin'],
});
