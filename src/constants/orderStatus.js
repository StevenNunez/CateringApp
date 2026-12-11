export const ORDER_STATUSES = ['Pending', 'Confirmed', 'InProgress', 'Shipped', 'Delivered', 'Cancelled'];

const STATUS_META = {
  Pending: { label: 'Pendiente', color: 'bg-orange-500' },
  Confirmed: { label: 'Confirmado', color: 'bg-blue-500' },
  InProgress: { label: 'En preparación', color: 'bg-yellow-500' },
  Shipped: { label: 'En camino', color: 'bg-purple-500' },
  Delivered: { label: 'Entregado', color: 'bg-green-600' },
  Cancelled: { label: 'Cancelado', color: 'bg-red-500' },
};

export const getStatusText = (status) => STATUS_META[status]?.label || 'Desconocido';
export const getStatusColor = (status) => STATUS_META[status]?.color || 'bg-gray-500';
