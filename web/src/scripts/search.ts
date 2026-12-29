import { normalize, ranges } from "../lib/normalize.ts";
import { cite } from "../lib/cite.ts";
import { YEARS } from "../lib/count.ts";
import { bookTitle, ERAS, NOW, SCHOOLS, schoolName, shortPath, subjectLabel } from "../lib/labels.ts";
import { kwic, type Found, type Line } from "../lib/kwic.ts";
import { excluded, groups, isCode, matchParas, matchRows, toParas, type Para, type Row } from "../lib/match.ts";
import { officialWords } from "../lib/words.ts";
import type { Block, Commentary, Doc, Edition, Meta, Next } from "../lib/types.ts";
import { idle, loadEra } from "./corpus.ts";
import { noteButton } from "./notes.ts";
import { $, base, el, getJSON, marked as mark, saveCsv } from "./util.ts";

const PAGE = 40;
const input = $<HTMLInputElement>("#q"), list = $("#results"), status = $("#status"), more = $<HTMLButtonElement>("#more");
const state = { q: "", school: "", era: NOW as string, subject: "", kind: "text", exact: "", book: "", view: "" };
const KINDS = ["text", "kaisetsu", "docs"];
let books: Commentary[] = [], wanted = "", failed = "";
const paras = new Map<string, Para[]>();
/** 本文のある版が2つ以上ある学校。1つだけの学校には「移り変わり」を出さない。 */
const many = new Set<string>();
let topics: { norm: string; word: string; page: number }[] = [], report = "", rows: Row[] = [], docs: (Doc & { norm: string })[] = [], eds = new Map<string, Edition>(), shown = PAGE, drawn = "";
/** 読み終えた改訂の時期。いまの版を先に読み、結果を出してから残りを読む。 */
const loaded = new Set<string>();
const complete = () => YEARS.every((y) => loaded.has(y));

function readURL() {
  const p = new URLSearchParams(location.search);
  state.q = p.get("q") ?? ""; state.school = p.get("school") ?? ""; const era = p.get("era") ?? NOW; state.era = era === "all" || YEARS.includes(era) ? era : NOW; state.exact = p.get("exact") ?? "";
  state.subject = p.get("subject") ?? ""; state.kind = KINDS.includes(p.get("kind") ?? "") ? p.get("kind")! : "text"; state.book = p.get("book") ?? ""; state.view = p.get("view") === "kwic" ? "kwic" : "";
  input.value = state.q;
}
function writeURL(push: boolean) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) if (v && !(k === "kind" && v === "text") && !(k === "era" && v === NOW)) p.set(k, v);
  const to = p.size ? `?${p}` : location.pathname;
  if (push && to !== (location.search || location.pathname)) history.pushState(null, "", to); else history.replaceState(null, "", to);
}
const label = (e: Edition) => `${e.date.slice(0, 4)}年`;

async function load() {
  const [meta, editions] = await Promise.all([getJSON<Meta>("meta.json"), getJSON<Edition[]>("editions.json")]);
  eds = new Map(editions.map((e) => [e.id, e])); for (const e of editions) if (e.has_text && editions.some((x) => x !== e && x.has_text && x.school === e.school)) many.add(e.school);
  const parts = new Map<string, Row[]>();
  const add = async (era: string) => {
    parts.set(era, await loadEra(meta, era));
    loaded.add(era);
    rows = [...YEARS].reverse().flatMap((y) => parts.get(y) ?? []);   // 新しい改訂を先に
    render();
  };
  const first = YEARS.includes(state.era) ? state.era : NOW;
  await add(first);
  const [catalog, next] = await Promise.all([getJSON<Doc[]>("catalog.json"), getJSON<Next>("next.json")]);
  report = next.url;
  topics = [...next.themes.flatMap((t) => t.items), ...next.subjects].map((t) => ({ ...t, norm: normalize(t.word) }));
  docs = catalog.map((d) => ({ ...d, norm: normalize(`${d.title} ${d.year ?? ""} ${d.gazette ?? ""}`) }));
  for (const y of [...YEARS].reverse()) if (y !== first) { await idle(); await add(y); }
}

