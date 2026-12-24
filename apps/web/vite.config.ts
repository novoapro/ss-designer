import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
export default defineConfig({ root: import.meta.dirname, plugins: [react()], server: { proxy: { '/api': { target: 'http://127.0.0.1:4170', changeOrigin: true } } } })
