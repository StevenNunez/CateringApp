import { createContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';

export const AuthContext = createContext();

/** Lee el perfil (rol y nombre) desde users/{uid}. */
async function loadProfile(firebaseUser) {
  let role = 'user';
  let name = firebaseUser.displayName || '';
  try {
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      const data = snap.data();
      role = data.role || 'user';
      name = name || data.name || '';
    }
  } catch (error) {
    console.error('No se pudo cargar el perfil del usuario:', error);
  }
  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email,
    displayName: name,
    role,
  };
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser ? await loadProfile(currentUser) : null);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const login = useCallback(async (email, password) => {
    const { user: firebaseUser } = await signInWithEmailAndPassword(auth, email, password);
    setUser(await loadProfile(firebaseUser));
  }, []);

  const register = useCallback(async (email, password, name) => {
    const { user: firebaseUser } = await createUserWithEmailAndPassword(auth, email, password);
    const cleanName = (name || '').trim();
    if (cleanName) {
      await updateProfile(firebaseUser, { displayName: cleanName });
    }
    await setDoc(doc(db, 'users', firebaseUser.uid), {
      email,
      name: cleanName,
      role: 'user',
      createdAt: serverTimestamp(),
    });
    setUser({ uid: firebaseUser.uid, email, displayName: cleanName, role: 'user' });
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
    setUser(null);
  }, []);

  // El SDK de Firebase refresca el token solo cuando está por expirar;
  // forzar el refresh en cada request (getIdToken(true)) era lento e innecesario.
  const getIdToken = useCallback(
    async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
    []
  );

  const value = useMemo(
    () => ({ user, login, register, logout, getIdToken, loading }),
    [user, login, register, logout, getIdToken, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
