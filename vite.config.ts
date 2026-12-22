import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  server: {
    port: 1420,
    strictPort: true,
  },
  test: {
    environment: "happy-dom",
  },
});
