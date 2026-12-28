import { normalize, ranges, terms } from "../lib/normalize.ts";
import { ERAS, NOW, SCHOOLS, schoolName, subjectLabel } from "../lib/labels.ts";
import { expand, isCode, matchParas, matchRows, toParas, toRows, type CourseFile, type Para, type Row } from "../lib/match.ts";
import { officialWords } from "../lib/words.ts";
import type { Block, Commentary, Doc, Edition, Meta, Next } from "../lib/types.ts";
import { $, base, el, getJSON } from "./util.ts";

const PAGE = 40;
const input = $<HTMLInputElement>("#q"), list = $("#results"), status = $("#status"), more = $<HTMLButtonElement>("#more");
const state = { q: "", school: "", era: NOW as string, subject: "", kind: "text", exact: "", book: "" };
const KINDS = ["text", "kaisetsu", "docs"];
let books: Commentary[] = [], wanted = "", failed = "";
const paras = new Map<string, Para[]>();
let topics: { norm: string; word: string; page: number }[] = [], report = "", rows: Row[] = [], docs: (Doc & { norm: string })[] = [], eds = new Map<string, Edition>(), shown = PAGE, ready = false;

function readURL() {
  const p = new URLSearchParams(location.search);
  state.q = p.get("q") ?? ""; state.school = p.get("school") ?? ""; state.era = p.get("era") ?? NOW; state.exact = p.get("exact") ?? "";
  state.subject = p.get("subject") ?? ""; state.kind = KINDS.includes(p.get("kind") ?? "") ? p.get("kind")! : "text"; state.book = p.get("book") ?? "";
  input.value = state.q;
}
function writeURL() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) if (v && !(k === "kind" && v === "text") && !(k === "era" && v === NOW)) p.set(k, v);
  history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
}
const label = (e: Edition) => `${e.date.slice(0, 4)}年`;

async function load() {
  const [meta, catalog, editions, next] = await Promise.all([getJSON<Meta>("meta.json"), getJSON<Doc[]>("catalog.json"), getJSON<Edition[]>("editions.json"), getJSON<Next>("next.json")]);
  report = next.url;
  topics = [...next.themes.flatMap((t) => t.items), ...next.subjects].map((t) => ({ ...t, norm: normalize(t.word) }));
  eds = new Map(editions.map((e) => [e.id, e]));
  docs = catalog.map((d) => ({ ...d, norm: normalize(`${d.title} ${d.year ?? ""} ${d.gazette ?? ""}`) }));
  const files = await Promise.all(meta.search.map((s) => getJSON<CourseFile>(`search/${s.course}.json`)));
  // 新しい改訂を先に
  rows = meta.search.map((s, i) => ({ s, f: files[i]! })).sort((a, b) => b.s.group.localeCompare(a.s.group)).flatMap(({ s, f }) => toRows(f, s.short, s.group));
  ready = true;
}

