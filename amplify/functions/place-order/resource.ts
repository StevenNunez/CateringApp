import { defineFunction } from '@aws-amplify/backend';

export const placeOrder = defineFunction({
  name: 'place-order',
  entry: './handler.ts',
  timeoutSeconds: 15,
  memoryMB: 256,
  // Se agrupa con "data" para evitar dependencias circulares entre stacks.
  resourceGroupName: 'data',
});
