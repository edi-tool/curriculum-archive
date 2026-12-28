import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://napple02.github.io",
  base: "/curriculum-archive",
  trailingSlash: "always",
  build: { inlineStylesheets: "never" },
});
