import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { Trash2 } from 'lucide-react';
import { getRecipe, saveRecipe } from '../api/backend';

const UNITS = [
  ['g', 'g'],
  ['kg', 'kg'],
  ['ml', 'ml'],
  ['l', 'l'],
  ['un', 'unidades'],
];

const empty = () => ({ ingredient: '', unit: 'g', quantity: '' });

/** Admin: ingredientes por porción de un plato, para la lista de compras del día. */
export default function RecipeEditor({ productId, productName }) {
  const [rows, setRows] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setRows(null);
    getRecipe(productId).then(
      (items) => alive && setRows(items.length ? items.map((i) => ({ ...i, quantity: String(i.quantity) })) : [empty()]),
      (e) => alive && toast.error('No se pudo cargar la receta: ' + e.message)
    );
    return () => {
      alive = false;
    };
  }, [productId]);

  if (!rows) return <p className="text-sm text-muted animate-pulse">Cargando receta…</p>;

  const update = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const remove = (i) => setRows(rows.length === 1 ? [empty()] : rows.filter((_, j) => j !== i));

  const save = async () => {
    const items = rows
      .filter((r) => r.ingredient.trim() || r.quantity !== '')
      .map((r) => ({ ingredient: r.ingredient.trim(), unit: r.unit, quantity: Number(r.quantity) }));
    if (items.some((r) => !r.ingredient)) return toast.error('Falta el nombre de un ingrediente');
    if (items.some((r) => !(r.quantity > 0))) return toast.error('Cada ingrediente necesita una cantidad mayor a 0');
    const names = items.map((r) => r.ingredient.toLowerCase());
    if (new Set(names).size !== names.length) return toast.error('Hay un ingrediente repetido');
    setSaving(true);
    try {
      const saved = await saveRecipe(productId, items);
      setRows(saved.length ? saved.map((i) => ({ ...i, quantity: String(i.quantity) })) : [empty()]);
      toast.success('Receta guardada');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-6 rounded-lg border border-secondary p-4 space-y-3" aria-label={`Receta de ${productName}`}>
      <h3 className="font-headline font-semibold">Receta por porción</h3>
      <p className="text-sm text-muted">
        Cuánto lleva una porción de {productName}. Con esto la hoja del día calcula qué comprar. Se guarda aparte del
        producto.
      </p>
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2 items-center">
          <input
            value={r.ingredient}
            onChange={(e) => update(i, 'ingredient', e.target.value)}
            placeholder="Ingrediente, ej: Arroz"
            maxLength={80}
            className="flex-1 min-w-0 p-2 border border-secondary rounded-lg bg-background"
            aria-label={`Ingrediente ${i + 1}`}
          />
          <input
            type="number"
            min="0"
            step="any"
            value={r.quantity}
            onChange={(e) => update(i, 'quantity', e.target.value)}
            placeholder="Cantidad"
            className="w-24 p-2 border border-secondary rounded-lg bg-background"
            aria-label={`Cantidad ${i + 1}`}
          />
          <select
            value={r.unit}
            onChange={(e) => update(i, 'unit', e.target.value)}
            className="w-28 p-2 border border-secondary rounded-lg bg-background"
            aria-label={`Unidad ${i + 1}`}
          >
            {UNITS.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => remove(i)} className="p-2" aria-label={`Quitar ingrediente ${i + 1}`}>
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ))}
      <div className="flex gap-3">
        <button type="button" onClick={() => setRows([...rows, empty()])} className="px-4 py-2 rounded-lg bg-secondary shadow-md">
          Agregar ingrediente
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-primary font-semibold shadow-md disabled:opacity-60"
        >
          {saving ? 'Guardando…' : 'Guardar receta'}
        </button>
      </div>
    </section>
  );
}
