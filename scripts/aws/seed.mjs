/**
 * Prepara un ambiente recién desplegado:
 *  1. Cuentas demo en Cognito (cliente siempre; admin solo si DEMO_ADMIN=true).
 *  2. Si la tabla de productos está vacía, migra el catálogo (amplify/seed/products.json)
 *     y copia las imágenes a S3. Si ya hay productos, no toca nada.
 *
 * Variables: DEMO_PASSWORD (secreto de GitHub), DEMO_ADMIN=true|false.
 * Es idempotente: se puede correr en cada despliegue.
 */
import fs from 'node:fs';
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  UsernameExistsException,
} from '@aws-sdk/client-cognito-identity-provider';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { ScanCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { loadOutputs, region, findTables, docClient, requireEnv, DEMO_CLIENT_EMAIL, DEMO_ADMIN_EMAIL } from './lib.mjs';

const outputs = loadOutputs();
const password = requireEnv('DEMO_PASSWORD');
const withAdmin = process.env.DEMO_ADMIN === 'true';
const cognito = new CognitoIdentityProviderClient({ region: region(outputs) });
const UserPoolId = outputs.auth.user_pool_id;

async function ensureUser(email, name, admin) {
  try {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId,
        Username: email,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'name', Value: name },
        ],
      })
    );
    console.log(`  creada ${email}`);
  } catch (e) {
    if (!(e instanceof UsernameExistsException)) throw e;
    console.log(`  ya existía ${email}`);
  }
  // Siempre se fija la contraseña del secreto, así rotarla es solo cambiar el secreto.
  await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId, Username: email, Password: password, Permanent: true }));
  const groupCmd = admin ? AdminAddUserToGroupCommand : AdminRemoveUserFromGroupCommand;
  await cognito.send(new groupCmd({ UserPoolId, Username: email, GroupName: 'admin' })).catch((e) => {
    if (admin) throw e; // quitar de un grupo al que no pertenece puede fallar: da igual
  });
}

console.log('Cuentas demo:');
await ensureUser(DEMO_CLIENT_EMAIL, 'Cliente Demo', false);
if (withAdmin) await ensureUser(DEMO_ADMIN_EMAIL, 'Admin Demo', true);
else console.log('  (sin admin demo en este ambiente)');

console.log('Productos:');
const tables = await findTables(outputs);
const ddb = docClient(outputs);
const existing = await ddb.send(new ScanCommand({ TableName: tables.Product, Select: 'COUNT', Limit: 1 }));
if (existing.Count > 0) {
  console.log('  la tabla ya tiene productos: no se migra nada');
} else {
  const s3 = new S3Client({ region: region(outputs) });
  const catalog = JSON.parse(fs.readFileSync('amplify/seed/products.json', 'utf8'));
  for (const p of catalog) {
    let imageUrl = null;
    if (p.sourceImageUrl) {
      try {
        const res = await fetch(p.sourceImageUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const type = res.headers.get('content-type') || 'image/jpeg';
        const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
        imageUrl = `products/${p.sourceId}.${ext}`;
        await s3.send(
          new PutObjectCommand({
            Bucket: outputs.storage.bucket_name,
            Key: imageUrl,
            Body: Buffer.from(await res.arrayBuffer()),
            ContentType: type,
          })
        );
      } catch (e) {
        console.warn(`  ! imagen de "${p.name}" no copiada (${e.message}); queda sin imagen`);
        imageUrl = null;
      }
    }
    const now = new Date().toISOString();
    await ddb.send(
      new PutCommand({
        TableName: tables.Product,
        Item: {
          id: p.sourceId,
          __typename: 'Product',
          name: p.name,
          description: p.description,
          price: p.price,
          stock: p.stock,
          imageUrl,
          category: p.category,
          isVegetarian: p.isVegetarian,
          isCombo: p.isCombo,
          createdAt: now,
          updatedAt: now,
        },
        ConditionExpression: 'attribute_not_exists(id)',
      })
    );
    console.log(`  + ${p.name}`);
  }
  console.log(`  ${catalog.length} productos migrados`);
}
