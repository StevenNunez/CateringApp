/** Traduce los errores de Supabase Auth (y del modo simulado) a mensajes para el usuario. */
export function authErrorMessage(err, fallback = 'Ocurrió un error. Inténtalo de nuevo.') {
  const code = err?.name || err?.code || '';
  const msg = err?.message || '';
  switch (code) {
    case 'invalid_credentials':
      return 'Correo o contraseña incorrectos';
    case 'email_not_confirmed':
      return 'Tu cuenta aún no está verificada. Revisa tu correo.';
    case 'user_already_exists':
    case 'email_exists':
      return 'El correo ya está registrado';
    case 'weak_password':
      return 'La contraseña debe tener al menos 8 caracteres, con mayúscula, minúscula y número';
    case 'otp_expired':
    case 'invalid_otp':
      return 'El código no es correcto o ya expiró';
    case 'email_address_invalid':
    case 'validation_failed':
      return 'Correo electrónico inválido';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
    default:
      if (/fetch|network/i.test(msg)) return 'Sin conexión. Revisa tu internet.';
      return fallback;
  }
}
