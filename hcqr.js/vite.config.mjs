import { fileURLToPath } from "node:url";

// The published library copies vendor to dist/runtime. During local development
// load the exact same code directly, so edits to src do not require an npm pack.
export default {
  resolve: {
    alias: [
      {
        find: /^\.\/runtime\//,
        replacement: fileURLToPath(new URL("./vendor/", import.meta.url)),
      },
    ],
  },
  optimizeDeps: {
    include: [
      "lexical",
      "@lexical/history",
      "@lexical/rich-text",
      "@lexical/selection",
    ],
  },
  esbuild: { jsx: "automatic" },
  build: { outDir: "example-dist" },
};
