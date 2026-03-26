import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { inspectorPlugin } from "./src/dev-plugins/inspector-plugin"

// https://vite.dev/config/
export default defineConfig({
  plugins: [inspectorPlugin(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
