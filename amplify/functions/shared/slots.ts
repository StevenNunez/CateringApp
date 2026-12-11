import { BatchGetCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { DELIVERY_SLOTS, MAX_ORDERS_PER_SLOT, MIN_LEAD_MINUTES } from './config';
import { nowInBusinessTz, slotToMinutes } from './time';

export const slotId = (date: string, slot: string) => `${date}#${slot}`;

/** Horarios con cupo para la fecha (respeta anticipación mínima si es hoy). */
export async function availableSlots(
  doc: DynamoDBDocumentClient,
  slotTable: string,
  date: string,
  now = new Date()
): Promise<string[]> {
  const today = nowInBusinessTz(now);
  if (date < today.date) return [];

  const res = await doc.send(
    new BatchGetCommand({
      RequestItems: {
        [slotTable]: { Keys: DELIVERY_SLOTS.map((s) => ({ id: slotId(date, s) })) },
      },
    })
  );
  const taken: Record<string, number> = {};
  for (const item of res.Responses?.[slotTable] ?? []) {
    taken[item.id as string] = Number(item.count ?? 0);
  }

  return DELIVERY_SLOTS.filter((slot) => {
    if ((taken[slotId(date, slot)] ?? 0) >= MAX_ORDERS_PER_SLOT) return false;
    if (date === today.date && slotToMinutes(slot) < today.minutes + MIN_LEAD_MINUTES) return false;
    return true;
  });
}
