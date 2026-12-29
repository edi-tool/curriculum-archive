import { cite } from "../lib/cite.ts";
import { editionLabel, shortPath, subjectLabel } from "../lib/labels.ts";
import { expand } from "../lib/match.ts";
import { tableText } from "../lib/table.ts";
import type { Edition, Section } from "../lib/types.ts";
import { hasNote, paint, toggleNote } from "./notes.ts";
import { $, base, copy, el, getJSON, highlight, unhighlight } from "./util.ts";

const root = $("#reader");
const { edition, slug, subject } = root.dataset as Record<string, string>;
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
  $("#t-code").textContent = "coded" in root.dataset ? `学習指導要領コード ${code}` : "";
  $<HTMLAnchorElement>("#t-compare").href = `${base}/compare/?code=${code}&ed=${edition}`;
  $<HTMLAnchorElement>("#t-history").href = `${base}/history/?ed=${edition}&code=${code}`;
  paint($("#t-note"), hasNote(`d:${edition}:${code}`));
  // このサイトの解説の本文。照合できなかった項目だけ、LODが示すPDFのページへ案内する
  const kc = sec.dataset.kc?.replace("#", "/#");
  $("#t-commentary").replaceChildren(...(kc ? [el("a", { href: `${base}/commentary/${kc}`, class: "btn primary" }, "解説を読む")]
    : (sec.dataset.k?.split(" ") ?? []).map((u) => el("a", { href: u, rel: "noopener" }, `国の解説（PDF ${u.match(/page=(\d+)/)?.[1] ?? ""}ページあたり）↗`))));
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

const textOf = (sec: HTMLElement) => sec.querySelector(".body")?.textContent!.trim() ?? tableText([...sec.querySelector("table")!.rows].map((r) => [...r.cells].map((c) => ({ text: c.textContent!, r: c.rowSpan, c: c.colSpan }))));
const thisEdition = async () => (await getJSON<Edition[]>("editions.json")).find((e) => e.id === edition)!;
$("#t-cite").onclick = async (ev) => {
  const b = ev.currentTarget as HTMLElement, sec = current!, code = sec.id.slice(1);
  copy(cite(textOf(sec), await thisEdition(), subject!, code, permalink(code)), b);
};
$("#t-note").onclick = async (ev) => {
  const b = ev.currentTarget as HTMLElement, sec = current!, code = sec.id.slice(1), text = textOf(sec);
  const [e, d] = await Promise.all([thisEdition(), getJSON<{ sections: Section[] }>(`text/${edition}/${slug}.json`)]), s = d.sections.find((x) => x.c === code)!;
  toggleNote(() => ({ id: `d:${edition}:${code}`, path: `/document/${edition}/${slug}/#c${code}`, head: `${e.school}　${subjectLabel(subject!)}　${editionLabel(e)}`,
    where: [s.g && `${s.g}年`, shortPath(s.p ?? "")].filter(Boolean).join("　"), text, cite: cite(text, e, subject!, code, permalink(code)) }), b);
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

// この教科の中を探す。検索から来たときは、その言葉（言いかえを含む）が最初から入る
const find = $<HTMLFormElement>("#find"), box = find.querySelector("input")!, count = $("#find-n");
let spots: HTMLElement[] = [], spot = -1;
function search(q: string) {
  unhighlight(root);
  const ts = [...new Set(expand(q).flat())];
  if (ts.length) for (const b of root.querySelectorAll<HTMLElement>(".body, .table")) highlight(b, ts);
  refresh();
}
function refresh() {
  spots = [...root.querySelectorAll<HTMLElement>("mark")].filter((m) => !m.closest<HTMLElement>(".sec")!.hidden);
  spot = -1;
  count.textContent = box.value.trim() ? `${spots.length}か所` : "";
}
function step(d: number) {
  if (!spots.length) return;
  spots[spot]?.classList.remove("now");
  spot = (spot + d + spots.length + (spot < 0 && d < 0 ? 1 : 0)) % spots.length;
  spots[spot]!.classList.add("now");
  spots[spot]!.scrollIntoView({ block: "center" });
  count.textContent = `${spot + 1}／${spots.length}`;
}
let timer = 0;
box.addEventListener("input", (e) => { if ((e as InputEvent).isComposing) return; clearTimeout(timer); timer = window.setTimeout(() => search(box.value), 150); });
box.addEventListener("compositionend", () => search(box.value));
find.addEventListener("submit", (e) => { e.preventDefault(); step(1); });
$("#find-prev").onclick = () => step(-1);
find.hidden = false;
box.value = new URLSearchParams(location.search).get("q") ?? "";
if (box.value) search(box.value);
// 学年で絞る
const bar = document.querySelector<HTMLElement>("#grades");
function grade(g: string, save = true) {
  for (const b of bar!.querySelectorAll<HTMLButtonElement>("[data-grade]")) b.setAttribute("aria-pressed", String(b.dataset.grade === g));
  close();
  const off = (x: HTMLElement) => !!g && !!x.dataset.g && !x.dataset.g.split("・").includes(g);
  for (const s of root.querySelectorAll<HTMLElement>(".sec")) s.hidden = off(s);
  for (const a of document.querySelectorAll<HTMLElement>(".toc a[data-g]")) a.hidden = off(a);
  refresh();
  if (save) { const u = new URL(location.href); if (g) u.searchParams.set("g", g); else u.searchParams.delete("g"); history.replaceState(null, "", u); }
}
if (bar) {
  for (const b of bar.querySelectorAll<HTMLButtonElement>("[data-grade]")) b.onclick = () => {
    const g = b.dataset.grade!, top = root.getBoundingClientRect().top;
    grade(g);
    // 本文の途中で切り替えたときは、その学年の最初へ移る
    if (top < 0) (root.querySelector<HTMLElement>(g ? `.sec[data-g="${g}"]` : ".sec") ?? root).scrollIntoView({ block: "start" });
  };
  const g = new URLSearchParams(location.search).get("g") ?? "";
  if (bar.querySelector(`[data-grade="${CSS.escape(g)}"]`)) grade(g, false);
}
const jump = () => { const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && t.classList.contains("sec")) { if (t.hidden) grade(""); select(t, true); }; };
addEventListener("hashchange", jump);
jump();
// いま読んでいる場所を目次に示す。せまい画面では目次をたたんでおく
const toc = document.querySelector<HTMLDetailsElement>(".toc details[open]"), links = new Map([...document.querySelectorAll<HTMLAnchorElement>(".toc a[data-g], .toc a[href^='#']")].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
if (toc && matchMedia("(max-width: 900px)").matches) toc.open = false;
const heads = [...links.keys()].map((id) => document.getElementById(id)!).filter(Boolean);
let queued = false;
const spy = () => {
  queued = false;
  const now = heads.filter((h) => !h.hidden && h.getBoundingClientRect().top < 160).at(-1);
  for (const [id, a] of links) if (id === now?.id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
};
addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(spy); } }, { passive: true });
spy();
const strip = document.querySelector<HTMLElement>(".years ol"), chosen = strip?.querySelector<HTMLElement>("[aria-current]");
if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - strip.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
