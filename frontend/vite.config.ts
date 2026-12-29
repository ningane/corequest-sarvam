import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In dev, /api/* is proxied to the FastAPI backend so the browser never needs CORS.
// Override the target with COREQUEST_API_PROXY if your backend runs elsewhere.
const apiTarget = process.env.COREQUEST_API_PROXY ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Bind IPv4 loopback explicitly: on Windows, Node resolves "localhost" to ::1 only,
    // which browsers that try 127.0.0.1 first (e.g. Chrome) cannot reach.
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
  },
});
