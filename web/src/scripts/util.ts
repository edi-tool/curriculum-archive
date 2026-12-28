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
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
