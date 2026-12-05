import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
        '/socket.io': {
          target: env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
          ws: true,
        },
      },
    },
  }
})
