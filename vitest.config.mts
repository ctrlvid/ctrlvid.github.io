import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // An IndexedDB for tests, new for each file.
    setupFiles: ["fake-indexeddb/auto"],
  },
});
