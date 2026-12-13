/** "1 × Arroz con Pollo", "½ × Chicha Morada"... */
export const portionText = (portions) => {
  const n = Number(portions);
  if (n === 0.5) return '½';
  return Number.isInteger(n) ? String(n) : n.toLocaleString('es-CL');
};

/** Productos de un menú con sus porciones por persona. */
export default function MenuItemsList({ items, className = '' }) {
  return (
    <ul className={`space-y-1 text-sm ${className}`}>
      {items.map((i) => (
        <li key={i.productId} className="flex gap-2">
          <span className="text-muted tabular-nums">{portionText(i.portions)} ×</span>
          <span>{i.product?.name || i.name}</span>
        </li>
      ))}
    </ul>
  );
}

