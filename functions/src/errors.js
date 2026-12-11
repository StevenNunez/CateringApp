export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'No encontrado') => new HttpError(404, msg);
export const forbidden = (msg = 'No tienes permiso para realizar esta acción') => new HttpError(403, msg);
export const unauthorized = (msg = 'Debes iniciar sesión') => new HttpError(401, msg);
export const conflict = (msg) => new HttpError(409, msg);

/** Envuelve un handler async para que sus errores lleguen al middleware de errores. */
export const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
