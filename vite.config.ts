import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': 'http://localhost:8787' },
    // Wrangler's local D1 lives here — writes must not trigger page reloads.
    watch: { ignored: ['**/.wrangler/**', '**/assets-src/**'] },
  },
})
