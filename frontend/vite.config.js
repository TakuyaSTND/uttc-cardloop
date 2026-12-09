import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (process.env.VERCEL) {
    const origin = new URL(env.VITE_CARDLOOP_API_ORIGIN || 'http://localhost');
    if (origin.protocol !== 'https:' || ['localhost', '127.0.0.1'].includes(origin.hostname)) {
      throw new Error('Set VITE_CARDLOOP_API_ORIGIN to the Cloud Run HTTPS origin.');
    }
  }
  const proxy = { '/api': env.CARDLOOP_DEV_PROXY || 'http://127.0.0.1:8787' };
  return { plugins: [react()], server: { proxy }, preview: { proxy } };
});
