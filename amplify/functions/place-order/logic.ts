import { randomUUID } from 'node:crypto';
import {
  BatchGetCommand,
  QueryCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { DELIVERY_SLOTS, MAX_ORDERS_PER_SLOT, MAX_ORDER_LINES } from '../shared/config';
import { isValidDateString } from '../shared/time';
import { availableSlots, slotId } from '../shared/slots';

export interface Tables {
  product: string;
  cartItem: string;
  order: string;
  slot: string;
  /** Nombre del índice de CartItem por dueño. */
  cartByOwnerIndex: string;
}

export interface Caller {
  sub: string;
  username?: string;
  email?: string;
  name?: string;
}

export interface PlaceOrderArgs {
  eventDate: string;
  deliveryTime: string;
  address: string;
  peopleCount: number;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  imageUrl?: string | null;
}

/** Error de negocio: el mensaje se muestra tal cual al usuario. */
export class OrderError extends Error {}

async function cartLines(doc: DynamoDBDocumentClient, t: Tables, caller: Caller) {
  // Amplify guarda el dueño como "sub" (identityClaim('sub')); por compatibilidad
  // también se busca el formato "sub::username".
  const owners = [caller.sub, `${caller.sub}::${caller.username ?? caller.sub}`];
  for (const owner of owners) {
    const res = await doc.send(
      new QueryCommand({
        TableName: t.cartItem,
        IndexName: t.cartByOwnerIndex,
        KeyConditionExpression: '#o = :o',
        ExpressionAttributeNames: { '#o': 'owner' },
        ExpressionAttributeValues: { ':o': owner },
      })
    );
    if (res.Items && res.Items.length > 0) return res.Items;
  }
  return [];
}

export async function placeOrderLogic(
  doc: DynamoDBDocumentClient,
  t: Tables,
  caller: Caller,
  args: PlaceOrderArgs,
  now = new Date()
) {
  // ---- validación de entrada ----
  if (!isValidDateString(args.eventDate)) throw new OrderError('Fecha inválida (YYYY-MM-DD)');
  if (!DELIVERY_SLOTS.includes(args.deliveryTime)) throw new OrderError('Horario inválido');
  const address = (args.address ?? '').trim();
  if (address.length < 5 || address.length > 300) throw new OrderError('Dirección inválida');
  if (!Number.isInteger(args.peopleCount) || args.peopleCount < 1 || args.peopleCount > 10000) {
    throw new OrderError('Número de personas inválido');
  }

  const slots = await availableSlots(doc, t.slot, args.eventDate, now);
  if (!slots.includes(args.deliveryTime)) {
    throw new OrderError('Ese horario ya no está disponible, elige otro');
  }

  // ---- carrito y productos (precios SIEMPRE desde la base de datos) ----
  const lines = await cartLines(doc, t, caller);
  if (lines.length === 0) throw new OrderError('Tu carrito está vacío');
  if (lines.length > MAX_ORDER_LINES) throw new OrderError('Demasiados productos distintos en el pedido');

  // Agrupa por producto por si hubiera líneas duplicadas.
  const qtyByProduct = new Map<string, number>();
  for (const line of lines) {
    const q = Number(line.quantity);
    if (!Number.isInteger(q) || q < 1 || q > 500) throw new OrderError('Cantidad inválida en el carrito');
    qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) ?? 0) + q);
  }

  const productIds = [...qtyByProduct.keys()];
  const got = await doc.send(
    new BatchGetCommand({ RequestItems: { [t.product]: { Keys: productIds.map((id) => ({ id })) } } })
  );
  const products = new Map((got.Responses?.[t.product] ?? []).map((p) => [p.id as string, p]));

  const items: OrderItem[] = productIds.map((id) => {
    const p = products.get(id);
    if (!p) throw new OrderError('Un producto de tu carrito ya no existe');
    const quantity = qtyByProduct.get(id)!;
    if ((p.stock ?? 0) < quantity) throw new OrderError(`No hay stock suficiente de "${p.name}"`);
    return { productId: id, name: p.name, price: Number(p.price), quantity, imageUrl: p.imageUrl ?? null };
  });
  const total = items.reduce((sum, it) => sum + it.price * it.quantity, 0);

  // ---- transacción: pedido + stock + cupo + vaciar carrito ----
  const ts = now.toISOString();
  const order = {
    id: randomUUID(),
    __typename: 'Order',
    userId: caller.sub,
    userEmail: caller.email ?? '',
    userName: caller.name || caller.email || 'Usuario',
    eventDate: args.eventDate,
    deliveryTime: args.deliveryTime,
    address,
    peopleCount: args.peopleCount,
    items,
    total,
    status: 'Pending',
    createdAt: ts,
    updatedAt: ts,
  };

  const transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
    { Put: { TableName: t.order, Item: order, ConditionExpression: 'attribute_not_exists(id)' } },
    {
      Update: {
        TableName: t.slot,
        Key: { id: slotId(args.eventDate, args.deliveryTime) },
        UpdateExpression: 'SET #c = if_not_exists(#c, :zero) + :one, #tn = :tn, createdAt = if_not_exists(createdAt, :ts), updatedAt = :ts',
        ConditionExpression: 'attribute_not_exists(#c) OR #c < :max',
        ExpressionAttributeNames: { '#c': 'count', '#tn': '__typename' },
        ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':max': MAX_ORDERS_PER_SLOT, ':tn': 'SlotBooking', ':ts': ts },
      },
    },
    ...items.map((it) => ({
      Update: {
        TableName: t.product,
        Key: { id: it.productId },
        UpdateExpression: 'SET stock = stock - :q, updatedAt = :ts',
        ConditionExpression: 'attribute_exists(id) AND stock >= :q',
        ExpressionAttributeValues: { ':q': it.quantity, ':ts': ts },
      },
    })),
    ...lines.map((line) => ({
      Delete: { TableName: t.cartItem, Key: { id: line.id } },
    })),
  ];

  try {
    await doc.send(new TransactWriteCommand({ TransactItems: transactItems }));
  } catch (error) {
    if (error instanceof TransactionCanceledException) {
      const reasons = error.CancellationReasons ?? [];
      if (reasons[1]?.Code === 'ConditionalCheckFailed') {
        throw new OrderError('Ese horario se acaba de llenar, elige otro');
      }
      if (reasons.slice(2, 2 + items.length).some((r) => r?.Code === 'ConditionalCheckFailed')) {
        throw new OrderError('Un producto se quedó sin stock, revisa tu carrito');
      }
      throw new OrderError('El pedido cambió mientras se procesaba, inténtalo de nuevo');
    }
    throw error;
  }

  return order;
}
