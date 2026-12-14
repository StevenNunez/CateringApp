import { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Trash2, Pencil, Check, X, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';
import {
  listIngredients,
  createIngredient,
  updateIngredient,
  deleteIngredient,
  listRecipes,
  saveRecipe,
  getCostSettings,
  saveCostSettings,
} from '../api/backend';
import { formatPrice } from '../utils/format';
import { categoryLabel } from '../constants/categories';
import { isFood } from '../shared/catalog';
import { INGREDIENT_UNITS, recipeUnit, toPurchaseUnit, productUnitCost } from '../shared/operations';

const box = 'p-2 rounded-lg border border-secondary bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground';
const field = `w-full ${box}`;
const unitLabel = (u) => ({ kg: 'kilo', l: 'litro', un: 'unidad' })[u] || u;
const pct = (x) => `${Math.round(x * 100)}%`;

function IngredientRow({ ing, onSaved, onDelete }) {
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await updateIngredient(ing.id, { ...edit, costPerUnit: Number(edit.costPerUnit) }));
      setEdit(null);
      toast.success('Ingrediente actualizado');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!edit) {
    return (
      <tr className="border-t border-secondary/50">
        <td className="py-2 pr-2">{ing.name}</td>
        <td className="py-2 pr-2">{unitLabel(ing.unit)}</td>
        <td className="py-2 pr-2 text-right">{formatPrice(ing.costPerUnit)}</td>
        <td className="py-2 text-right whitespace-nowrap">
          <button type="button" onClick={() => setEdit({ name: ing.name, unit: ing.unit, costPerUnit: String(ing.costPerUnit) })} className="p-1.5 rounded hover:bg-secondary/40" aria-label={`Editar ${ing.name}`}>
            <Pencil className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => onDelete(ing)} className="p-1.5 rounded hover:bg-red-100 text-red-600" aria-label={`Eliminar ${ing.name}`}>
            <Trash2 className="w-4 h-4" />
          </button>
        </td>
      </tr>
    );
  }
  return (
    <tr className="border-t border-secondary/50">
      <td className="py-2 pr-2">
        <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={field} aria-label="Nombre" maxLength={80} />
      </td>
      <td className="py-2 pr-2">
        <select value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} className={field} aria-label="Se compra por">
          {INGREDIENT_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
        </select>
      </td>
      <td className="py-2 pr-2">
        <input type="number" min="0" inputMode="numeric" value={edit.costPerUnit} onChange={(e) => setEdit({ ...edit, costPerUnit: e.target.value })} className={`${field} text-right`} aria-label="Precio" />
      </td>
      <td className="py-2 text-right whitespace-nowrap">
        <button type="button" disabled={busy} onClick={save} className="p-1.5 rounded hover:bg-green-100 text-green-700" aria-label="Guardar"><Check className="w-4 h-4" /></button>
        <button type="button" onClick={() => setEdit(null)} className="p-1.5 rounded hover:bg-secondary/40" aria-label="Cancelar"><X className="w-4 h-4" /></button>
      </td>
    </tr>
  );
}

