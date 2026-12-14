import { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { resolveImageUrl } from '../api/backend';

/**
 * Imagen de producto o menú. Si no hay foto o no carga, muestra la ilustración
 * `fallback` (ver utils/images.js) o, sin ella, un recuadro con ícono.
 */
function ProductImage({ src, alt, className = '', size, fallback, ...rest }) {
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

  if ((!url || failed) && fallback) {
    return <img src={fallback} alt={alt || 'Ilustración'} className={className} {...rest} />;
  }

  if (!url || failed) {
    const small = size === '48x48';
    return (
      <div
        role="img"
        aria-label={alt || 'Producto sin imagen'}
        className={`${className} flex items-center justify-center bg-gradient-to-br from-secondary to-primary/20 text-primary-ink/70`}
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
