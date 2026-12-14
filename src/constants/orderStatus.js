export const ORDER_STATUSES = ['Pending', 'Confirmed', 'InProgress', 'Shipped', 'Delivered', 'Cancelled'];

const STATUS_META = {
  Pending: { label: 'Pendiente', color: 'bg-warning-soft text-warning' },
  Confirmed: { label: 'Confirmado', color: 'bg-info-soft text-info' },
  InProgress: { label: 'En preparación', color: 'bg-primary-soft text-primary-ink' },
  Shipped: { label: 'En camino', color: 'bg-accent/15 text-accent-ink' },
  Delivered: { label: 'Entregado', color: 'bg-success-soft text-success' },
  Cancelled: { label: 'Cancelado', color: 'bg-danger-soft text-danger' },
};

// Colores de estado: fondo suave + texto oscuro del mismo tono (contraste AA). Ver docs/DESIGN.md.
export const getStatusText = (status) => STATUS_META[status]?.label || 'Desconocido';
export const getStatusColor = (status) => STATUS_META[status]?.color || 'bg-secondary text-foreground';
