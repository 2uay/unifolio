import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'

// In dev, proxy /api/* through to a deployed Vercel target that runs the
// serverless functions. unifolio.ca = production = the `main` branch's
// latest build. If you're working on a feature branch like cJHPd, the
// API fixes haven't shipped to unifolio.ca yet, so set
// VITE_API_TARGET to the branch's Vercel preview URL — that way local
// dev hits YOUR code, not stale main.
//
// Vercel auto-generates preview URLs of the form:
//   https://{project}-git-{branch-with-slashes-as-dashes}-{org}.vercel.app
// For this project + branch `claude/cjhpd-autodev`:
//   https://unifolio-wealth-core-git-claude-cjhpd-autodev-2uay.vercel.app
// (the org slug "2uay" comes from the Vercel personal-account slug)
//
// Usage:
//   VITE_API_TARGET=https://<preview-url> npm run dev
// or:
//   echo 'VITE_API_TARGET=https://...' >> .env.local && npm run dev
//
// Why a proxy at all (vs direct-to-Yahoo)? Three reasons:
//   1. Vercel CDN caches Yahoo for 6h, so refreshes are free.
//   2. The Vercel functions send the right UA/headers Yahoo expects.
//   3. CORS — browsers won't let us hit Yahoo direct from localhost.
const PROD_API_TARGET = process.env.VITE_API_TARGET || 'https://unifolio.ca';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react':    ['react', 'react-dom', 'react-router-dom'],
          'vendor-charts':   ['recharts'],
          'vendor-motion':   ['framer-motion'],
          'vendor-radix':    ['@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-select', '@radix-ui/react-tooltip', '@radix-ui/react-popover', '@radix-ui/react-tabs'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-query':    ['@tanstack/react-query'],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: PROD_API_TARGET,
        changeOrigin: true,
        secure: true,
      },
    },
  },
});
