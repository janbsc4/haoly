import { defineConfig } from "astro/config";
import react from "@astrojs/react";

import { studyScriptPreloads } from "./scripts/preload_study_scripts.mjs";

export default defineConfig({
  site: "https://haoly.app",
  base: "/",
  trailingSlash: "always",
  integrations: [react(), studyScriptPreloads],
  vite: {
    build: {
      sourcemap: true,
      chunkSizeWarningLimit: 700,
    },
  },
});
