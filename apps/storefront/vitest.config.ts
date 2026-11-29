import path from "node:path"

import { defineConfig } from "vitest/config"

// The `@/` of tsconfig.json, so a test loads a file the way the app does.
// The root's node_modules holds Medusa's React 18, and the storefront's React 19 can't draw its
// elements. lucide-react sits at the root, and on Node its entry is a CommonJS file that requires
// the root's React. So Vite reads lucide-react itself, in its ES module build, and gives every
// import of React the storefront's own copy.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
    dedupe: ["react", "react-dom"],
  },
  ssr: { noExternal: ["lucide-react"], resolve: { conditions: ["module"] } },
})
