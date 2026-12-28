import { useEffect, useState } from 'react';
import { getCancellationPolicy } from '../api/backend';
import { DEFAULT_CANCELLATION, policyLines } from '../shared/cancellation';

/** Carga la política una vez por página (la define el admin en Panel → Pagos). */
let cached = null;
const listeners = new Set();
export function useCancellationPolicy() {
  const [policy, setPolicy] = useState(cached);
  useEffect(() => {
    listeners.add(setPolicy);
    if (!cached) {
      getCancellationPolicy()
        .then((p) => setCachedPolicy(p))
        .catch(() => setPolicy((cur) => cur || DEFAULT_CANCELLATION));
    }
    return () => {
      listeners.delete(setPolicy);
    };
  }, []);
  return policy;
}
/** Al guardar la política, todas las pantallas abiertas la ven al tiro. */
export function setCachedPolicy(p) {
  cached = p;
  listeners.forEach((fn) => fn(p));
}

export function PolicyList({ policy, className = '' }) {
  return (
    <ul className={`list-disc ml-5 space-y-1 ${className}`}>
      {policyLines(policy).map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

/**
 * Política de cancelación. compact: una línea "Al confirmar aceptas…" que se
 * abre para leerla (en el carrito); si no, la lista completa (Contacto).
 */
export default function CancellationPolicy({ compact = false }) {
  const policy = useCancellationPolicy();
  if (!policy) return null;
  if (!compact) return <PolicyList policy={policy} className="text-sm sm:text-base" />;
  return (
    <details className="mt-2 text-sm text-muted">
      <summary className="cursor-pointer">
        Al confirmar aceptas nuestra <span className="link">política de cancelación</span>.
      </summary>
      <PolicyList policy={policy} className="mt-2" />
    </details>
  );
}