function RecipeEditor({ product, recipe, ingredients, ingredientsById, onSaved }) {
  const [rows, setRows] = useState(() => (recipe || []).map((r) => ({ ...r, quantity: String(r.quantity) })));
  const [saving, setSaving] = useState(false);
  const available = ingredients.filter((i) => !rows.some((r) => r.ingredientId === i.id));

  const rowCost = (r) => {
    const ing = ingredientsById.get(r.ingredientId);
    const q = Number(r.quantity);
    return ing && q > 0 ? toPurchaseUnit(q, ing.unit) * ing.costPerUnit : 0;
  };
  const total = rows.reduce((s, r) => s + rowCost(r), 0);
  const invalid = rows.some((r) => !(Number(r.quantity) > 0));

  const save = async () => {
    if (invalid) return toast.error('Cada ingrediente necesita una cantidad mayor que 0');
    setSaving(true);
    try {
      const items = rows.map((r) => ({ ingredientId: r.ingredientId, quantity: Number(r.quantity) }));
      await saveRecipe(product.id, items);
      onSaved(product.id, items);
      toast.success(`Receta de ${product.name} guardada`);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 space-y-3" aria-label={`Receta de ${product.name}`}>
      <p className="text-sm text-muted">Cuánto lleva <strong>una porción</strong>. Con esto se calcula la lista de compras y el costo.</p>
      {rows.length === 0 && <p className="text-sm italic">Todavía no tiene ingredientes.</p>}
      {rows.map((r, idx) => {
        const ing = ingredientsById.get(r.ingredientId);
        return (
          <div key={r.ingredientId} className="flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-1 border-b border-secondary/30 pb-2 sm:border-0 sm:pb-0">
            <span className="basis-full sm:basis-0 sm:flex-1 min-w-0 font-medium sm:font-normal">{ing?.name || 'Ingrediente eliminado'}</span>
            <label className="flex items-center gap-1 text-sm shrink-0">
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={r.quantity}
                onChange={(e) => setRows(rows.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))}
                className={`${box} w-20 text-right`}
                aria-label={`Cantidad de ${ing?.name || 'ingrediente'} (${recipeUnit(ing?.unit)})`}
              />
              <span className="w-7">{recipeUnit(ing?.unit)}</span>
            </label>
            <span className="ml-auto sm:ml-0 w-16 shrink-0 text-right text-sm text-muted">{formatPrice(Math.round(rowCost(r)))}</span>
            <button type="button" onClick={() => setRows(rows.filter((_, i) => i !== idx))} className="p-1.5 rounded hover:bg-red-100 text-red-600" aria-label={`Quitar ${ing?.name || 'ingrediente'}`}>
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value=""
          onChange={(e) => e.target.value && setRows([...rows, { ingredientId: e.target.value, quantity: '' }])}
          className={`${field} sm:w-auto`}
          aria-label="Agregar ingrediente"
          disabled={!available.length}
        >
          <option value="">{available.length ? '+ Agregar ingrediente…' : 'No quedan ingredientes (créalos arriba)'}</option>
          {available.map((i) => (
            <option key={i.id} value={i.id}>{i.name} ({recipeUnit(i.unit)})</option>
          ))}
        </select>
        <span className="ml-auto text-sm">
          Costo por porción: <strong>{formatPrice(Math.round(total))}</strong>
          {product.price > 0 && <> · queda {pct((product.price - total) / product.price)}</>}
        </span>
        <button type="button" onClick={save} disabled={saving} className="px-4 py-2 rounded-lg bg-primary font-semibold disabled:opacity-50">
          {saving ? 'Guardando…' : 'Guardar receta'}
        </button>
      </div>
    </div>
  );
}

/** Panel → Recetas y costos: ingredientes, recetas por plato y costo del garzón. */
export default function CostsAdmin({ products }) {
  const [ingredients, setIngredients] = useState(null);
  const [recipes, setRecipes] = useState({});
  const [waiterCost, setWaiterCost] = useState('');
  const [newIng, setNewIng] = useState({ name: '', unit: 'kg', costPerUnit: '' });
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([listIngredients(), listRecipes(), getCostSettings()])
      .then(([i, r, c]) => {
        setIngredients(i);
        setRecipes(r);
        setWaiterCost(String(c.waiterCost));
      })
      .catch((e) => setError(e.message));
  }, []);

  const ingredientsById = useMemo(() => new Map((ingredients || []).map((i) => [i.id, i])), [ingredients]);
  const dishes = products.filter((p) => p.category !== 'Service');
  const waiterProduct = products.find((p) => p.category === 'Service');
  const shown = dishes.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const withoutRecipe = dishes.filter((p) => isFood(p) && !recipes[p.id]?.length).length;

  if (error) return <p className="text-center text-red-600">No se pudieron cargar los costos: {error}</p>;
  if (!ingredients) return <p className="text-center text-muted animate-pulse">Cargando costos…</p>;

  const addIngredient = async (e) => {
    e.preventDefault();
    if (!newIng.name.trim()) return toast.error('Escribe el nombre del ingrediente');
    if (newIng.costPerUnit === '' || Number(newIng.costPerUnit) < 0) return toast.error('Escribe cuánto te cuesta');
    try {
      const ing = await createIngredient({ ...newIng, costPerUnit: Number(newIng.costPerUnit) });
      setIngredients([...ingredients, ing].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      setNewIng({ name: '', unit: newIng.unit, costPerUnit: '' });
      toast.success(`${ing.name} agregado`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const removeIngredient = async (ing) => {
    const used = dishes.filter((p) => recipes[p.id]?.some((r) => r.ingredientId === ing.id)).map((p) => p.name);
    const msg = used.length
      ? `${ing.name} se usa en: ${used.join(', ')}. Si lo eliminas se quita de esas recetas. ¿Eliminar?`
      : `¿Eliminar ${ing.name}?`;
    if (!window.confirm(msg)) return;
    try {
      await deleteIngredient(ing.id);
      setIngredients(ingredients.filter((i) => i.id !== ing.id));
      setRecipes(Object.fromEntries(Object.entries(recipes).map(([p, r]) => [p, r.filter((x) => x.ingredientId !== ing.id)])));
      toast.success('Ingrediente eliminado');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const saveWaiter = async (e) => {
    e.preventDefault();
    try {
      const c = await saveCostSettings({ waiterCost: Number(waiterCost) || 0 });
      setWaiterCost(String(c.waiterCost));
      toast.success('Costo del garzón guardado');
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-fade-in">
      <section className="rounded-lg shadow-md p-6 space-y-4" aria-labelledby="ing-title">
        <div>
          <h2 id="ing-title" className="text-xl font-headline font-bold">Ingredientes</h2>
          <p className="text-sm text-muted">Lo que compras y cuánto te cuesta. Actualiza el precio cuando cambie y se recalcula todo.</p>
        </div>
        <form onSubmit={addIngredient} className="grid sm:grid-cols-[2fr_1fr_1fr_auto] gap-2 items-end" aria-label="Nuevo ingrediente">
          <label className="text-sm">
            Nombre
            <input value={newIng.name} onChange={(e) => setNewIng({ ...newIng, name: e.target.value })} placeholder="Ej: Carne de vacuno (lomo)" className={field} maxLength={80} />
          </label>
          <label className="text-sm">
            Se compra por
            <select value={newIng.unit} onChange={(e) => setNewIng({ ...newIng, unit: e.target.value })} className={field}>
              {INGREDIENT_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Precio por {unitLabel(newIng.unit)}
            <input type="number" min="0" inputMode="numeric" value={newIng.costPerUnit} onChange={(e) => setNewIng({ ...newIng, costPerUnit: e.target.value })} placeholder="14990" className={field} />
          </label>
          <button type="submit" className="px-4 py-2 rounded-lg bg-primary font-semibold flex items-center gap-1 justify-center">
            <Plus className="w-4 h-4" /> Agregar
          </button>
        </form>
        {ingredients.length === 0 ? (
          <p className="text-sm italic">Aún no tienes ingredientes. Agrega los que compras (carne, papas, aceite, arroz…).</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 pr-2 font-medium">Ingrediente</th>
                  <th className="py-1 pr-2 font-medium">Se compra por</th>
                  <th className="py-1 pr-2 font-medium text-right">Precio</th>
                  <th className="py-1"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {ingredients.map((ing) => (
                  <IngredientRow
                    key={ing.id}
                    ing={ing}
                    onSaved={(u) => setIngredients(ingredients.map((i) => (i.id === u.id ? u : i)).sort((a, b) => a.name.localeCompare(b.name, 'es')))}
                    onDelete={removeIngredient}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg shadow-md p-6 space-y-4" aria-labelledby="rec-title">
        <div>
          <h2 id="rec-title" className="text-xl font-headline font-bold">Recetas por plato</h2>
          <p className="text-sm text-muted">Abre un plato y anota cuánto lleva una porción. Verás cuánto te cuesta y cuánto te queda.</p>
        </div>
        {withoutRecipe > 0 && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 text-sm flex items-center gap-2" role="status">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {withoutRecipe === 1 ? '1 plato no tiene receta' : `${withoutRecipe} platos no tienen receta`}: no entran en la lista de compras ni en el costo.
          </p>
        )}
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar plato…" className={field} aria-label="Buscar plato" />
        <ul className="divide-y divide-secondary/50">
          {shown.map((p) => {
            const unit = productUnitCost(p.id, recipes, ingredientsById);
            const isOpen = open === p.id;
            return (
              <li key={p.id} className="py-3">
                <button type="button" onClick={() => setOpen(isOpen ? null : p.id)} aria-expanded={isOpen} className="w-full flex flex-wrap items-center gap-2 text-left">
                  <span className="flex-1 min-w-[10rem]">
                    <span className="font-semibold">{p.name}</span>
                    <span className="block text-xs text-muted">{categoryLabel(p.category)} · se vende a {formatPrice(p.price)}</span>
                  </span>
                  {unit == null && !isFood(p) ? (
                    <span className="text-xs text-muted">Sin costo anotado</span>
                  ) : unit == null ? (
                    <span className="text-xs px-2 py-1 rounded-full bg-amber-100 text-amber-900">Sin receta</span>
                  ) : (
                    <span className="text-sm text-right">
                      cuesta {formatPrice(Math.round(unit))}
                      <span className={`block text-xs ${p.price - unit < 0 ? 'text-red-600 font-semibold' : 'text-green-700'}`}>
                        queda {formatPrice(Math.round(p.price - unit))} ({p.price ? pct((p.price - unit) / p.price) : '—'})
                      </span>
                    </span>
                  )}
                  {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {isOpen && (
                  <RecipeEditor
                    product={p}
                    recipe={recipes[p.id]}
                    ingredients={ingredients}
                    ingredientsById={ingredientsById}
                    onSaved={(id, items) => setRecipes({ ...recipes, [id]: items })}
                  />
                )}
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-3 text-sm italic">No hay platos con ese nombre.</li>}
        </ul>
      </section>

      <section className="rounded-lg shadow-md p-6 space-y-3" aria-labelledby="wait-title">
        <h2 id="wait-title" className="text-xl font-headline font-bold">Garzones</h2>
        <form onSubmit={saveWaiter} className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Le pagas a cada garzón por servicio
            <input type="number" min="0" inputMode="numeric" value={waiterCost} onChange={(e) => setWaiterCost(e.target.value)} className={`${field} sm:w-48`} />
          </label>
          <button type="submit" className="px-4 py-2 rounded-lg bg-primary font-semibold">Guardar</button>
        </form>
        {waiterProduct && (
          <p className="text-sm text-muted">
            Al cliente le cobras {formatPrice(waiterProduct.price)} por garzón
            {Number(waiterCost) > 0 && <> · te quedan {formatPrice(waiterProduct.price - Number(waiterCost))} por cada uno</>}. El precio al cliente se cambia en Productos.
          </p>
        )}
      </section>
    </div>
  );
}
