import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { Schema } from '../../data/resource';
import { placeOrderLogic, OrderError, type Tables } from './logic';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

const tables: Tables = {
  product: process.env.PRODUCT_TABLE!,
  cartItem: process.env.CARTITEM_TABLE!,
  order: process.env.ORDER_TABLE!,
  slot: process.env.SLOT_TABLE!,
  cartByOwnerIndex: 'byOwner',
};

export const handler: Schema['placeOrder']['functionHandler'] = async (event) => {
  const identity = event.identity as { sub?: string; username?: string; claims?: Record<string, string> } | null;
  if (!identity?.sub) throw new Error('Debes iniciar sesión');
  try {
    const order = await placeOrderLogic(
      doc,
      tables,
      {
        sub: identity.sub,
        username: identity.username,
        email: identity.claims?.email,
        name: identity.claims?.name,
      },
      event.arguments
    );
    return {
      id: order.id,
      total: order.total,
      status: order.status,
      eventDate: order.eventDate,
      deliveryTime: order.deliveryTime,
    };
  } catch (error) {
    if (error instanceof OrderError) throw new Error(error.message);
    console.error(error);
    throw new Error('Error interno al procesar el pedido');
  }
};
