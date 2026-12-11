import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { storage } from './storage/resource';
import { placeOrder } from './functions/place-order/resource';
import { availableTimes } from './functions/available-times/resource';

const backend = defineBackend({ auth, data, storage, placeOrder, availableTimes });

// Las funciones trabajan directo sobre DynamoDB (para usar transacciones).
const tables = backend.data.resources.tables;
const orderFn = backend.placeOrder.resources.lambda;
const timesFn = backend.availableTimes.resources.lambda;

backend.placeOrder.addEnvironment('PRODUCT_TABLE', tables.Product.tableName);
backend.placeOrder.addEnvironment('CARTITEM_TABLE', tables.CartItem.tableName);
backend.placeOrder.addEnvironment('ORDER_TABLE', tables.Order.tableName);
backend.placeOrder.addEnvironment('SLOT_TABLE', tables.SlotBooking.tableName);
tables.Product.grantReadWriteData(orderFn);
tables.CartItem.grantReadWriteData(orderFn);
tables.Order.grantReadWriteData(orderFn);
tables.SlotBooking.grantReadWriteData(orderFn);

backend.availableTimes.addEnvironment('SLOT_TABLE', tables.SlotBooking.tableName);
tables.SlotBooking.grantReadData(timesFn);

// Contraseñas: mínimo 8 caracteres con mayúscula, minúscula y número.
const { cfnUserPool } = backend.auth.resources.cfnResources;
cfnUserPool.policies = {
  passwordPolicy: {
    minimumLength: 8,
    requireLowercase: true,
    requireUppercase: true,
    requireNumbers: true,
    requireSymbols: false,
    temporaryPasswordValidityDays: 7,
  },
};
