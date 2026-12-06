import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Solo local: el tablero se sirve en 127.0.0.1, nunca en una interfaz pública.
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
