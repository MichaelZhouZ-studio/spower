import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * v0.6.0 Step 1: dedicated single-file distribution build.
 * No extra npm dependency: Vite inlines all dynamic chunks and assets
 * (data: URIs) so the resulting .ppjs.html needs zero network / zero install.
 */
export default defineConfig({
  cacheDir: "node_modules/.vite-spower-single",
  plugins: [react()],
  base: "./",
  define: { __SPOWER_DISTRIBUTION__: JSON.stringify("ppjs.html") },
  build: {
    target: "es2022",
    outDir: "dist-single",
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