function chips(id: string, key: "school" | "subject", entries: [string, string, number][], all = "") {
  const box = $(id);
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.chip;
  box.replaceChildren(...[[all, "すべて", entries.reduce((n, e) => n + e[2], 0)] as [string, string, number], ...entries].map(([v, l, n]) => {
    const on = state[key] === v;
    const b = el("button", { type: "button", class: "chip", "aria-pressed": String(on), "data-chip": `${key}:${v}` }, l, v !== all && el("span", { class: "n" }, String(n)));
    b.onclick = () => { state[key] = on ? all : v; if (key !== "subject") state.subject = ""; shown = PAGE; render(true); };
    return b;
  }));
  box.parentElement!.hidden = entries.length === 0;
  if (focused) box.querySelector<HTMLElement>(`[data-chip="${CSS.escape(focused)}"]`)?.focus();
}
/** 時期の絞り込みを、古い順の棒で見せる。件数の増減がそのまま分かる。 */
function eraStrip(counts: Map<string, number> | null) {
  const box = $("#f-era"), focused = (document.activeElement as HTMLElement | null)?.dataset?.era;
  box.parentElement!.hidden = !counts;
  if (!counts) return;
  const max = Math.max(1, ...counts.values()), sum = [...counts.values()].reduce((a, b) => a + b, 0);
  const item = (v: string, year: string, title: string, n: number | null) => {
    const b = el("button", { type: "button", "data-era": v, "aria-pressed": String(state.era === v), "aria-label": `${title} ${n === null ? "読み込み中" : `${n}件`}` },
      el("span", { class: "n" }, n === null ? "…" : n.toLocaleString()),
      el("span", { class: "bar", style: `--h:${v === "all" || !n ? 0 : Math.max(0.05, n / max)}` }), el("span", { class: "y" }, year));
    b.onclick = () => { state.era = v; state.subject = ""; shown = PAGE; render(true); };
    return b;
  };
  box.replaceChildren(...YEARS.map((y) => item(y, y === NOW ? "いま" : y, ERAS.find(([k]) => k === y)![1], loaded.has(y) ? counts.get(y) ?? 0 : null)), item("all", "全部", "すべての版", sum));
  if (focused) box.querySelector<HTMLElement>(`[data-era="${focused}"]`)?.focus();
}
const tally = <T>(xs: T[], f: (x: T) => string[]) => { const m = new Map<string, number>(); for (const x of xs) for (const k of f(x)) m.set(k, (m.get(k) ?? 0) + 1); return m; };

