import { csv } from "../lib/csv.ts";
import { ranges } from "../lib/normalize.ts";

export const base = document.documentElement.dataset.base ?? "";
const cache = new Map<string, Promise<unknown>>();
export function getJSON<T>(rel: string): Promise<T> {
  let p = cache.get(rel);
  if (!p) {
    p = fetch(`${base}/data/${rel}`).then((r) => { if (!r.ok) throw new Error(`${rel}: ${r.status}`); return r.json(); });
    p.catch(() => cache.delete(rel));
    cache.set(rel, p);
  }
  return p as Promise<T>;
}
/** 表（CSV）としてファイルに保存する。 */
export function saveCsv(name: string, rows: string[][]) {
  const url = URL.createObjectURL(new Blob([csv(rows)], { type: "text/csv" }));
  el("a", { href: url, download: `${name.replace(/[\\/:*?"<>|]/g, "_")}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type Child = Node | string | null | undefined | false;
/** 要素を作る。文字列は必ずテキストとして入れるので、原文や検索語がHTMLとして解釈されない。 */
export function el(tag: string, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of children) if (c) e.append(c);
  return e;
}
export async function copy(text: string, btn: HTMLElement) {
  const before = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = "コピーしました"; }
  catch { prompt("コピーしてください", text); }
  setTimeout(() => { btn.textContent = before; }, 1600);
}
/** 要素の中の文字のうち、検索語に当たる部分に色をつける。中のリンクや見出しは残す。 */
export function highlight(box: HTMLElement, ts: string[]) {
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes: Text[] = [];
  while (walk.nextNode()) if (!(walk.currentNode.parentElement!.closest("a, mark"))) nodes.push(walk.currentNode as Text);
  for (const node of nodes) {
    const text = node.data, rs = ranges(text, ts), parts: (Node | string)[] = [];
    if (!rs.length) continue;
    let at = 0;
    for (const [x, y] of rs) { parts.push(text.slice(at, x), el("mark", {}, text.slice(x, y))); at = y; }
    node.replaceWith(...parts, text.slice(at));
  }
}
export function unhighlight(root: HTMLElement) {
  for (const m of root.querySelectorAll("mark")) { const p = m.parentNode!; m.replaceWith(m.textContent!); p.normalize(); }
}
/** 検索語に当たる部分をmarkにした、文字とノードの並び。 */
export function marked(text: string, ts: string[]): (Node | string)[] {
  const out: (Node | string)[] = [];
  let at = 0;
  for (const [a, b] of ranges(text, ts)) { out.push(text.slice(at, a), el("mark", {}, text.slice(a, b))); at = b; }
  out.push(text.slice(at));
  return out;
}
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
