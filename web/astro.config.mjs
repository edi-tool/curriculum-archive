import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://edi-tool.github.io",
  base: "/curriculum-archive",
  trailingSlash: "always",
  build: { inlineStylesheets: "never" },
});
