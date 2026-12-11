import { auth } from '../firebase';

/**
 * URL base de la API (Cloud Functions). Se configura con VITE_API_URL para poder
 * apuntar a producción, a un entorno demo o al emulador local de Firebase.
 */
export const API_URL = (
  import.meta.env.VITE_API_URL || 'https://us-central1-catering-app-ls.cloudfunctions.net/api'
).replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** true si el error significa sesión expirada / no autenticado. */
export const isAuthError = (error) => error instanceof ApiError && error.status === 401;

/**
 * fetch a la API con el ID token del usuario actual.
 * Devuelve el JSON de la respuesta (o null si viene vacía) y lanza ApiError si falla.
 */
export async function apiFetch(path, { method = 'GET', body, headers = {} } = {}) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('No se pudo conectar con el servidor. Revisa tu conexión o inténtalo en unos minutos.', 0);
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const fallback =
      response.status === 401
        ? 'Tu sesión expiró, inicia sesión nuevamente.'
        : response.status === 403
          ? 'No tienes permiso para realizar esta acción.'
          : `Error ${response.status} en el servidor`;
    throw new ApiError(data?.message || fallback, response.status);
  }

  return data;
}
