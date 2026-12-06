import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Solo local: el tablero se sirve en 127.0.0.1, nunca en una interfaz pública.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    // El orbe WebGL trae three.js completo (@react-three/fiber importa todo el
    // namespace): ~930 kB minificado que no se puede partir más. Va en su propio
    // chunk y React en otro; la app queda bajo 500 kB. El límite cubre solo ese
    // caso: si otro chunk pasa de 1 MB, el aviso vuelve a aparecer.
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'three', test: /[\\/]node_modules[\\/](three|three-stdlib|@react-three)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