function render(push = false) {
  writeURL(push);
  const ts = groups(state.q, true).flat();
  const has = ts.length > 0;
  $("#intro").hidden = has;
  $("#found").hidden = !has;
  $("#also").hidden = $("#next").hidden = true;
  if (!has) { status.textContent = ""; clear(); return; }
  if (!loaded.size) { status.textContent = "本文を読み込んでいます…"; return; }
  const exact = state.exact === "1", words = [...new Set(groups(state.q, exact).flat())];
  const textHits = matchRows(rows, state.q, exact);
  const extra = isCode(state.q) ? [] : ts.flatMap((t) => officialWords(t));
  if (extra.length) {
    const b = el("button", { type: "button", class: "link" }, exact ? "この言葉も探す" : "入力した言葉だけで探す");
    b.onclick = () => { state.exact = exact ? "" : "1"; render(true); };
    $("#also").replaceChildren(exact ? "学習指導要領では別の言葉で書かれていることがあります：" : "学習指導要領で使われる言葉も、いっしょに探しています：", ...extra.map((w) => el("strong", {}, `「${w}」`)), " ", b);
    $("#also").hidden = false;
  }
  const docHits = docs.filter((d) => groups(state.q, true).every((g) => g.some((t) => d.norm.includes(t))) && !excluded(state.q).some((t) => d.norm.includes(t)));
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
    eraStrip(null); chips("#f-subject", "subject", []);
    const hits = docHits.filter((d) => !state.school || d.schools.includes(state.school));
    done(hits.length, hits.slice(0, shown).map((d) => docCard(d, ts)));
    return;
  }
  // いまの版に無ければ、昔の版の結果をそのまま見せる
  const ec = tally(textHits, (r) => [r.era]);
  if (state.era !== "all" && !loaded.has(state.era)) { eraStrip(ec); clear(); status.textContent = "この時期の版を読み込んでいます…"; return; }
  if (state.era === NOW && !ec.has(NOW) && loaded.has(NOW)) {
    if (textHits.length) { state.era = "all"; fallback = state.q; }
    else if (!complete()) { eraStrip(ec); clear(); chips("#f-school", "school", []); chips("#f-subject", "subject", []); status.textContent = "いまの版には見つかりません。昔の版を読み込んでいます…"; return; }
  }
  if (fallback !== state.q || state.era !== "all") fallback = null;
  eraStrip(ec);
  const inEra = textHits.filter((r) => state.era === "all" || r.era === state.era);
  const sc = tally(inEra, (r) => [r.short]);
  chips("#f-school", "school", order.filter((s) => sc.has(s) || s === state.school).map((s) => [s, schoolName(s), sc.get(s) ?? 0]));
  let hits = inEra.filter((r) => !state.school || r.short === state.school);
  const nc = tally(hits, (r) => [r.subject[2]]);
  chips("#f-subject", "subject", nc.size > 1 || state.subject ? [...nc].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, subjectLabel(k), n]) : []);
  if (state.subject) hits = hits.filter((r) => r.subject[2] === state.subject);
  done(hits.length, hits.slice(0, shown).map((r) => card(r, words)), words, () => hits.map(rowFound));
  if (fallback !== null && hits.length) status.textContent += "　いまの版には見つからなかったため、昔の版から表示しています。";
}
let fallback: string | null = null;
let total = 0;
const clear = () => { drawn = ""; $("#listbar").hidden = true; list.replaceChildren(); more.hidden = true; };
const SHORT: Record<string, string> = { 幼稚園: "幼", 小学校: "小", 中学校: "中", 高等学校: "高" };
/** 解説は全部で数百万字あるので、学校か冊を選んだときに、その分だけ読み込む。 */
function renderCommentary(words: string[], exact: boolean) {
  eraStrip(null);
  if (!books.length) { status.textContent = "解説の一覧を読み込んでいます…"; clear(); getJSON<Commentary[]>("commentary/index.json").then((b) => { books = b; render(); }).catch(() => { status.textContent = "解説を読み込めませんでした。ページを再読み込みしてください。"; }); return; }
  const only = books.find((b) => b.id === state.book);
  if (only) state.school = SHORT[only.school]!;
  const pick = (v: string, l: string, n?: number) => { const b = el("button", { type: "button", class: "chip", "aria-pressed": String(state.school === v) }, l, n !== undefined && el("span", { class: "n" }, String(n))); b.onclick = () => { state.school = v; state.book = ""; shown = PAGE; render(true); }; return b; };
  $("#f-school").replaceChildren(...Object.values(SHORT).map((k) => pick(k, schoolName(k))));
  $("#f-school").parentElement!.hidden = false;
  const mine = books.filter((b) => SHORT[b.school] === state.school), need = only ? [only] : mine;
  if (!mine.length) { chips("#f-subject", "subject", []); status.textContent = "どの学校の解説を探しますか。上の「学校」から選んでください。"; clear(); return; }
  const missing = need.filter((b) => !paras.has(b.id)), key = need.map((b) => b.id).join();
  if (missing.length) {
    if (failed === key) { failed = ""; status.textContent = "解説を読み込めませんでした。通信状況を確認して、もう一度お試しください。"; return; }
    status.textContent = `${schoolName(state.school)}の解説を読み込んでいます…`; clear();
    if (wanted !== key) {
      wanted = key;
      Promise.all(missing.map((b) => getJSON<{ sections: { b: Block[] }[] }>(`commentary/${b.id}.json`).then((d) => { paras.set(b.id, toParas(b, d.sections)); })))
        .catch(() => { failed = key; }).finally(() => { if (wanted === key) wanted = ""; render(); });
    }
    return;
  }
  const hits = matchParas(need.flatMap((b) => paras.get(b.id)!), state.q, exact);
  const nb = tally(hits, (h) => [h.book]);
  const bookChip = (v: string, l: string, n?: number) => { const b = pick(state.school, l, n); b.setAttribute("aria-pressed", String(state.book === v)); b.onclick = () => { state.book = v; shown = PAGE; render(true); }; return b; };
  $("#f-subject").replaceChildren(bookChip("", "すべて"), ...mine.filter((b) => only ? true : nb.has(b.id)).map((b) => bookChip(b.id, b.name.replace(/編/g, ""), nb.get(b.id))));
  $("#f-subject").parentElement!.hidden = false;
  done(hits.length, hits.slice(0, shown).map((h) => paraCard(h, words)), words, () => hits.map((p) => ({ text: p.text, head: `${p.school} 解説 ${p.name}`, where: p.heads, path: `/commentary/${p.book}/${p.sec}/#b${p.at}` })));
}
/** 長い段落は、当たった言葉のまわりだけを見せる。 */
function excerpt(text: string, ts: string[]) {
  const at = ranges(text, ts)[0]?.[0] ?? 0, from = text.length > 170 ? Math.max(0, at - 50) : 0;
  return `${from ? "…" : ""}${text.slice(from, from + 170)}${from + 170 < text.length ? "…" : ""}`;
}
function paraCard(p: Para, ts: string[]) {
  const path = `/commentary/${p.book}/${p.sec}/`, b = books.find((x) => x.id === p.book)!, id = `k:${p.book}:${p.sec}:${p.at}`;
  return el("li", { class: "hit" }, el("a", { href: `${base}${path}?q=${encodeURIComponent(state.q)}#b${p.at}`, class: "hit-main" },
    el("span", { class: "hit-head" }, el("span", { class: "era" }, "解説"), `${p.school}　${p.name}`, p.kind === "q" && "　（指導要領の引用）"),
    el("span", { class: "crumbs" }, p.heads),
    el("span", { class: "hit-text" }, ...mark(excerpt(p.text, ts), ts))),
    el("div", { class: "acts" }, noteButton(id, () => ({ id, path: `${path}#b${p.at}`, head: `${p.school}　解説　${p.name}`, where: p.heads, text: p.text,
      cite: `「${p.text}」（${bookTitle(p)}、${p.heads}）\n出典: 文部科学省 ${b.url} を加工\n${location.origin}${base}${path}#b${p.at}` }))));
}
const rowFound = (r: Row): Found => { const e = eds.get(r.editions.at(-1)!)!; return { text: r.text.trim(), head: `${label(e)} ${e.school} ${subjectLabel(r.subject[2])}${r.grade && ` ${r.grade}年`}`, where: shortPath(r.path), path: `/document/${e.id}/${r.subject[0]}/#c${r.code}` }; };
/** 言葉を中央にそろえた用例。 */
const lineCard = (l: Line) => el("li", {}, el("a", { href: base + l.path, title: l.where },
  el("span", { class: "k-l" }, el("bdi", {}, l.left)), el("mark", {}, l.key), el("span", { class: "k-r" }, l.right), el("span", { class: "k-s" }, l.head)));
