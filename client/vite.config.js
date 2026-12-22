import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The crypto suites run in parallel and can starve each other on a busy machine.
  test: { testTimeout: 20000 },
})
