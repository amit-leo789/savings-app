import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'הכסף שלי',
        short_name: 'הכסף שלי',
        description: 'מעקב הוצאות, הכנסות, חסכונות וחובות',
        lang: 'he',
        dir: 'rtl',
        display: 'standalone',
        background_color: '#f6f7fb',
        theme_color: '#1f6f5c',
        start_url: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
  },
});
