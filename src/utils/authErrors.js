/** Traduce los errores de Cognito / Amplify a mensajes para el usuario. */
export function authErrorMessage(err, fallback = 'Ocurrió un error. Inténtalo de nuevo.') {
  const code = err?.name || err?.code || '';
  switch (code) {
    case 'NotAuthorizedException':
      return /attempts exceeded/i.test(err?.message || '')
        ? 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.'
        : 'Correo o contraseña incorrectos';
    case 'UserNotFoundException':
      return 'Correo o contraseña incorrectos';
    case 'UserNotConfirmedException':
      return 'Tu cuenta aún no está verificada. Ingresa el código que te enviamos por correo.';
    case 'UsernameExistsException':
      return 'El correo ya está registrado';
    case 'InvalidPasswordException':
      return 'La contraseña debe tener al menos 8 caracteres, con mayúscula, minúscula y número';
    case 'CodeMismatchException':
      return 'El código no es correcto';
    case 'ExpiredCodeException':
      return 'El código expiró. Pide uno nuevo.';
    case 'LimitExceededException':
    case 'TooManyRequestsException':
    case 'TooManyFailedAttemptsException':
      return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
    case 'InvalidParameterException':
      return /email/i.test(err?.message || '') ? 'Correo electrónico inválido' : fallback;
    case 'EmptySignInUsername':
    case 'EmptySignUpUsername':
      return 'Ingresa tu correo';
    case 'EmptySignInPassword':
    case 'EmptySignUpPassword':
      return 'Ingresa tu contraseña';
    case 'NetworkError':
      return 'Sin conexión. Revisa tu internet.';
    default:
      return fallback;
  }
}
