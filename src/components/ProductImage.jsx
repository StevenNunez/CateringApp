import { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { resolveImageUrl } from '../api/backend';

/**
 * Imagen de producto: acepta URLs http o rutas de S3 ("products/…").
 * Si no hay imagen o no carga, muestra un recuadro con ícono (sin depender de
 * servicios externos de placeholders).
 */
function ProductImage({ src, alt, className = '', size, ...rest }) {
  const [url, setUrl] = useState(/^(https?:|data:)/.test(src || '') ? src : null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    resolveImageUrl(src)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setUrl(null));
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (!url || failed) {
    const small = size === '48x48';
    return (
      <div
        role="img"
        aria-label={alt || 'Producto sin imagen'}
        className={`${className} flex items-center justify-center bg-gradient-to-br from-secondary to-primary/20 text-primary/70`}
        {...rest}
      >
        <UtensilsCrossed className={small ? 'w-5 h-5' : 'w-12 h-12'} aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt || 'Producto'}
      loading="lazy"
      className={className}
      onError={() => setFailed(true)}
      {...rest}
    />
  );
}

export default ProductImage;
