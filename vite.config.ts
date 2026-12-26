import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages serviert unter /musikclient/
export default defineConfig({
  base: '/musikclient/',
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },   // Versionsstand, sichtbar unter Optionen
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Musikclient',
        short_name: 'Musik',
        description: 'Persönlicher Musik-Client auf Spotify-Basis',
        theme_color: '#050912',
        background_color: '#050912',
        display: 'standalone',
        icons: [
          { src: 'icon-glas-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-glas-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-glas-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { navigateFallbackDenylist: [/\?code=/] },
    }),
  ],
})
