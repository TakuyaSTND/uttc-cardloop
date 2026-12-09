import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (process.env.VERCEL) {
    const pending = env.VITE_CARDLOOP_API_PENDING === '1';
    if (env.VITE_CARDLOOP_API_ORIGIN) {
      const origin = new URL(env.VITE_CARDLOOP_API_ORIGIN);
      if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password ||
          ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || pending) {
        throw new Error('Set the Cloud Run HTTPS origin and remove VITE_CARDLOOP_API_PENDING.');
      }
    } else if (!pending) {
      throw new Error('Set the Cloud Run HTTPS origin, or set VITE_CARDLOOP_API_PENDING=1 for an unconnected frontend.');
    }
  }
  const proxy = { '/api': env.CARDLOOP_DEV_PROXY || 'http://127.0.0.1:8787' };
  return { plugins: [react()], server: { proxy }, preview: { proxy } };
});
