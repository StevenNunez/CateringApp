/**
 * Autenticación (Cognito vía Amplify). El AuthContext usa SOLO estas funciones,
 * así en `npm run dev:mock` se pueden reemplazar por una versión simulada.
 */
import { Hub } from 'aws-amplify/utils';
import {
  signIn,
  signUp,
  confirmSignUp,
  resendSignUpCode,
  autoSignIn,
  signOut,
  getCurrentUser,
  fetchAuthSession,
  fetchUserAttributes,
} from 'aws-amplify/auth';

/** Usuario de la app ({ uid, email, displayName, role }) o null si no hay sesión. */
export async function loadUser() {
  try {
    const { userId } = await getCurrentUser();
    const [session, attrs] = await Promise.all([fetchAuthSession(), fetchUserAttributes()]);
    const groups = session.tokens?.accessToken?.payload?.['cognito:groups'] || [];
    return {
      uid: userId,
      email: attrs.email,
      displayName: attrs.name || '',
      role: groups.includes('admin') ? 'admin' : 'user',
    };
  } catch {
    return null;
  }
}

/** Avisa cuando la sesión cambia (login, logout, token vencido). Devuelve la función para dejar de escuchar. */
export function onAuthChange(callback) {
  return Hub.listen('auth', ({ payload }) => {
    if (['signedIn', 'signedOut', 'tokenRefresh_failure'].includes(payload.event)) callback();
  });
}

export async function login(email, password) {
  // Si quedó una sesión vieja abierta, Amplify no deja iniciar otra.
  await signOut().catch(() => {});
  const { nextStep } = await signIn({ username: email.trim(), password });
  if (nextStep.signInStep === 'CONFIRM_SIGN_UP') {
    const error = new Error('Cuenta sin verificar');
    error.name = 'UserNotConfirmedException';
    throw error;
  }
  if (nextStep.signInStep !== 'DONE') {
    throw new Error(`Paso de inicio de sesión no soportado: ${nextStep.signInStep}`);
  }
}

/** Paso 1 del registro: crea la cuenta y Cognito envía un código al correo. */
export async function register(email, password, name) {
  const { nextStep } = await signUp({
    username: email.trim(),
    password,
    options: { userAttributes: { email: email.trim(), name: (name || '').trim() }, autoSignIn: true },
  });
  return { needsCode: nextStep.signUpStep === 'CONFIRM_SIGN_UP' };
}

/** Paso 2 del registro: valida el código y deja la sesión iniciada. */
export async function confirmRegistration(email, code, password) {
  const { nextStep } = await confirmSignUp({ username: email.trim(), confirmationCode: code.trim() });
  if (nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') {
    try {
      await autoSignIn();
      return;
    } catch {
      // autoSignIn solo funciona en la misma pestaña del registro; si no, login normal.
    }
  }
  if (password) await signIn({ username: email.trim(), password });
}

export const resendCode = (email) => resendSignUpCode({ username: email.trim() });

export const logout = () => signOut();
