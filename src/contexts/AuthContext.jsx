import { createContext, useState, useEffect, useCallback, useMemo } from 'react';
import * as auth from '../api/auth';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const current = await auth.loadUser();
    setUser(current);
    return current;
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
    return auth.onAuthChange(refresh);
  }, [refresh]);

  const login = useCallback(
    async (email, password) => {
      await auth.login(email, password);
      return refresh();
    },
    [refresh]
  );

  const confirmRegistration = useCallback(
    async (email, code, password) => {
      await auth.confirmRegistration(email, code, password);
      return refresh();
    },
    [refresh]
  );

  const logout = useCallback(async () => {
    await auth.logout();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      register: auth.register,
      confirmRegistration,
      resendCode: auth.resendCode,
      logout,
    }),
    [user, loading, login, confirmRegistration, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
