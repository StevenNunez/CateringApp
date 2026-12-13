import { useState, useEffect, useCallback } from 'react';
import { listMenus } from '../api/backend';
import { menuPricePerPerson } from '../shared/pricing';

/** Menús con su precio por persona ya calculado. */
export function useMenus() {
  const [menus, setMenus] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listMenus();
      setMenus(data.map((m) => ({ ...m, pricePerPerson: menuPricePerPerson(m) })));
    } catch (err) {
      console.error('Error fetching menus:', err);
      setError('Error al cargar los menús');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { menus, loading, error, reload };
}
