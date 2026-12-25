import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: process.env.VITE_DESKTOP === 'true' ? './' : '/',
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    host: true,
    port: Number(process.env.E2E_FRONTEND_PORT || 5173),
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.E2E_BACKEND_PORT || 8000}`,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  }
})
