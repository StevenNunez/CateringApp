import { useState } from 'react';
import { toast } from 'react-toastify';
import { Plus, Trash2, Pencil, Eye, EyeOff } from 'lucide-react';
import { createMenu, updateMenu, deleteMenu, uploadProductImage } from '../api/backend';
import ProductImage from './ProductImage';
import { illustrationFor, menuCover } from '../utils/images';
import { useMenus } from '../hooks/useMenus';
import { formatPrice } from '../utils/format';
import { SERVICE_TYPES, serviceLabel, menuPricePerPerson } from '../shared/pricing';
import { categoryLabel } from '../constants/categories';
import { isFood } from '../shared/catalog';
import MenuItemsList from './MenuItemsList';

const EMPTY = { name: '', serviceType: 'Breakfast', description: '', imageUrl: null, minPeople: '10', active: true, items: [] };
const field =
  'w-full p-3 border border-secondary rounded-lg bg-background text-foreground focus:ring-2 focus:ring-primary';

/** Panel de administración: crear y editar menús (productos + porciones por persona). */
export default function MenusAdmin({ products }) {
  const { menus, loading, error, reload } = useMenus();
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [addProductId, setAddProductId] = useState('');
  const [uploading, setUploading] = useState(false);

  const uploadImage = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadProductImage(file);
      setForm((f) => ({ ...f, imageUrl: url }));
      toast.success('Foto lista: guarda el menú para aplicarla');
    } catch (err) {
      toast.error('No se pudo subir la foto: ' + err.message);
    } finally {
      setUploading(false);
    }
  };

  const byId = new Map(products.map((p) => [p.id, p]));
  const formItems = form.items.map((i) => ({ ...i, product: byId.get(i.productId) || null })).filter((i) => i.product);
  const preview = menuPricePerPerson({ items: formItems });

  const reset = () => {
    setForm(EMPTY);
    setEditingId(null);
    setAddProductId('');
  };

  const edit = (menu) => {
    setEditingId(menu.id);
    setForm({
      name: menu.name,
      serviceType: menu.serviceType,
      description: menu.description || '',
      imageUrl: menu.imageUrl || null,
      minPeople: String(menu.minPeople || 1),
      active: menu.active,
      items: menu.items.map((i) => ({ productId: i.productId, portions: String(i.portions) })),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addItem = () => {
    if (!addProductId || form.items.some((i) => i.productId === addProductId)) return;
    setForm({ ...form, items: [...form.items, { productId: addProductId, portions: '1' }] });
    setAddProductId('');
  };
  const setPortions = (productId, portions) =>
    setForm({ ...form, items: form.items.map((i) => (i.productId === productId ? { ...i, portions } : i)) });
  const removeItem = (productId) => setForm({ ...form, items: form.items.filter((i) => i.productId !== productId) });

  const submit = async (e) => {
    e.preventDefault();
    const items = form.items
      .map((i) => ({ productId: i.productId, portions: Math.round(Number(i.portions) * 100) / 100 }))
      .filter((i) => i.portions > 0);
    if (!form.name.trim()) return toast.error('El menú necesita un nombre.');
    if (items.length === 0) return toast.error('Agrega al menos un producto con porciones mayores a 0.');
    if (items.some((i) => i.portions > 20)) return toast.error('Las porciones por persona van de 0,1 a 20.');
    const minPeople = parseInt(form.minPeople, 10);
    if (!(minPeople >= 1 && minPeople <= 10000)) return toast.error('El mínimo de personas debe estar entre 1 y 10.000.');
    const input = {
      name: form.name.trim(),
      serviceType: form.serviceType,
      description: form.description.trim(),
      imageUrl: form.imageUrl || null,
      minPeople,
      active: form.active,
      items,
    };
    setSaving(true);
    try {
      if (editingId) await updateMenu(editingId, input);
      else await createMenu(input);
      toast.success(editingId ? 'Menú actualizado' : 'Menú creado');
      reset();
      reload();
    } catch (err) {
      toast.error('No se pudo guardar el menú: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (menu) => {
    try {
      await updateMenu(menu.id, { active: !menu.active });
      toast.success(menu.active ? 'Menú oculto para los clientes' : 'Menú visible para los clientes');
      reload();
    } catch (err) {
      toast.error('No se pudo cambiar el menú: ' + err.message);
    }
  };

  const remove = async (id) => {
    try {
      await deleteMenu(id);
      toast.success('Menú eliminado');
      setConfirmDelete(null);
      if (editingId === id) reset();
      reload();
    } catch (err) {
      toast.error('No se pudo eliminar el menú: ' + err.message);
    }
  };

  const available = products
    .filter((p) => isFood(p) && !form.items.some((i) => i.productId === p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  return (
    <div className="animate-fade-in">
      <form onSubmit={submit} className="bg-background rounded-lg shadow-lg p-6 mb-10 space-y-5" aria-label="Formulario de menú">
        <h2 className="text-2xl font-headline font-bold">{editingId ? 'Editar menú' : 'Crear menú'}</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="md:col-span-2 text-sm text-muted">
            Nombre
            <input className={field} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </label>
          <label className="text-sm text-muted">
            Servicio
            <select className={field} value={form.serviceType} onChange={(e) => setForm({ ...form, serviceType: e.target.value })}>
              {SERVICE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {serviceLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <div className="md:col-span-3 flex flex-wrap items-center gap-4">
            <ProductImage
              src={form.imageUrl}
              fallback={illustrationFor(form.serviceType)}
              alt="Foto del menú"
              className="w-40 h-28 object-cover rounded-lg"
            />
            <div className="text-sm text-muted space-y-2">
              <p>Foto del menú (JPG, PNG o WEBP, hasta 5 MB). Sin foto se muestra una ilustración del servicio.</p>
              <div className="flex gap-3 items-center">
                <label className="px-3 py-2 rounded-lg bg-secondary hover:bg-primary cursor-pointer text-foreground">
                  {uploading ? 'Subiendo…' : form.imageUrl ? 'Cambiar foto' : 'Subir foto'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    aria-label="Foto del menú"
                    disabled={uploading}
                    onChange={(e) => uploadImage(e.target.files?.[0])}
                  />
                </label>
                {form.imageUrl && (
                  <button type="button" onClick={() => setForm({ ...form, imageUrl: null })} className="text-red-600 hover:underline">
                    Quitar foto
                  </button>
                )}
              </div>
            </div>
          </div>
          <label className="md:col-span-2 text-sm text-muted">
            Descripción
            <textarea className={field} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="space-y-3">
            <label className="block text-sm text-muted">
              Mínimo de personas
              <input type="number" min="1" max="10000" className={field} value={form.minPeople} onChange={(e) => setForm({ ...form, minPeople: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Visible para los clientes
            </label>
          </div>
        </div>

        <div>
          <p className="font-semibold mb-2">Productos por persona</p>
          {formItems.length === 0 ? (
            <p className="text-sm text-muted mb-2">Agrega los productos que trae el menú y cuántas porciones lleva cada persona.</p>
          ) : (
            <ul className="divide-y divide-secondary mb-3">
              {formItems.map((i) => (
                <li key={i.productId} className="flex items-center gap-3 py-2">
                  <span className="flex-1">
                    {i.product.name}
                    <span className="block text-xs text-muted">
                      {categoryLabel(i.product.category)} · {formatPrice(i.product.price)} c/u
                    </span>
                  </span>
                  <label className="text-sm text-muted flex items-center gap-2">
                    Porciones
                    <input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="20"
                      value={i.portions}
                      onChange={(e) => setPortions(i.productId, e.target.value)}
                      className="w-20 p-2 border border-secondary rounded-lg bg-background"
                      aria-label={`Porciones de ${i.product.name} por persona`}
                    />
                  </label>
                  <button type="button" onClick={() => removeItem(i.productId)} className="text-muted hover:text-red-600" aria-label={`Quitar ${i.product.name}`}>
                    <Trash2 className="w-5 h-5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <select className={field} value={addProductId} onChange={(e) => setAddProductId(e.target.value)} aria-label="Producto para agregar al menú">
              <option value="">Elige un producto…</option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatPrice(p.price)})
                </option>
              ))}
            </select>
            <button type="button" onClick={addItem} disabled={!addProductId} className="shrink-0 inline-flex items-center gap-1 px-4 rounded-lg bg-secondary hover:bg-primary disabled:opacity-50">
              <Plus className="w-4 h-4" /> Agregar
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-secondary pt-4">
          <p>
            Precio por persona: <strong className="text-primary text-lg">{formatPrice(preview)}</strong>
            <span className="block text-xs text-muted">Se calcula con el precio de cada producto × sus porciones.</span>
          </p>
          <div className="flex gap-2">
            {editingId && (
              <button type="button" onClick={reset} className="px-5 py-2.5 rounded-lg bg-secondary">
                Cancelar
              </button>
            )}
            <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-lg bg-primary shadow-md hover:bg-primary/90 disabled:opacity-60">
              {saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Crear menú'}
            </button>
          </div>
        </div>
      </form>

      {error && <p className="mb-4 text-red-600">{error}</p>}
      {loading ? (
        <p className="text-muted animate-pulse">Cargando menús…</p>
      ) : menus.length === 0 ? (
        <p className="text-muted text-center py-8">Aún no hay menús. Crea el primero arriba.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {menus.map((m) => (
            <article key={m.id} className={`rounded-lg shadow-md p-5 bg-background ${m.active ? '' : 'opacity-60'}`} aria-label={`Menú ${m.name}`}>
              <ProductImage
                src={menuCover(m)}
                fallback={illustrationFor(m.serviceType)}
                alt={m.name}
                className="w-full h-32 object-cover rounded-lg mb-3"
              />
              <p className="text-xs uppercase tracking-wide text-muted">
                {serviceLabel(m.serviceType)} {!m.active && '· oculto'}
              </p>
              <h3 className="text-lg font-headline font-bold">{m.name}</h3>
              <p className="text-sm text-muted mb-2">
                {formatPrice(m.pricePerPerson)} por persona · desde {m.minPeople} personas
              </p>
              <MenuItemsList items={m.items} />
              <div className="mt-4 flex gap-3 text-sm">
                <button onClick={() => edit(m)} className="inline-flex items-center gap-1 text-primary font-medium">
                  <Pencil className="w-4 h-4" /> Editar
                </button>
                <button onClick={() => toggleActive(m)} className="inline-flex items-center gap-1">
                  {m.active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />} {m.active ? 'Ocultar' : 'Mostrar'}
                </button>
                <button onClick={() => setConfirmDelete(m)} className="inline-flex items-center gap-1 text-red-600 ml-auto" aria-label={`Eliminar ${m.name}`}>
                  <Trash2 className="w-4 h-4" /> Eliminar
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true">
          <div className="bg-background rounded-lg p-6 max-w-md w-full shadow-xl">
            <h3 className="text-lg font-headline font-bold mb-2">¿Eliminar "{confirmDelete.name}"?</h3>
            <p className="text-muted mb-6">Los pedidos ya hechos con este menú se conservan. Si solo quieres que no se vea, usa "Ocultar".</p>
            <div className="flex gap-4">
              <button onClick={() => remove(confirmDelete.id)} className="flex-1 bg-red-600 text-white px-4 py-2 rounded-lg">
                Eliminar
              </button>
              <button onClick={() => setConfirmDelete(null)} className="flex-1 bg-secondary px-4 py-2 rounded-lg">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