let all: (() => Found[]) | null = null;
function done(n: number, cards: HTMLElement[], words: string[] = [], found?: () => Found[]) {
  all = n && found ? found : null;
  $("#listbar").hidden = !all;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
  status.textContent = n ? `${n.toLocaleString()}件見つかりました` : "見つかりませんでした。言葉を短くするか、別の言い方を試してください。時期を「全部」にすると見つかることもあります。";
  if (!n && (state.school || state.subject || state.book)) {
    const b = el("button", { type: "button", class: "link" }, "学校・教科の絞り込みを外す");
    b.onclick = () => { state.school = state.subject = state.book = ""; render(true); };
    status.replaceChildren("この絞り込みでは見つかりませんでした。", b);
  }
  // 裏で昔の版を読み終えたときなど、中身が同じなら作り直さない（読んでいる位置と選択を保つ）
  const key = JSON.stringify([state, n, shown]);
  const inLines = state.view === "kwic" && !!all && !isCode(state.q);
  if (inLines) {
    if (key !== drawn) { const ls = kwic(all!(), words); total = ls.length; list.replaceChildren(...ls.slice(0, shown).map(lineCard)); drawn = key; }
    status.append(`　${total.toLocaleString()}か所を、うしろに続く言葉の順に並べています。`);
  } else if (key !== drawn) { drawn = key; list.replaceChildren(...cards); }
  list.className = inLines ? "kwic" : "hits";
  more.hidden = (inLines ? total : n) <= shown;
}
function card(r: Row, ts: string[]) {
  const e = eds.get(r.editions.at(-1)!)!;
  const to = `${base}/document/${e.id}/${r.subject[0]}/?q=${encodeURIComponent(state.q)}#c${r.code}`;
  const crumbs = shortPath(r.path), path = `/document/${e.id}/${r.subject[0]}/#c${r.code}`, id = `d:${e.id}:${r.code}`;
  return el("li", { class: "hit" },
    el("a", { href: to, class: "hit-main" },
      el("span", { class: "hit-head" }, el("span", { class: "era" }, label(e)), `${e.school}　${subjectLabel(r.subject[2])}`, r.grade && `　${r.grade}年`),
      crumbs && el("span", { class: "crumbs" }, crumbs),
      el("span", { class: "hit-text" }, ...mark(r.text.trim(), ts))),
    el("div", { class: "acts" }, many.has(e.school) && el("a", { href: `${base}/history/?ed=${e.id}&code=${r.code}`, class: "act" }, "移り変わり"),
      noteButton(id, () => ({ id, path, head: `${e.school}　${subjectLabel(r.subject[2])}　${label(e)}`, where: [r.grade && `${r.grade}年`, crumbs].filter(Boolean).join("　"), text: r.text.trim(), cite: cite(r.text, e, r.subject[2], r.code, `${location.origin}${base}${path}`) }))));
}
function docCard(d: Doc, ts: string[]) {
  return el("li", { class: "hit" }, el("a", { href: d.url, class: "hit-main", rel: "noopener" },
    el("span", { class: "hit-head" }, el("span", { class: "era" }, d.year ? `${d.year}年` : "年不明"), `${d.category}　${d.schools.length === 5 ? "全校種" : d.schools.join("・")}`),
    el("span", { class: "hit-text" }, ...mark(d.title, ts), " ↗")));
}

