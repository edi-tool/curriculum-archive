// 控え。この端末のブラウザーの中だけに保存し、どこにも送らない。
import { el } from "./util.ts";
export interface Note { id: string; path: string; head: string; where: string; text: string; cite: string; memo: string; at: string }
const KEY = "curriculum-notes";
export function readNotes(): Note[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.filter((n) => typeof n?.id === "string" && typeof n.path === "string" && n.path.startsWith("/")) : []; } catch { return []; }
}
export function writeNotes(ns: Note[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(ns)); } catch { return false; }
  badge();
  return true;
}
export function badge() {
  const n = readNotes().length;
  for (const b of document.querySelectorAll<HTMLElement>("[data-notes]")) { b.textContent = n ? String(n) : ""; b.hidden = !n; }
}
export const hasNote = (id: string) => readNotes().some((n) => n.id === id);
/** 押すたびに入れる・外すを切り替えるボタンの見た目をそろえる。 */
export function paint(b: HTMLElement, on: boolean) { b.setAttribute("aria-pressed", String(on)); b.textContent = on ? "✓ 控えに入れた" : "控えに入れる"; }
export function toggleNote(make: () => Omit<Note, "memo" | "at">, b: HTMLElement) {
  const n = make(), ns = readNotes(), on = !ns.some((x) => x.id === n.id);
  const ok = writeNotes(on ? [...ns, { ...n, memo: "", at: new Date().toISOString() }] : ns.filter((x) => x.id !== n.id));
  if (ok) paint(b, on); else b.textContent = "保存できませんでした";
}
export function noteButton(id: string, make: () => Omit<Note, "memo" | "at">, cls = "act") {
  const b = el("button", { type: "button", class: cls });
  paint(b, hasNote(id));
  b.onclick = () => toggleNote(make, b);
  return b;
}
