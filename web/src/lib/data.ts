// ビルド時だけ使う読み込み。権利ゲートを通った public/data 以外は参照しない。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CoverageCell, Doc, Edition, Meta, Pair, Section } from "./types.ts";

export const read = <T>(rel: string): T => JSON.parse(readFileSync(join(process.cwd(), "public/data", rel), "utf8")) as T;
export const meta = read<Meta>("meta.json");
export const docs = read<Doc[]>("catalog.json");
export const editions = read<Edition[]>("editions.json");
export const pairs = read<Pair[]>("compare/index.json");
export const coverage = read<CoverageCell[]>("coverage.json");
export const sections = (edition: string, slug: string) => read<{ sections: Section[]; subject: string }>(`text/${edition}/${slug}.json`);

export const base = import.meta.env.BASE_URL.replace(/\/$/, "");
export const href = (p: string) => base + p;
export const jdate = (d: string | null) => (d ? `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8, 10)}日` : "未確認");
/** 「小学校 2017年告示」「小学校 2015年一部改正」 */
export const editionLabel = (e: Edition) => {
  const [, base, rev] = e.id.match(/-(\d{4})-(.+)$/)!;
  return `${e.date.slice(0, 4)}年${base === rev ? "告示" : "一部改正"}`;
};
export const licenseName: Record<string, string> = { "CC-BY-4.0": "CC BY 4.0", "CC0-1.0": "CC0 1.0" };
