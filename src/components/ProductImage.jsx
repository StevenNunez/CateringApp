import { useEffect, useState } from 'react';
import { resolveImageUrl } from '../api/backend';

/**
 * <img> para productos: acepta URLs http o rutas de S3 ("products/…").
 * Si no hay imagen o falla, muestra un placeholder.
 */
function ProductImage({ src, alt, size = '400x300', className, ...rest }) {
  const placeholder = `https://placehold.co/${size}?text=Producto`;
  const [url, setUrl] = useState(/^https?:\/\//.test(src || '') ? src : null);

  useEffect(() => {
    let cancelled = false;
    resolveImageUrl(src)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setUrl(null));
    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    <img
      src={url || placeholder}
      alt={alt || 'Producto'}
      loading="lazy"
      className={className}
      onError={(e) => {
        if (e.currentTarget.src !== placeholder) e.currentTarget.src = placeholder;
      }}
      {...rest}
    />
  );
}

export default ProductImage;
