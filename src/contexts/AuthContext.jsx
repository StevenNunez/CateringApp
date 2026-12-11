import { createContext, useState, useEffect, useCallback, useMemo } from 'react';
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

export const AuthContext = createContext();

/** Arma el usuario de la app desde la sesión de Cognito (rol = grupo "admin"). */
async function loadUser() {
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
    return null; // sin sesión
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const current = await loadUser();
    setUser(current);
    return current;
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
    const stop = Hub.listen('auth', ({ payload }) => {
      if (['signedIn', 'signedOut', 'tokenRefresh_failure'].includes(payload.event)) refresh();
    });
    return stop;
  }, [refresh]);

  const login = useCallback(
    async (email, password) => {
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
      return refresh();
    },
    [refresh]
  );

  /** Paso 1 del registro: crea la cuenta y Cognito envía un código al correo. */
  const register = useCallback(async (email, password, name) => {
    const { nextStep } = await signUp({
      username: email.trim(),
      password,
      options: { userAttributes: { email: email.trim(), name: (name || '').trim() }, autoSignIn: true },
    });
    return { needsCode: nextStep.signUpStep === 'CONFIRM_SIGN_UP' };
  }, []);

  /** Paso 2 del registro: valida el código y deja la sesión iniciada. */
  const confirmRegistration = useCallback(
    async (email, code, password) => {
      const { nextStep } = await confirmSignUp({ username: email.trim(), confirmationCode: code.trim() });
      if (nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') {
        try {
          await autoSignIn();
        } catch {
          // autoSignIn solo funciona en la misma pestaña del registro; si no, login normal.
          if (password) await signIn({ username: email.trim(), password });
        }
      } else if (password) {
        await signIn({ username: email.trim(), password });
      }
      return refresh();
    },
    [refresh]
  );

  const resendCode = useCallback((email) => resendSignUpCode({ username: email.trim() }), []);

  const logout = useCallback(async () => {
    await signOut();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, login, register, confirmRegistration, resendCode, logout, loading }),
    [user, login, register, confirmRegistration, resendCode, logout, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
