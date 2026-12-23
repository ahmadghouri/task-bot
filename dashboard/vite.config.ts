import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const API = process.env.DASHBOARD_API ?? "http://127.0.0.1:4781"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    assetsInlineLimit: 0, // the server's CSP allows files, not data: fonts or scripts
  },
  // "npm run dev": the pages come from Vite, the data from the real server.
  // It accepts only its own address, so Host and Origin are rewritten here.
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: API,
        changeOrigin: true,
        configure: (proxy) =>
          proxy.on("proxyReq", (request) => {
            if (request.getHeader("origin")) request.setHeader("origin", API)
          }),
      },
    },
  },
})
