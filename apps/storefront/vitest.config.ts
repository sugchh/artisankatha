import path from "node:path"

import { defineConfig } from "vitest/config"

// The `@/` of tsconfig.json, so a test loads a file the way the app does.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
})