let timer = 0, composing = false;
const update = () => { if (fallback !== null) { state.era = NOW; fallback = null; } state.q = input.value; state.exact = ""; shown = PAGE; render(); };
input.addEventListener("compositionstart", () => { composing = true; });
input.addEventListener("compositionend", () => { composing = false; update(); });
input.addEventListener("input", () => { if (composing) return; clearTimeout(timer); timer = window.setTimeout(update, 120); });
$("#search-form").addEventListener("submit", (e) => { e.preventDefault(); update(); });
more.onclick = () => { shown += PAGE * 2; render(); };
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-kind]")) b.onclick = () => { state.kind = b.dataset.kind!; if (state.kind === "docs") state.school = ""; state.subject = state.book = ""; shown = PAGE; render(true); };
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-view]")) b.onclick = () => { state.view = b.dataset.view!; shown = PAGE; render(true); };
$("#save").onclick = () => { if (all) saveCsv(`検索結果_${state.q}`, [["資料", "場所", "本文", "リンク"], ...all().map((f) => [f.head, f.where, f.text, location.origin + base + f.path])]); };
addEventListener("popstate", () => { readURL(); shown = PAGE; render(); });
readURL(); render();
load().catch(() => { status.textContent = "本文を読み込めませんでした。通信状況を確認して、ページを再読み込みしてください。"; });
