import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
  plugins: [react(), tailwind()],
  base: './',
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': process.env.VITE_API_PROXY_TARGET || 'http://localhost:5243',
      '/hubs': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:5243',
        ws: true,
      },
    },
  },
})

