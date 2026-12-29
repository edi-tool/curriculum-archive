import { commentary, editions, href, meta } from "../lib/data.ts";
export const GET = ({ site }: { site: URL }) => {
  const paths = ["/", "/search/", "/compare/", "/words/", "/commentary/", ...commentary.flatMap((b) => [`/commentary/${b.id}/`, ...b.sections.map((s) => `/commentary/${b.id}/${s.n}/`)]), "/timeline/", "/next/", "/coverage/", "/sources/", "/about/rights/", "/data/", ...meta.groups.map((g) => `/archive/${g.id}/`),
    ...editions.filter((e) => e.has_text).flatMap((e) => [`/document/${e.id}/`, ...e.subjects.map((s) => `/document/${e.id}/${s.slug}/`)])];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${new URL(href(p), site).href}</loc></url>`).join("")}</urlset>`, { headers: { "Content-Type": "application/xml" } });
};
