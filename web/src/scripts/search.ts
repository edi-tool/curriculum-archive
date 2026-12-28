import { normalize, ranges, terms } from "../lib/normalize.ts";
import { matchRows, toRows, type CourseFile, type Row } from "../lib/match.ts";
import type { Doc, Edition, Meta } from "../lib/types.ts";
import { $, base, el, getJSON } from "./util.ts";

const PAGE = 40;
const input = $<HTMLInputElement>("#q"), list = $("#results"), status = $("#status"), more = $<HTMLButtonElement>("#more");
const state = { q: "", school: "", ed: "", subject: "", kind: "text" };
let rows: Row[] = [], docs: (Doc & { norm: string })[] = [], eds = new Map<string, Edition>(), shown = PAGE, ready = false;

function readURL() {
  const p = new URLSearchParams(location.search);
  state.q = p.get("q") ?? ""; state.school = p.get("school") ?? ""; state.ed = p.get("ed") ?? "";
  state.subject = p.get("subject") ?? ""; state.kind = p.get("kind") === "docs" ? "docs" : "text";
  input.value = state.q;
}
function writeURL() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) if (v && !(k === "kind" && v === "text")) p.set(k, v);
  history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
}
const label = (e: Edition) => `${e.date.slice(0, 4)}年`;

async function load() {
  const [meta, catalog, editions] = await Promise.all([getJSON<Meta>("meta.json"), getJSON<Doc[]>("catalog.json"), getJSON<Edition[]>("editions.json")]);
  eds = new Map(editions.map((e) => [e.id, e]));
  docs = catalog.map((d) => ({ ...d, norm: normalize(`${d.title} ${d.year ?? ""} ${d.gazette ?? ""}`) }));
  const files = await Promise.all(meta.search.map((s) => getJSON<CourseFile>(`search/${s.course}.json`)));
  // 新しい改訂を先に
  rows = meta.search.map((s, i) => ({ s, f: files[i]! })).sort((a, b) => b.s.group.localeCompare(a.s.group)).flatMap(({ s, f }) => toRows(f, s.short));
  ready = true;
}

function mark(text: string, ts: string[]): (Node | string)[] {
  const out: (Node | string)[] = [];
  let at = 0;
  for (const [a, b] of ranges(text, ts)) { out.push(text.slice(at, a), el("mark", {}, text.slice(a, b))); at = b; }
  out.push(text.slice(at));
  return out;
}
function chips(id: string, key: "school" | "ed" | "subject", entries: [string, string, number][]) {
  const box = $(id);
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.chip;
  box.replaceChildren(...[["", "すべて", entries.reduce((n, e) => n + e[2], 0)] as [string, string, number], ...entries].map(([v, l, n]) => {
    const on = state[key] === v;
    const b = el("button", { type: "button", class: "chip", "aria-pressed": String(on), "data-chip": `${key}:${v}` }, l, v && el("span", { class: "n" }, String(n)));
    b.onclick = () => { state[key] = on ? "" : v; if (key === "school") state.ed = state.subject = ""; if (key === "ed") state.subject = ""; shown = PAGE; render(); };
    return b;
  }));
  box.parentElement!.hidden = entries.length === 0;
  if (focused) box.querySelector<HTMLElement>(`[data-chip="${CSS.escape(focused)}"]`)?.focus();
}
const tally = <T>(xs: T[], f: (x: T) => string[]) => { const m = new Map<string, number>(); for (const x of xs) for (const k of f(x)) m.set(k, (m.get(k) ?? 0) + 1); return m; };

