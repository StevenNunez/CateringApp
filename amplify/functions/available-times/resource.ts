import { defineFunction } from '@aws-amplify/backend';

export const availableTimes = defineFunction({
  name: 'available-times',
  entry: './handler.ts',
  timeoutSeconds: 10,
  memoryMB: 128,
  resourceGroupName: 'data',
});
