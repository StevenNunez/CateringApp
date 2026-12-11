/**
 * Utilidades compartidas por los scripts que corren en GitHub Actions contra AWS.
 * Leen amplify_outputs.json (lo genera `npx ampx generate outputs`).
 */
import fs from 'node:fs';
import { AppSyncClient, ListGraphqlApisCommand } from '@aws-sdk/client-appsync';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export function loadOutputs(path = 'amplify_outputs.json') {
  if (!fs.existsSync(path)) throw new Error(`No existe ${path}. Corre antes: npx ampx generate outputs`);
  return JSON.parse(fs.readFileSync(path, 'utf8'));
}

export const region = (outputs) => outputs.auth.aws_region;

/** Nombres de las tablas de DynamoDB del ambiente (Modelo-apiId-NONE). */
export async function findTables(outputs) {
  const appsync = new AppSyncClient({ region: region(outputs) });
  let nextToken;
  do {
    const page = await appsync.send(new ListGraphqlApisCommand({ nextToken }));
    const api = page.graphqlApis?.find((a) => a.uris?.GRAPHQL === outputs.data.url);
    if (api) {
      const t = (model) => `${model}-${api.apiId}-NONE`;
      return { Product: t('Product'), CartItem: t('CartItem'), Order: t('Order'), SlotBooking: t('SlotBooking') };
    }
    nextToken = page.nextToken;
  } while (nextToken);
  throw new Error(`No se encontró la API de AppSync ${outputs.data.url}`);
}

export const docClient = (outputs) =>
  DynamoDBDocumentClient.from(new DynamoDBClient({ region: region(outputs) }), {
    marshallOptions: { removeUndefinedValues: true },
  });

export function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

export const DEMO_CLIENT_EMAIL = 'demo@cateringapp.test';
export const DEMO_ADMIN_EMAIL = 'admin-demo@cateringapp.test';