function render() {
  writeURL();
  const ts = terms(state.q);
  const has = ts.length > 0;
  $("#intro").hidden = has;
  $("#found").hidden = !has;
  if (!has) { status.textContent = ""; list.replaceChildren(); more.hidden = true; return; }
  if (!ready) { status.textContent = "本文を読み込んでいます…"; return; }
  const textHits = matchRows(rows, state.q);
  const docHits = docs.filter((d) => ts.every((t) => d.norm.includes(t)));
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-kind]")) {
    b.setAttribute("aria-pressed", String(b.dataset.kind === state.kind));
    b.querySelector(".n")!.textContent = String(b.dataset.kind === "text" ? textHits.length : docHits.length);
  }
  const order = ["幼", "小", "中", "高", "特支"];
  if (state.kind === "docs") {
    const sc = tally(docHits, (d) => d.schools);
    chips("#f-school", "school", order.filter((s) => sc.has(s)).map((s) => [s, s, sc.get(s)!]));
    chips("#f-ed", "ed", []); chips("#f-subject", "subject", []);
    const hits = docHits.filter((d) => !state.school || d.schools.includes(state.school));
    done(hits.length, hits.slice(0, shown).map((d) => docCard(d, ts)));
    return;
  }
  const sc = tally(textHits, (r) => [r.short]);
  chips("#f-school", "school", order.filter((s) => sc.has(s)).map((s) => [s, s, sc.get(s)!]));
  let hits = textHits.filter((r) => !state.school || r.short === state.school);
  const ec = tally(hits, (r) => r.editions);
  chips("#f-ed", "ed", state.school ? [...eds.values()].filter((e) => ec.has(e.id)).map((e) => [e.id, (state.school === "特支" ? e.school.replace("特別支援学校 ", "") + " " : "") + label(e), ec.get(e.id)!]) : []);
  if (state.ed) hits = hits.filter((r) => r.editions.includes(state.ed));
  const nc = tally(hits, (r) => [r.subject[2]]);
  chips("#f-subject", "subject", nc.size > 1 || state.subject ? [...nc].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, k, n]) : []);
  if (state.subject) hits = hits.filter((r) => r.subject[2] === state.subject);
  done(hits.length, hits.slice(0, shown).map((r) => card(r, ts)));
}
function done(n: number, cards: HTMLElement[]) {
  status.textContent = n ? `${n.toLocaleString()}件` : "見つかりませんでした。語を短くするか、絞り込みを外してください。";
  list.replaceChildren(...cards);
  more.hidden = n <= shown;
}
function card(r: Row, ts: string[]) {
  const e = eds.get(state.ed && r.editions.includes(state.ed) ? state.ed : r.editions.at(-1)!)!;
  const to = `${base}/document/${e.id}/${r.subject[0]}/?q=${encodeURIComponent(state.q)}#c${r.code}`;
  const crumbs = r.path.split(" / ").slice(0, -1).join(" › ");
  return el("li", { class: "hit" },
    el("a", { href: to, class: "hit-main" },
      el("span", { class: "hit-head" }, el("span", { class: `era g${e.group}` }, label(e)), `${e.school}　${r.subject[2]}`, r.grade && `　第${r.grade}学年`),
      crumbs && el("span", { class: "crumbs" }, crumbs),
      el("span", { class: "hit-text" }, ...mark(r.text.trim(), ts))),
    el("a", { href: `${base}/compare/?code=${r.code}&ed=${e.id}`, class: "hit-side" }, "新旧を比べる"));
}
function docCard(d: Doc, ts: string[]) {
  return el("li", { class: "hit" }, el("a", { href: d.url, class: "hit-main", rel: "noopener" },
    el("span", { class: "hit-head" }, el("span", { class: `era g${d.group ?? ""}` }, d.year ? `${d.year}年` : "年不明"), `${d.category}　${d.schools.length === 5 ? "全校種" : d.schools.join("・")}`),
    el("span", { class: "hit-text" }, ...mark(d.title, ts), " ↗")));
}

let timer = 0, composing = false;
const update = () => { state.q = input.value; shown = PAGE; render(); };
input.addEventListener("compositionstart", () => { composing = true; });
input.addEventListener("compositionend", () => { composing = false; update(); });
input.addEventListener("input", () => { if (composing) return; clearTimeout(timer); timer = window.setTimeout(update, 120); });
$("#search-form").addEventListener("submit", (e) => { e.preventDefault(); update(); });
more.onclick = () => { shown += PAGE * 2; render(); };
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-kind]")) b.onclick = () => { state.kind = b.dataset.kind!; state.school = state.ed = state.subject = ""; shown = PAGE; render(); };
addEventListener("popstate", () => { readURL(); render(); });
readURL(); render();
load().then(render).catch(() => { status.textContent = "本文を読み込めませんでした。通信状況を確認して、ページを再読み込みしてください。"; });
