import { ranges, terms } from "../lib/normalize.ts";
import { tableText } from "../lib/table.ts";
import { $, copy, el, getJSON } from "./util.ts";

const root = $("#reader");
const { edition, slug, name, date, source } = root.dataset as Record<string, string>;
const permalink = (code: string) => `${location.origin}${location.pathname}#c${code}`;

// 選んだ項目にだけ操作を出す。全項目に並べると本文が読みにくくなるため
const panel = $("#tools");
let current: HTMLElement | null = null;
function select(sec: HTMLElement, scroll = false) {
  current?.classList.remove("on");
  current?.querySelector(".pick")?.setAttribute("aria-expanded", "false");
  current = sec;
  sec.classList.add("on");
  sec.querySelector(".pick")?.setAttribute("aria-expanded", "true");
  const code = sec.id.slice(1);
  panel.querySelector(".units")?.remove();
  $("#t-code").textContent = source ? "" : `学習指導要領コード ${code}`;
  $<HTMLAnchorElement>("#t-compare").href = `${root.dataset.compare}?code=${code}&ed=${edition}`;
  $("#t-commentary").replaceChildren(...(sec.dataset.k?.split(" ") ?? []).map((u) => el("a", { href: u, rel: "noopener" }, `国の解説（PDF ${u.match(/page=(\d+)/)?.[1] ?? ""}ページ）↗`)));
  const n = Number(sec.dataset.u ?? 0), b = $<HTMLButtonElement>("#t-units");
  b.hidden = !n;
  b.textContent = `教科書でのあつかい ${n}件`;
  panel.hidden = false;
  sec.after(panel);
  if (scroll) sec.scrollIntoView({ block: "center" });
}
function close() { current?.classList.remove("on"); current?.querySelector(".pick")?.setAttribute("aria-expanded", "false"); current = null; panel.hidden = true; }
root.addEventListener("click", (e) => {
  const pick = (e.target as HTMLElement).closest(".pick");
  if (!pick) return;
  const sec = pick.closest<HTMLElement>(".sec")!;
  if (sec === current) { close(); return; }
  select(sec);
  history.replaceState(null, "", `${location.pathname}${location.search}#${sec.id}`);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && current) { const b = current.querySelector<HTMLElement>(".pick"); close(); b?.focus(); } });

$("#t-cite").onclick = (e) => {
  const table = current!.querySelector("table"), code = current!.id.slice(1);
  const text = current!.querySelector(".body")?.textContent!.trim() ?? tableText([...table!.rows].map((r) => [...r.cells].map((c) => ({ text: c.textContent!, r: c.rowSpan, c: c.colSpan }))));
  copy(`「${text}」（${name}、${date}${source ? "" : `、学習指導要領コード ${code}`}）\n出典: ${source ? `文部科学省「旧学習指導要領」 ${source} を加工` : "文部科学省「学習指導要領コードのコード表（全体版）」を基にした学習指導要領LOD（CC BY 4.0）"}\n${permalink(code)}`, e.currentTarget as HTMLElement);
};
$("#t-link").onclick = (e) => copy(permalink(current!.id.slice(1)), e.currentTarget as HTMLElement);
$("#t-units").onclick = async () => {
  if (panel.querySelector(".units")) { panel.querySelector(".units")!.remove(); return; }
  const code = current!.id.slice(1);
  const d = await getJSON<{ books: [string, string, string, string][]; units: [string, string, [number, string][]][]; codes: Record<string, number[]> }>(`textbooks/${slug}.json`);
  if (current?.id !== `c${code}`) return;
  const ids = d.codes[code] ?? [], LIMIT = 60;
  panel.append(el("div", { class: "units" },
    el("p", { class: "muted" }, "教科書会社が出した説明資料（編修趣意書）をもとにした対応です。教科書の本文は含みません。"),
    el("ul", {}, ...ids.slice(0, LIMIT).map((n) => { const [title, id, where] = d.units[n]!; const [b, pg] = where[0] ?? [];
      const book = b === undefined ? undefined : d.books[b];
      return el("li", {}, el("a", { href: `https://w3id.org/jp-textbook/${id}`, rel: "noopener" }, title), book ? el("span", { class: "muted" }, `　${book[0]}${pg ? ` p.${pg}` : ""}（${book[1]}、${book[2]}年検定）`) : null); })),
    ids.length > LIMIT && el("p", { class: "muted" }, `ほか ${ids.length - LIMIT}件`)));
};

// 検索から来たときの強調
const ts = terms(new URLSearchParams(location.search).get("q") ?? "");
if (ts.length) for (const b of root.querySelectorAll<HTMLElement>(".body")) {
  const text = b.textContent!, rs = ranges(text, ts);
  if (!rs.length) continue;
  const parts: (Node | string)[] = [];
  let at = 0;
  for (const [x, y] of rs) { parts.push(text.slice(at, x), el("mark", {}, text.slice(x, y))); at = y; }
  b.replaceChildren(...parts, text.slice(at));
}
// 学年で絞る
const bar = document.querySelector<HTMLElement>("#grades");
function grade(g: string, save = true) {
  for (const b of bar!.querySelectorAll<HTMLButtonElement>("[data-grade]")) b.setAttribute("aria-pressed", String(b.dataset.grade === g));
  close();
  const off = (x: HTMLElement) => !!g && !!x.dataset.g && !x.dataset.g.split("・").includes(g);
  for (const s of root.querySelectorAll<HTMLElement>(".sec")) s.hidden = off(s);
  for (const a of document.querySelectorAll<HTMLElement>(".toc a[data-g]")) a.hidden = off(a);
  if (save) { const u = new URL(location.href); if (g) u.searchParams.set("g", g); else u.searchParams.delete("g"); history.replaceState(null, "", u); }
}
if (bar) {
  for (const b of bar.querySelectorAll<HTMLButtonElement>("[data-grade]")) b.onclick = () => grade(b.dataset.grade!);
  const g = new URLSearchParams(location.search).get("g") ?? "";
  if (bar.querySelector(`[data-grade="${CSS.escape(g)}"]`)) grade(g, false);
}
const jump = () => { const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && t.classList.contains("sec")) { if (t.hidden) grade(""); select(t, true); }; };
addEventListener("hashchange", jump);
jump();
