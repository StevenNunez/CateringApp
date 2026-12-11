import { initializeApp } from 'firebase-admin/app';
import { onRequest } from 'firebase-functions/v2/https';
import { createApp } from './src/app.js';

initializeApp();

/**
 * API de CateringApp.
 * URL: https://us-central1-<proyecto>.cloudfunctions.net/api
 */
export const api = onRequest(
  { region: 'us-central1', memory: '256MiB', timeoutSeconds: 60, maxInstances: 10 },
  createApp()
);
