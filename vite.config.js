import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

// `--mode mock` usa un servidor simulado (sin Supabase) para probar.
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // La app queda instalada en el celular: contra la compu se juega sin conexión
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // se registra en main.jsx para buscar actualizaciones al volver a la app
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'naipes/*.webp', 'voces/*/*.mp3'],
      manifest: {
        name: 'Trucazo',
        short_name: 'Trucazo',
        lang: 'es',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#2A1B14',
        theme_color: '#2A1B14',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
        ],
      },
      workbox: {
        importScripts: ['push-sw.js'], // notificaciones push
        globPatterns: ['**/*.{js,css,html,svg,png,webp}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/privacidad\.html$/, /terminos\.html$/, /licencias\.html$/], // páginas aparte, no la app
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: { cacheName: 'google-fonts', cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url }) => url.pathname.includes('/storage/v1/object/public/avatars/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'avatars', cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  base: './',
  resolve: {
    alias: {
      '@api': fileURLToPath(new URL(mode === 'mock' ? './src/api/mock.js' : './src/api/supabase.js', import.meta.url)),
    },
  },
}))
