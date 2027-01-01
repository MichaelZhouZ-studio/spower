import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  cacheDir: "node_modules/.vite-spower",
  plugins: [react()],
  build: {
    target: "es2022",
  },
  server: {
    port: 5173,
  },
  test: {
    exclude: ["vendor/**", "node_modules/**", "dist/**"],
  },
});
