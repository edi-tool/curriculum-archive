// ビルド時だけ使う読み込み。権利ゲートを通った public/data 以外は参照しない。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Block, Commentary, CoverageCell, Doc, Edition, Meta, Pair, Section, Translation } from "./types.ts";

export const read = <T>(rel: string): T => JSON.parse(readFileSync(join(process.cwd(), "public/data", rel), "utf8")) as T;
export const meta = read<Meta>("meta.json");
export const docs = read<Doc[]>("catalog.json");
export const editions = read<Edition[]>("editions.json");
export const pairs = read<Pair[]>("compare/index.json");
export const coverage = read<CoverageCell[]>("coverage.json");
export const commentary = read<Commentary[]>("commentary/index.json");
export const translations = read<Translation[]>("translations.json");
export const commentaryText = (id: string) => read<{ sections: { b: Block[] }[] }>(`commentary/${id}.json`).sections;
export const sections = (edition: string, slug: string) => read<{ sections: Section[]; subject: string }>(`text/${edition}/${slug}.json`);

export const base = import.meta.env.BASE_URL.replace(/\/$/, "");
export const href = (p: string) => base + p;
export const jdate = (d: string | null) => (d ? `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8, 10)}日` : "未確認");
export { editionLabel } from "./labels.ts";
/** 学年の印がついた項目が4割以上ある教科だけ、学年を返す。少ない教科で絞ると、必要な項目まで隠れるため。 */
export const gradesOf = (e: Edition, slug: string): string[] => {
  const ss = sections(e.id, slug).sections, g = ss.filter((x) => x.g);
  return g.length < ss.length * 0.4 ? [] : [...new Set(g.flatMap((x) => x.g!.split("・")))].sort();
};
export const licenseName: Record<string, string> = { "CC-BY-4.0": "CC BY 4.0", "CC0-1.0": "CC0 1.0", "PDL-1.0": "公共データ利用規約 第1.0版（CC BY 4.0互換）" };
