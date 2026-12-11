import { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import { listProducts } from '../api/backend';

export function useProducts(limit = null) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const fetchProducts = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await listProducts();
        if (!cancelled) setProducts(limit ? data.slice(0, limit) : data);
      } catch (err) {
        console.error('Error fetching products:', err);
        if (!cancelled) {
          setError('Error al cargar los productos');
          toast.error('Error al cargar los productos');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchProducts();
    return () => {
      cancelled = true;
    };
  }, [limit]);

  return { products, loading, error };
}
