import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests don't start the Cloudflare dev runtime.
// The Worker only uses web-standard APIs (fetch, Request, Response, crypto), which Node provides.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
