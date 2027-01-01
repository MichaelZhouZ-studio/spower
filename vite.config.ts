import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Windows cannot reliably read emitted assets whose filename ends in "." (pdf.js
// license asset from @local/slidekit). Normalize the emitted name and rewrite
// in-bundle URL references at build time; no runtime or kernel changes.
function normalizeTrailingDotAssets(): Plugin {
  const renames = new Map<string, string>();
  return {
    name: "normalize-trailing-dot-assets",
    generateBundle(_options, bundle) {
      for (const [name, item] of Object.entries(bundle)) {
        if (name.endsWith(".")) {
          const clean = `${name}txt`;
          renames.set(name, clean);
          item.fileName = clean;
          bundle[clean] = item;
          delete bundle[name];
        }
      }
      if (renames.size === 0) return;
      for (const item of Object.values(bundle)) {
        if (item.type === "chunk") {
          let code = item.code;
          for (const [from, to] of renames) code = code.replaceAll(from, to);
          item.code = code;
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  cacheDir: "node_modules/.vite-spower",
  plugins: [react(), normalizeTrailingDotAssets()],
  // Browser PPTX bridge uses stored ZIP entries; no node:zlib in the bundle.
  // Vitest (mode=test) keeps real node:zlib for CLI/core tests.
  resolve: mode === "test" ? {} : {
    alias: { "node:zlib": fileURLToPath(new URL("./src/pptx/browserZlib.ts", import.meta.url)) },
  },
  build: {
    target: "es2022",
    outDir: "dist-app",
    emptyOutDir: false, // overwrite in place; avoids bulk-deleting generated assets
  },
  server: {
    port: 5173,
  },
  test: {
    exclude: ["vendor/**", "node_modules/**", "dist/**", "dist-app/**"],
  },
}));
