import express from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { z } from 'zod';
import {
  DELIVERY_SLOTS,
  MAX_ORDERS_PER_SLOT,
  MIN_LEAD_MINUTES,
  ORDER_STATUSES,
  MAX_CART_QUANTITY,
  MAX_IMAGE_BYTES,
} from './config.js';
import { HttpError, route, badRequest, notFound, forbidden, unauthorized, conflict } from './errors.js';
import { nowInBusinessTz, slotToMinutes, isValidDateString } from './time.js';

// ---------- validación ----------

const parse = (schema, data) => {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join('.');
    throw badRequest(field ? `Dato inválido en "${field}": ${issue.message}` : issue.message);
  }
  return result.data;
};

const dateString = z.string().refine(isValidDateString, 'fecha inválida (formato YYYY-MM-DD)');
const quantity = z.number().int().min(1).max(MAX_CART_QUANTITY);

const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  price: z.number().int().min(0).max(100_000_000),
  description: z.string().trim().max(2000).default(''),
  stock: z.number().int().min(0).max(1_000_000),
  imageUrl: z.string().trim().url().max(2000).or(z.literal('')).default(''),
  category: z.string().trim().min(1).max(60),
  isVegetarian: z.boolean().default(false),
  isCombo: z.boolean().default(false),
});

// El cliente puede enviar más campos (items, total, userId...): se IGNORAN.
// Precios, total y usuario siempre se calculan en el servidor.
const orderSchema = z.object({
  eventDate: dateString,
  deliveryTime: z.enum(DELIVERY_SLOTS),
  address: z.string().trim().min(5).max(300),
  peopleCount: z.number().int().min(1).max(10_000),
});

// ---------- helpers ----------

const db = () => getFirestore();
const cartCol = (uid) => db().collection('users').doc(uid).collection('cart');

const serialize = (doc) => ({ id: doc.id, ...doc.data() });

const millis = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0);
const byCreatedAtDesc = (a, b) => millis(b.createdAt) - millis(a.createdAt);

const requireAdmin = (req) => {
  if (req.user.role !== 'admin') throw forbidden('Solo administradores');
};

/** Horarios con cupo para una fecha (considera anticipación mínima si es hoy). */
async function availableSlots(date, { tx } = {}) {
  const now = nowInBusinessTz();
  if (date < now.date) return [];

  const query = db().collection('orders').where('eventDate', '==', date);
  const snap = tx ? await tx.get(query) : await query.get();
  const taken = {};
  for (const doc of snap.docs) {
    const { deliveryTime, status } = doc.data();
    if (status === 'Cancelled') continue;
    taken[deliveryTime] = (taken[deliveryTime] || 0) + 1;
  }

  return DELIVERY_SLOTS.filter((slot) => {
    if ((taken[slot] || 0) >= MAX_ORDERS_PER_SLOT) return false;
    if (date === now.date && slotToMinutes(slot) < now.minutes + MIN_LEAD_MINUTES) return false;
    return true;
  });
}

// ---------- app ----------

