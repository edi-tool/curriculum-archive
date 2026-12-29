// 本文の読み込み。全部で20MBを超えるので、改訂の時期ごとに分けて読む。
import { toRows, type CourseFile, type Row } from "../lib/match.ts";
import type { Meta } from "../lib/types.ts";
import { getJSON } from "./util.ts";

const done = new Map<string, Promise<Row[]>>();
export function loadEra(meta: Meta, era: string, schools?: string[]): Promise<Row[]> {
  const files = meta.search.filter((s) => s.group === era && (!schools || schools.includes(s.short)));
  const key = `${era}:${files.map((s) => s.short).join()}`;
  let p = done.get(key);
  if (!p) {
    p = Promise.all(files.map((s) => getJSON<CourseFile>(`search/${s.course}.json`).then((f) => toRows(f, s.short, s.group)))).then((r) => r.flat());
    p.catch(() => done.delete(key));
    done.set(key, p);
  }
  return p;
}
/** 画面の操作をさえぎらないよう、手が空くのを待つ。 */
export const idle = () => new Promise<void>((r) => ("requestIdleCallback" in window ? requestIdleCallback(() => r(), { timeout: 400 }) : setTimeout(r, 30)));
