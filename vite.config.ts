import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

// The Cloudflare plugin runs the Worker (worker/index.ts) inside the Vite dev server,
// so `npm run dev` serves the React app and the /api routes together.
export default defineConfig({
  plugins: [react(), cloudflare()],
});
