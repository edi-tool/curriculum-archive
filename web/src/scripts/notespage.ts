import { sourceOf } from "../lib/cite.ts";
import { readNotes, writeNotes } from "./notes.ts";
import { $, base, copy, el, saveCsv } from "./util.ts";

const list = $("#notes");
function draw(focus?: { id: string; act: string }) {
  const ns = readNotes();
  $("#bar").hidden = !ns.length;
  $("#empty").hidden = !!ns.length;
  list.replaceChildren(...ns.map((n, i) => {
    const memo = el("textarea", { rows: "2", placeholder: "メモ", "aria-label": `メモ（${n.head}）` }) as HTMLTextAreaElement;
    memo.value = n.memo;
    memo.oninput = () => writeNotes(readNotes().map((x) => (x.id === n.id ? { ...x, memo: memo.value } : x)));
    const act = (key: string, label: string, f: (b: HTMLElement) => void, off = false) => { const b = el("button", { type: "button", class: "act", "data-act": key }, label) as HTMLButtonElement; b.disabled = off; b.onclick = () => f(b); return b; };
    const move = (d: number, key: string) => () => { const xs = readNotes(), at = xs.findIndex((x) => x.id === n.id), [x] = xs.splice(at, 1); xs.splice(at + d, 0, x!); writeNotes(xs); draw({ id: n.id, act: key }); };
    return el("li", { "data-id": n.id }, el("p", { class: "hit-head" }, el("a", { href: base + n.path }, n.head)), n.where && el("p", { class: "crumbs" }, n.where), el("p", { class: "src-text" }, n.text), memo,
      el("div", { class: "acts" }, act("copy", "コピー", (b) => copy(plain(n.id), b)), act("up", "上へ", move(-1, "up"), i === 0), act("down", "下へ", move(1, "down"), i === ns.length - 1),
        act("del", "外す", () => { writeNotes(readNotes().filter((x) => x.id !== n.id)); draw(); })));
  }));
  if (focus) { const li = [...list.children].find((x) => (x as HTMLElement).dataset.id === focus.id); (li?.querySelector<HTMLButtonElement>(`[data-act="${focus.act}"]:not(:disabled)`) ?? li?.querySelector<HTMLElement>("[data-act]"))?.focus(); }
}
const plain = (id?: string) => readNotes().filter((n) => !id || n.id === id).map((n) => n.cite + (n.memo.trim() ? `\nメモ: ${n.memo.trim()}` : "")).join("\n\n");
$("#copy").onclick = (e) => copy(plain(), e.currentTarget as HTMLElement);
$("#print").onclick = () => print();
$("#clear").onclick = () => { if (confirm("控えをすべて消しますか。元に戻せません。")) { writeNotes([]); draw(); } };
$("#csv").onclick = () => saveCsv("学習指導要領_控え", [["資料", "場所", "本文", "メモ", "出典", "リンク"], ...readNotes().map((n) => [n.head, n.where, n.text, n.memo, sourceOf(n), location.origin + base + n.path])]);
$("#md").onclick = (e) => copy(readNotes().map((n) => `## [${n.head}](${location.origin}${base}${n.path})\n\n${n.where ? `${n.where}\n\n` : ""}${n.text.split("\n").map((l) => `> ${l}`).join("\n")}\n\n${sourceOf(n).replace(/\n/g, "  \n")}${n.memo.trim() ? `\n\n${n.memo.trim()}` : ""}`).join("\n\n"), e.currentTarget as HTMLElement);
draw();