export function createApp() {
  const app = express();
  app.use(cors({ origin: true }));
  app.use(express.json({ limit: '8mb' }));

  // Autenticación: todas las rutas requieren un ID token válido de Firebase.
  app.use(
    route(async (req, _res, next) => {
      const header = req.get('Authorization') || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!token) throw unauthorized();
      let decoded;
      try {
        decoded = await getAuth().verifyIdToken(token);
      } catch {
        throw unauthorized('Tu sesión expiró, inicia sesión nuevamente');
      }
      const profile = (await db().collection('users').doc(decoded.uid).get()).data() || {};
      req.user = {
        uid: decoded.uid,
        email: decoded.email || profile.email || '',
        name: profile.name || decoded.name || '',
        role: profile.role === 'admin' ? 'admin' : 'user',
      };
      next();
    })
  );

  // ----- carrito -----

  app.get(
    '/cart',
    route(async (req, res) => {
      const snap = await cartCol(req.user.uid).get();
      const items = await Promise.all(
        snap.docs.map(async (doc) => {
          const { productId, quantity: qty } = doc.data();
          const product = await db().collection('products').doc(productId).get();
          return {
            id: doc.id,
            productId,
            quantity: qty,
            product: product.exists ? { id: product.id, ...product.data() } : null,
          };
        })
      );
      res.json(items);
    })
  );

  /** Agrega `quantity` unidades del producto (suma si ya estaba en el carrito). */
  app.post(
    '/cart',
    route(async (req, res) => {
      const { productId, quantity: qty } = parse(
        z.object({ productId: z.string().min(1).max(200), quantity: quantity.default(1) }),
        req.body
      );
      const productRef = db().collection('products').doc(productId);
      const lineRef = cartCol(req.user.uid).doc(productId);
      const result = await db().runTransaction(async (tx) => {
        const [product, line] = await Promise.all([tx.get(productRef), tx.get(lineRef)]);
        if (!product.exists) throw notFound('El producto no existe');
        const newQty = (line.exists ? line.data().quantity : 0) + qty;
        if (newQty > (product.data().stock ?? 0)) throw conflict('No hay stock suficiente');
        if (newQty > MAX_CART_QUANTITY) throw badRequest('Cantidad máxima superada');
        tx.set(lineRef, { productId, quantity: newQty, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return { id: lineRef.id, productId, quantity: newQty };
      });
      res.status(201).json(result);
    })
  );

  /** Fija la cantidad de una línea del carrito. */
  app.put(
    '/cart/:itemId',
    route(async (req, res) => {
      const { quantity: qty } = parse(z.object({ quantity }), req.body);
      const lineRef = cartCol(req.user.uid).doc(req.params.itemId);
      const result = await db().runTransaction(async (tx) => {
        const line = await tx.get(lineRef);
        if (!line.exists) throw notFound('El producto no está en tu carrito');
        const product = await tx.get(db().collection('products').doc(line.data().productId));
        if (!product.exists) throw notFound('El producto ya no existe');
        if (qty > (product.data().stock ?? 0)) throw conflict('No hay stock suficiente');
        tx.update(lineRef, { quantity: qty, updatedAt: FieldValue.serverTimestamp() });
        return { id: line.id, productId: line.data().productId, quantity: qty };
      });
      res.json(result);
    })
  );

  app.delete(
    '/cart/:itemId',
    route(async (req, res) => {
      await cartCol(req.user.uid).doc(req.params.itemId).delete();
      res.json({ ok: true });
    })
  );

  // ----- horarios -----

  app.get(
    '/available-times',
    route(async (req, res) => {
      const { date } = parse(z.object({ date: dateString }), req.query);
      res.json(await availableSlots(date));
    })
  );

  // ----- pedidos -----

  app.post(
    '/orders',
    route(async (req, res) => {
      const input = parse(orderSchema, req.body);
      const { uid, email, name } = req.user;

      const order = await db().runTransaction(async (tx) => {
        const cartSnap = await tx.get(cartCol(uid));
        if (cartSnap.empty) throw badRequest('Tu carrito está vacío');

        const lines = cartSnap.docs.map((d) => d.data());
        const productRefs = lines.map((l) => db().collection('products').doc(l.productId));
        const products = await tx.getAll(...productRefs);

        const slots = await availableSlots(input.eventDate, { tx });
        if (!slots.includes(input.deliveryTime)) {
          throw conflict('Ese horario ya no está disponible, elige otro');
        }

        const items = lines.map((line, i) => {
          const product = products[i];
          if (!product.exists) throw conflict('Un producto de tu carrito ya no existe');
          const p = product.data();
          if ((p.stock ?? 0) < line.quantity) throw conflict(`No hay stock suficiente de "${p.name}"`);
          return {
            productId: product.id,
            name: p.name,
            price: p.price,
            quantity: line.quantity,
            imageUrl: p.imageUrl || '',
          };
        });
        const total = items.reduce((sum, it) => sum + it.price * it.quantity, 0);

        const orderRef = db().collection('orders').doc();
        const data = {
          ...input,
          items,
          total,
          userId: uid,
          userEmail: email,
          userName: name || 'Usuario',
          status: 'Pending',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        tx.set(orderRef, data);
        items.forEach((it, i) => tx.update(productRefs[i], { stock: FieldValue.increment(-it.quantity) }));
        cartSnap.docs.forEach((d) => tx.delete(d.ref));
        return { id: orderRef.id, ...data, createdAt: undefined, updatedAt: undefined };
      });

      res.status(201).json(order);
    })
  );

  app.get(
    '/orders',
    route(async (req, res) => {
      requireAdmin(req);
      // Sin orderBy en la consulta: así también aparecen pedidos antiguos sin createdAt.
      const snap = await db().collection('orders').get();
      res.json(snap.docs.map(serialize).sort(byCreatedAtDesc));
    })
  );

  app.get(
    '/users/:uid/orders',
    route(async (req, res) => {
      if (req.params.uid !== req.user.uid && req.user.role !== 'admin') throw forbidden();
      const snap = await db().collection('orders').where('userId', '==', req.params.uid).get();
      res.json(snap.docs.map(serialize).sort(byCreatedAtDesc));
    })
  );

  app.put(
    '/orders/:orderId',
    route(async (req, res) => {
      requireAdmin(req);
      const { status } = parse(z.object({ status: z.enum(ORDER_STATUSES) }), req.body);
      const ref = db().collection('orders').doc(req.params.orderId);
      if (!(await ref.get()).exists) throw notFound('El pedido no existe');
      await ref.update({ status, updatedAt: FieldValue.serverTimestamp() });
      res.json({ id: ref.id, status });
    })
  );

  // ----- productos (solo admin) -----

  app.post(
    '/products',
    route(async (req, res) => {
      requireAdmin(req);
      const data = parse(productSchema, req.body);
      const ref = await db()
        .collection('products')
        .add({ ...data, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      res.status(201).json({ id: ref.id, ...data });
    })
  );

  app.put(
    '/products/:productId',
    route(async (req, res) => {
      requireAdmin(req);
      const data = parse(productSchema.partial(), req.body);
      const ref = db().collection('products').doc(req.params.productId);
      if (!(await ref.get()).exists) throw notFound('El producto no existe');
      await ref.update({ ...data, updatedAt: FieldValue.serverTimestamp() });
      res.json({ id: ref.id, ...data });
    })
  );

  app.delete(
    '/products/:productId',
    route(async (req, res) => {
      requireAdmin(req);
      await db().collection('products').doc(req.params.productId).delete();
      res.json({ ok: true });
    })
  );

  // ----- imágenes (solo admin) -----

  app.post(
    '/upload-image',
    route(async (req, res) => {
      requireAdmin(req);
      const { image } = parse(z.object({ image: z.string().max(MAX_IMAGE_BYTES * 1.4) }), req.body);
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
      if (!match) throw badRequest('La imagen debe ser JPG, PNG o WEBP');
      const [, contentType, base64] = match;
      const buffer = Buffer.from(base64, 'base64');
      if (buffer.length > MAX_IMAGE_BYTES) throw badRequest('La imagen supera los 5 MB');

      const ext = contentType.split('/')[1].replace('jpeg', 'jpg');
      const path = `products/${randomUUID()}.${ext}`;
      const token = randomUUID();
      const bucket = getStorage().bucket();
      await bucket.file(path).save(buffer, {
        contentType,
        metadata: { metadata: { firebaseStorageDownloadTokens: token } },
      });

      const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST
        ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`
        : 'https://firebasestorage.googleapis.com';
      const imageUrl = `${host}/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
      res.status(201).json({ imageUrl });
    })
  );

  // ----- errores -----

  app.use((_req, _res, next) => next(notFound('Ruta no encontrada')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ message: err.message });
      return;
    }
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ message: 'El archivo es demasiado grande' });
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ message: 'JSON inválido' });
      return;
    }
    console.error(err);
    res.status(500).json({ message: 'Error interno del servidor' });
  });

  return app;
}
