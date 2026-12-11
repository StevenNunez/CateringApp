import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { Schema } from '../../data/resource';
import { isValidDateString } from '../shared/time';
import { availableSlots } from '../shared/slots';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export const handler: Schema['availableTimes']['functionHandler'] = async (event) => {
  const { date } = event.arguments;
  if (!isValidDateString(date)) throw new Error('Fecha inválida (YYYY-MM-DD)');
  return availableSlots(doc, process.env.SLOT_TABLE!, date);
};
