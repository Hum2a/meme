import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const stub = fileURLToPath(new URL("./src/lib/resvg-wasm.test-stub.ts", import.meta.url));

export default defineConfig({
  plugins: [
    {
      name: "wasm-stub",
      enforce: "pre",
      resolveId(id: string) {
        if (id.endsWith(".wasm")) return stub;
        return null;
      },
    } as never,
  ],
  test: { testTimeout: 30_000 },
});
