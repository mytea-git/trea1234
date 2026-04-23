import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    sourcemap: true
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:7860",
      "/editor": "http://127.0.0.1:7860",
      "/terminal": "http://127.0.0.1:7860",
      "/openclaw": "http://127.0.0.1:7860"
    }
  }
});

