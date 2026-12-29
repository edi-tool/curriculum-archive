import { ranges } from "./normalize.ts";
export interface Found { text: string; head: string; where: string; path: string }
export interface Line extends Found { left: string; key: string; right: string }
const ja = new Intl.Collator("ja");
/** 当たった言葉を中央にそろえた用例。続く言葉が同じものが集まるように、うしろの文字の順に並べる。 */
export function kwic(found: Found[], words: string[], width = 24): Line[] {
  return found.flatMap((f) => {
    const text = f.text.trim().replace(/\s+/g, " ");
    return ranges(text, words).map(([a, b]) => ({ ...f, left: text.slice(Math.max(0, a - width), a), key: text.slice(a, b), right: text.slice(b, b + width) }));
  }).sort((x, y) => ja.compare(x.key, y.key) || ja.compare(x.right, y.right));
}