function mark(text: string, ts: string[]): (Node | string)[] {
  const out: (Node | string)[] = [];
  let at = 0;
  for (const [a, b] of ranges(text, ts)) { out.push(text.slice(at, a), el("mark", {}, text.slice(a, b))); at = b; }
  out.push(text.slice(at));
  return out;
}
function chips(id: string, key: "school" | "era" | "subject", entries: [string, string, number][], all = "") {
  const box = $(id);
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.chip;
  box.replaceChildren(...[[all, "すべて", entries.reduce((n, e) => n + e[2], 0)] as [string, string, number], ...entries].map(([v, l, n]) => {
    const on = state[key] === v;
    const b = el("button", { type: "button", class: "chip", "aria-pressed": String(on), "data-chip": `${key}:${v}` }, l, v !== all && el("span", { class: "n" }, String(n)));
    b.onclick = () => { state[key] = on ? all : v; if (key !== "subject") state.subject = ""; shown = PAGE; render(); };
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
  $("#also").hidden = $("#next").hidden = true;
  if (!has) { status.textContent = ""; list.replaceChildren(); more.hidden = true; return; }
  if (!ready) { status.textContent = "本文を読み込んでいます…"; return; }
  const exact = state.exact === "1", words = exact ? ts : [...new Set(expand(state.q).flat())];
  const textHits = matchRows(rows, state.q, exact);
  const extra = isCode(state.q) ? [] : ts.flatMap((t) => officialWords(t));
  if (extra.length) {
    const b = el("button", { type: "button", class: "link" }, exact ? "この言葉も探す" : "入力した言葉だけで探す");
    b.onclick = () => { state.exact = exact ? "" : "1"; render(); };
    $("#also").replaceChildren(exact ? "学習指導要領では別の言葉で書かれていることがあります：" : "学習指導要領で使われる言葉も、いっしょに探しています：", ...extra.map((w) => el("strong", {}, `「${w}」`)), " ", b);
    $("#also").hidden = false;
  }
  const docHits = docs.filter((d) => ts.every((t) => d.norm.includes(t)));
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-kind]")) {
    b.setAttribute("aria-pressed", String(b.dataset.kind === state.kind));
    const n = b.dataset.kind === "text" ? textHits.length : b.dataset.kind === "docs" ? docHits.length : null;
    b.querySelector(".n")!.textContent = n === null ? "" : String(n);
  }
  // 2文字以上の語が、答申の見出し語と重なるとき
  const seen = new Set<number>(), near = topics.filter((t) => ts.some((w) => w.length > 1 && (t.norm.includes(w) || w.includes(t.norm))) && !seen.has(t.page) && seen.add(t.page)).slice(0, 4);
  if (near.length) {
    $("#next").replaceChildren("次の改訂に向けた答申（2026年）のページ：", ...near.flatMap((t) => [el("a", { href: `${report}#page=${t.page}`, rel: "noopener" }, `${t.word} ↗`), "　"]));
    $("#next").hidden = false;
  }
  const order = SCHOOLS.map((s) => s[0] as string);
  if (state.kind === "kaisetsu") { renderCommentary(words, exact); return; }
  if (state.kind === "docs") {
    const sc = tally(docHits, (d) => d.schools);
    chips("#f-school", "school", order.filter((s) => sc.has(s)).map((s) => [s, schoolName(s), sc.get(s)!]));
    chips("#f-era", "era", []); chips("#f-subject", "subject", []);
    const hits = docHits.filter((d) => !state.school || d.schools.includes(state.school));
    done(hits.length, hits.slice(0, shown).map((d) => docCard(d, ts)));
    return;
  }
  // いまの版に無ければ、昔の版の結果をそのまま見せる
  const ec = tally(textHits, (r) => [r.era]);
  const fallback = state.era === NOW && !ec.has(NOW) && textHits.length > 0;
  if (fallback) state.era = "all";
  chips("#f-era", "era", ERAS.filter(([k]) => ec.has(k)).map(([k, l]) => [k, l, ec.get(k)!]), "all");
  const inEra = textHits.filter((r) => state.era === "all" || r.era === state.era);
  const sc = tally(inEra, (r) => [r.short]);
  chips("#f-school", "school", order.filter((s) => sc.has(s)).map((s) => [s, schoolName(s), sc.get(s)!]));
  let hits = inEra.filter((r) => !state.school || r.short === state.school);
  const nc = tally(hits, (r) => [r.subject[2]]);
  chips("#f-subject", "subject", nc.size > 1 || state.subject ? [...nc].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, subjectLabel(k), n]) : []);
  if (state.subject) hits = hits.filter((r) => r.subject[2] === state.subject);
  done(hits.length, hits.slice(0, shown).map((r) => card(r, words)));
  if (fallback) status.textContent += "　いまの版には見つからなかったため、昔の版から表示しています。";
}
const SHORT: Record<string, string> = { 小学校: "小", 中学校: "中", 高等学校: "高" };
/** 解説は全部で数百万字あるので、学校か冊を選んだときに、その分だけ読み込む。 */
function renderCommentary(words: string[], exact: boolean) {
  chips("#f-era", "era", []);
  if (!books.length) { status.textContent = "解説の一覧を読み込んでいます…"; list.replaceChildren(); more.hidden = true; getJSON<Commentary[]>("commentary/index.json").then((b) => { books = b; render(); }).catch(() => { status.textContent = "解説を読み込めませんでした。ページを再読み込みしてください。"; }); return; }
  const only = books.find((b) => b.id === state.book);
  if (only) state.school = SHORT[only.school]!;
  const pick = (v: string, l: string, n?: number) => { const b = el("button", { type: "button", class: "chip", "aria-pressed": String(state.school === v) }, l, n !== undefined && el("span", { class: "n" }, String(n))); b.onclick = () => { state.school = v; state.book = ""; shown = PAGE; render(); }; return b; };
  $("#f-school").replaceChildren(...Object.values(SHORT).map((k) => pick(k, schoolName(k))));
  $("#f-school").parentElement!.hidden = false;
  const mine = books.filter((b) => SHORT[b.school] === state.school), need = only ? [only] : mine;
  if (!mine.length) { chips("#f-subject", "subject", []); status.textContent = "どの学校の解説を探しますか。上の「学校」から選んでください。"; list.replaceChildren(); more.hidden = true; return; }
  const missing = need.filter((b) => !paras.has(b.id)), key = need.map((b) => b.id).join();
  if (missing.length) {
    if (failed === key) { failed = ""; status.textContent = "解説を読み込めませんでした。通信状況を確認して、もう一度お試しください。"; return; }
    status.textContent = `${schoolName(state.school)}の解説を読み込んでいます…`; list.replaceChildren(); more.hidden = true;
    if (wanted !== key) {
      wanted = key;
      Promise.all(missing.map((b) => getJSON<{ sections: { b: Block[] }[] }>(`commentary/${b.id}.json`).then((d) => { paras.set(b.id, toParas(b, d.sections)); })))
        .catch(() => { failed = key; }).finally(() => { if (wanted === key) wanted = ""; render(); });
    }
    return;
  }
  const hits = matchParas(need.flatMap((b) => paras.get(b.id)!), state.q, exact);
  const nb = tally(hits, (h) => [h.book]);
  const bookChip = (v: string, l: string, n?: number) => { const b = pick(state.school, l, n); b.setAttribute("aria-pressed", String(state.book === v)); b.onclick = () => { state.book = v; shown = PAGE; render(); }; return b; };
  $("#f-subject").replaceChildren(bookChip("", "すべて"), ...mine.filter((b) => only ? true : nb.has(b.id)).map((b) => bookChip(b.id, b.name.replace(/編/g, ""), nb.get(b.id))));
  $("#f-subject").parentElement!.hidden = false;
  done(hits.length, hits.slice(0, shown).map((h) => paraCard(h, words)));
}
/** 長い段落は、当たった言葉のまわりだけを見せる。 */
function excerpt(text: string, ts: string[]) {
  const at = ranges(text, ts)[0]?.[0] ?? 0, from = text.length > 170 ? Math.max(0, at - 50) : 0;
  return `${from ? "…" : ""}${text.slice(from, from + 170)}${from + 170 < text.length ? "…" : ""}`;
}
function paraCard(p: Para, ts: string[]) {
  return el("li", { class: "hit" }, el("a", { href: `${base}/commentary/${p.book}/${p.sec}/?q=${encodeURIComponent(state.q)}#b${p.at}`, class: "hit-main" },
    el("span", { class: "hit-head" }, el("span", { class: "era g2017" }, "解説"), `${p.school}　${p.name}`, p.kind === "q" && "　（指導要領の引用）"),
    el("span", { class: "crumbs" }, p.heads),
    el("span", { class: "hit-text" }, ...mark(excerpt(p.text, ts), ts))));
}
function done(n: number, cards: HTMLElement[]) {
  status.textContent = n ? `${n.toLocaleString()}件見つかりました` : "見つかりませんでした。言葉を短くするか、別の言い方を試してください。絞り込みをしているときは「すべて」に戻すと見つかることがあります。";
  list.replaceChildren(...cards);
  more.hidden = n <= shown;
}
function card(r: Row, ts: string[]) {
  const e = eds.get(r.editions.at(-1)!)!;
  const to = `${base}/document/${e.id}/${r.subject[0]}/?q=${encodeURIComponent(state.q)}#c${r.code}`;
  const crumbs = r.path.split(" / ").slice(0, -1).join(" › ");
  return el("li", { class: "hit" },
    el("a", { href: to, class: "hit-main" },
      el("span", { class: "hit-head" }, el("span", { class: `era g${e.group}` }, label(e)), `${e.school}　${subjectLabel(r.subject[2])}`, r.grade && `　${r.grade}年`),
      crumbs && el("span", { class: "crumbs" }, crumbs),
      el("span", { class: "hit-text" }, ...mark(r.text.trim(), ts))),
    el("a", { href: `${base}/compare/?code=${r.code}&ed=${e.id}`, class: "hit-side" }, "改訂でくらべる"));
}
function docCard(d: Doc, ts: string[]) {
  return el("li", { class: "hit" }, el("a", { href: d.url, class: "hit-main", rel: "noopener" },
    el("span", { class: "hit-head" }, el("span", { class: `era g${d.group ?? ""}` }, d.year ? `${d.year}年` : "年不明"), `${d.category}　${d.schools.length === 5 ? "全校種" : d.schools.join("・")}`),
    el("span", { class: "hit-text" }, ...mark(d.title, ts), " ↗")));
}

let timer = 0, composing = false;
const update = () => { state.q = input.value; state.exact = ""; shown = PAGE; render(); };
input.addEventListener("compositionstart", () => { composing = true; });
input.addEventListener("compositionend", () => { composing = false; update(); });
input.addEventListener("input", () => { if (composing) return; clearTimeout(timer); timer = window.setTimeout(update, 120); });
$("#search-form").addEventListener("submit", (e) => { e.preventDefault(); update(); });
more.onclick = () => { shown += PAGE * 2; render(); };
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-kind]")) b.onclick = () => { state.kind = b.dataset.kind!; if (state.kind === "docs") state.school = ""; state.subject = state.book = ""; shown = PAGE; render(); };
addEventListener("popstate", () => { readURL(); render(); });
readURL(); render();
load().then(render).catch(() => { status.textContent = "本文を読み込めませんでした。通信状況を確認して、ページを再読み込みしてください。"; });
