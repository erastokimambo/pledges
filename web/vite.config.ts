import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
// @ts-expect-error plain JS build script
import { prerender } from './scripts/prerender.mjs'

// Writes the public pages as ready-made HTML (/, /sw) plus robots.txt and sitemap.xml, so search
// engines and WhatsApp link previews see the content. Runs before the offline worker lists the files.
function prerenderPublicPages(siteUrl: string): Plugin {
  return {
    name: 'prerender-public-pages',
    apply: (_, env) => env.command === 'build' && !env.isSsrBuild,
    closeBundle: {
      order: 'pre',
      sequential: true,
      async handler() {
        if (!existsSync('dist-ssr/prerender.js')) {
          this.warn('dist-ssr/prerender.js not found: public pages not pre-rendered (use npm run build)')
          return
        }
        await prerender(siteUrl)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    prerenderPublicPages(loadEnv(mode, process.cwd(), 'VITE_').VITE_PUBLIC_URL),
    // Installable website that opens without signal (app shell cached). Data still needs a connection.
    // The Android app (Capacitor) ships the files inside the app, so it does not register the worker.
    VitePWA({
      injectRegister: null,
      // After prerenderPublicPages, so the worker caches the finished pages.
      integration: { closeBundleOrder: 'post' },
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'brand/*.svg'],
      manifest: {
        name: 'Michango · Pledges',
        short_name: 'Michango',
        description: 'Pledges, mobile-money payments, invitation cards and budgets for wedding and event committees.',
        lang: 'sw',
        start_url: '/events',
        scope: '/',
        display: 'standalone',
        background_color: '#FAF8F5',
        theme_color: '#0B4F3E',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The plain app shell, not the ready-made public page.
        navigateFallback: '/app.html',
        // Guest card pages and the Supabase API always go to the network.
        navigateFallbackDenylist: [/^\/functions\//, /^\/rest\//, /^\/auth\//],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
}))
