import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { placeOrder } from '../functions/place-order/resource';
import { availableTimes } from '../functions/available-times/resource';

/**
 * Modelo de datos de CateringApp (AppSync + DynamoDB).
 *
 * Reglas de acceso:
 * - Product: todos leen (incluso sin sesión); solo el grupo admin escribe.
 * - CartItem: cada usuario ve y edita SOLO su carrito.
 * - Order: el cliente solo LEE sus pedidos; se crean únicamente vía placeOrder
 *   (que calcula precios en el servidor). El admin lee y cambia estados.
 * - SlotBooking: contador de pedidos por horario, solo lo escribe placeOrder.
 */
const schema = a.schema({
  OrderStatus: a.enum(['Pending', 'Confirmed', 'InProgress', 'Shipped', 'Delivered', 'Cancelled']),

  OrderItem: a.customType({
    productId: a.id().required(),
    name: a.string().required(),
    price: a.integer().required(),
    quantity: a.integer().required(),
    imageUrl: a.string(),
  }),

  Product: a
    .model({
      name: a.string().required(),
      description: a.string(),
      price: a.integer().required(),
      stock: a.integer().required(),
      imageUrl: a.string(),
      category: a.string().required(),
      isVegetarian: a.boolean().default(false),
      isCombo: a.boolean().default(false),
    })
    .authorization((allow) => [
      allow.guest().to(['read']),
      allow.authenticated().to(['read']),
      allow.group('admin'),
    ]),

  CartItem: a
    .model({
      productId: a.id().required(),
      quantity: a.integer().required(),
      // El dueño no se puede reasignar (solo leer); lo fija AppSync al crear.
      owner: a.string().authorization((allow) => [allow.owner().identityClaim('sub').to(['read', 'delete'])]),
    })
    .secondaryIndexes((index) => [index('owner').name('byOwner').queryField('listCartItemsByOwner')])
    .authorization((allow) => [allow.owner().identityClaim('sub')]),

  Order: a
    .model({
      userId: a.string(),
      userEmail: a.string(),
      userName: a.string(),
      eventDate: a.date().required(),
      deliveryTime: a.string().required(),
      address: a.string().required(),
      peopleCount: a.integer().required(),
      items: a.ref('OrderItem').array(),
      total: a.integer().required(),
      status: a.ref('OrderStatus'),
    })
    .authorization((allow) => [
      allow.ownerDefinedIn('userId').identityClaim('sub').to(['read']),
      allow.group('admin').to(['read', 'update', 'delete']),
    ]),

  SlotBooking: a
    .model({ count: a.integer() })
    .authorization((allow) => [allow.group('admin').to(['read'])]),

  PlaceOrderResult: a.customType({
    id: a.id().required(),
    total: a.integer().required(),
    status: a.string().required(),
    eventDate: a.string().required(),
    deliveryTime: a.string().required(),
  }),

  availableTimes: a
    .query()
    .arguments({ date: a.string().required() })
    .returns(a.string().array())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(availableTimes)),

  placeOrder: a
    .mutation()
    .arguments({
      eventDate: a.string().required(),
      deliveryTime: a.string().required(),
      address: a.string().required(),
      peopleCount: a.integer().required(),
    })
    .returns(a.ref('PlaceOrderResult'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(placeOrder)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
