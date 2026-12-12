import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/**
 * `npm run dev:mock`: la app funciona SIN AWS. Reemplaza la capa de datos, la
 * autenticación y la configuración de Amplify por versiones simuladas en
 * src/mock/ (datos en localStorage). Cuentas: demo@cateringapp.test y
 * admin-demo@cateringapp.test, contraseña Demo1234. Código de registro: 123456.
 */
function mockBackend() {
  const src = path.resolve(__dirname, 'src');
  const swaps = {
    [path.join(src, 'api/backend.js')]: path.join(src, 'mock/backend.js'),
    [path.join(src, 'api/auth.js')]: path.join(src, 'mock/auth.js'),
    [path.join(src, 'amplifyConfig.js')]: path.join(src, 'mock/amplifyConfig.js'),
  };
  return {
    name: 'cateringapp-mock-backend',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved && swaps[resolved.id] ? swaps[resolved.id] : null;
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'mock' && mockBackend()].filter(Boolean),
}));
