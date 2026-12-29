// 1つの項目を、全面改訂の版を順にたどって並べる。対応は pipeline が作った「似ている文の候補」だけを使う。
import type { Edition, Pair, Section } from "./types.ts";
import { isPartial } from "./labels.ts";

export type MatchRow = [left: number | null, right: number | null, kind: "same" | "similar" | "added" | "removed", score: number];
export interface Step { edition: Edition; slug?: string; index?: number; section?: Section; score?: number; from?: Edition }
export interface Source {
  sections(edition: string, slug: string): Promise<Section[]>;
  rows(pair: string, slug: string): Promise<MatchRow[]>;
}

/** 比べる版の並び。全面改訂の版と、起点になる版（一部改正のこともある）。 */
export function chainEditions(editions: Edition[], start: Edition): Edition[] {
  return editions.filter((e) => e.has_text && e.school === start.school && (!isPartial(e) || e.id === start.id)).sort((a, b) => a.date.localeCompare(b.date));
}
async function follow(pairs: Pair[], src: Source, at: Step, to: Edition): Promise<Step | undefined> {
  const ahead = to.date > at.edition.date;
  const pair = pairs.find((p) => (ahead ? p.from === at.edition.id && p.to === to.id : p.from === to.id && p.to === at.edition.id));
  for (const s of pair?.subjects ?? []) {
    if ((ahead ? s.left : s.right) !== at.slug) continue;
    const slug = ahead ? s.right : s.left;
    if (!slug) continue;
    const row = (await src.rows(pair!.id, s.slug)).find((r) => (ahead ? r[0] : r[1]) === at.index && r[0] !== null && r[1] !== null);
    if (!row) continue;
    const index = (ahead ? row[1] : row[0])!;
    return { edition: to, slug, index, section: (await src.sections(to.id, slug))[index]!, score: row[3], from: at.edition };
  }
}
/** 起点から前後へ1版ずつたどる。となりの版で途切れたら、最後に見つかった版から次の版を直接探す。 */
export async function trace(editions: Edition[], pairs: Pair[], src: Source, start: Edition, slug: string, code: string): Promise<Step[]> {
  const index = (await src.sections(start.id, slug)).findIndex((s) => s.c === code);
  if (index < 0) return [];
  const line = chainEditions(editions, start), origin = line.indexOf(start);
  const first: Step = { edition: start, slug, index, section: (await src.sections(start.id, slug))[index]! };
  const walk = async (list: Edition[]) => {
    const out: Step[] = [];
    let last = first;
    for (const e of list) {
      const hit = await follow(pairs, src, last, e);
      out.push(hit ?? { edition: e });
      if (hit) last = hit;
    }
    return out;
  };
  const [older, newer] = await Promise.all([walk(line.slice(0, origin).reverse()), walk(line.slice(origin + 1))]);
  return [...older.reverse(), first, ...newer];
}
