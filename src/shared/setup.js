/**
 * Lista "deja tu app lista para operar" del panel de administración.
 * Revisa lo que el admin tiene que configurar para que los pedidos salgan bien.
 */
import { canCustomersPay } from './payments.js';
import { isFood } from './catalog.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const norm = (s) => String(s || '').trim().toLowerCase();

/** Nombres de producto repetidos (sin mayúsculas ni espacios de más). */
export function duplicateNames(products = []) {
  const seen = new Map();
  products.forEach((p) => {
    const k = norm(p.name);
    if (k) seen.set(k, [...(seen.get(k) || []), p.name.trim()]);
  });
  return [...seen.values()].filter((names) => names.length > 1).map((names) => names[0]);
}

/**
 * Devuelve [{ id, done, title, detail, tab }]. tab = sección del panel donde se arregla.
 * Las fuentes que no se cargaron (null/undefined) se omiten.
 */
export function setupChecklist({ paySettings, costSettings, products, recipes, staff } = {}) {
  const items = [];

  if (paySettings) {
    const ok = canCustomersPay(paySettings);
    items.push({
      id: 'payments',
      done: ok,
      title: 'Forma de pago para tus clientes',
      detail: ok ? 'Tus clientes pueden pagar el abono.' : 'Completa los datos de transferencia o activa Mercado Pago.',
      tab: 'payments',
    });
  }

  if (products) {
    const food = products.filter(isFood);
    const noPhoto = food.filter((p) => !p.imageUrl).length;
    items.push({
      id: 'photos',
      done: food.length > 0 && noPhoto === 0,
      title: 'Fotos de los productos',
      detail:
        noPhoto === 0
          ? 'Todos tus productos tienen foto.'
          : `${plural(noPhoto, 'producto', 'productos')} sin foto. Con foto se venden mucho mejor.`,
      tab: 'products',
    });

    const dups = duplicateNames(products);
    items.push({
      id: 'duplicates',
      done: dups.length === 0,
      title: 'Productos sin nombres repetidos',
      detail:
        dups.length === 0
          ? 'No hay productos con el mismo nombre.'
          : `Hay nombres repetidos: ${dups.map((n) => `"${n}"`).join(', ')}. Cambia el nombre o borra el que sobra.`,
      tab: 'products',
    });

    if (recipes) {
      const noRecipe = food.filter((p) => !recipes[p.id]?.length).length;
      items.push({
        id: 'recipes',
        done: food.length > 0 && noRecipe === 0,
        title: 'Recetas para calcular compras y ganancia',
        detail:
          noRecipe === 0
            ? 'Todos tus productos tienen receta.'
            : `${plural(noRecipe, 'producto', 'productos')} sin receta: la lista de compras y la ganancia no los cuentan.`,
        tab: 'costs',
      });
    }
  }

  if (costSettings) {
    items.push({
      id: 'waiterCost',
      done: costSettings.waiterCost > 0,
      title: 'Lo que le pagas a cada garzón',
      detail:
        costSettings.waiterCost > 0
          ? 'Ya se descuenta de la ganancia.'
          : 'Sin esto, la ganancia de los pedidos con garzones sale más alta de lo real.',
      tab: 'costs',
    });
    const limited = costSettings.maxPeoplePerDay > 0 || costSettings.maxPeoplePerSlot > 0;
    items.push({
      id: 'capacity',
      done: limited,
      title: 'Cuántas personas puedes atender',
      detail: limited
        ? 'La app no acepta más pedidos de los que puedes cubrir.'
        : 'Pon un máximo por día o por horario para que no te lleguen más pedidos de los que puedes preparar.',
      tab: 'agenda',
    });
  }

  if (staff) {
    const active = staff.filter((s) => s.active !== false).length;
    items.push({
      id: 'staff',
      done: active > 0,
      title: 'Tu equipo de trabajo',
      detail: active > 0 ? `${plural(active, 'persona activa', 'personas activas')}.` : 'Agrega garzones, choferes o cocina para asignarlos a cada servicio.',
      tab: 'staff',
    });
  }

  return items;
}
