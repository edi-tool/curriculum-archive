import { countWord, LONG_RUN, showRate, splitWords, topSubjects, YEARS, type EraCount } from "../lib/count.ts";
import { ERAS, NOW, schoolName, subjectLabel } from "../lib/labels.ts";
import type { Row } from "../lib/match.ts";
import type { Meta } from "../lib/types.ts";
import { idle, loadEra } from "./corpus.ts";
import { $, base, el, getJSON, saveCsv } from "./util.ts";

const input = $<HTMLInputElement>("#w"), charts = $("#charts"), status = $("#status"), opts = $("#opts");
const state = { w: "", school: "", by: "rate" };
/** 例の言葉は、ビルドのときに数えてある（小・中・高の合計だけ）。 */
const READY = JSON.parse($("#ready").textContent!) as Record<string, { counts: EraCount[]; top: ReturnType<typeof topSubjects> }>;
const first = $("#sets").dataset.first ?? "";
const known = (norm: string) => (!state.school && Object.hasOwn(READY, norm) ? READY[norm] : undefined);
const complete = (norm: string) => parts.size === YEARS.length || !!known(norm);
const parts = new Map<string, Row[]>();
let started = false;
const title = (era: string) => ERAS.find(([k]) => k === era)![1];
const fmt = (x: EraCount) => (state.by === "n" ? x.n.toLocaleString() : showRate(x.rate));

function readURL() {
  const p = new URLSearchParams(location.search);
  state.w = p.get("w")?.trim() || first; state.school = LONG_RUN.includes(p.get("school") ?? "") ? p.get("school")! : ""; state.by = p.get("by") === "n" ? "n" : "rate";
  input.value = p.get("w") ?? "";
  input.placeholder = `例：${first.replaceAll(" ", "　")}`;
}
function go() {
  const p = new URLSearchParams();
  if (state.w) p.set("w", state.w);
  input.value = state.w;
  if (state.school) p.set("school", state.school);
  if (state.by !== "rate") p.set("by", state.by);
  const to = p.size ? `?${p}` : location.pathname;
  if (to !== (location.search || location.pathname)) history.pushState(null, "", to);
  render();
}
async function load() {
  if (started) return;
  started = true;
  const meta = await getJSON<Meta>("meta.json");
  for (const y of [...YEARS].reverse()) { parts.set(y, await loadEra(meta, y, LONG_RUN)); render(); await idle(); }
}
function chart(word: string, norm: string, rows: Row[]) {
  const schools = state.school ? [state.school] : LONG_RUN, k = known(norm), counts = k?.counts ?? countWord(rows, norm, schools);
  const v = (x: EraCount) => (state.by === "n" ? x.n : x.rate), max = Math.max(...counts.map(v)), full = complete(norm);
  const since = counts.find((x) => x.n > 0), top = k?.top ?? topSubjects(rows, norm, NOW, schools);
  const search = (era: string) => `${base}/search/?${new URLSearchParams({ q: word, era, exact: "1", ...(state.school && { school: state.school }) })}`;
  return el("figure", { class: "wordchart" },
    el("figcaption", {}, el("h2", {}, word), el("p", { class: "muted" }, !full ? "数えています…" : !since ? "7つの版のどれにも出てきません。" : since.era === YEARS[0] ? "1958年の版から出てきます。" : `7つの版の中では、${title(since.era)}で初めて出てきます。`)),
    el("ol", { class: "bars" }, ...counts.map((x) => {
      const ready = !!k || parts.has(x.era), body = [el("span", { class: "n" }, ready ? fmt(x) : "…"), el("span", { class: "bar", style: `--h:${x.n && max ? Math.max(0.02, v(x) / max) : 0}` }), el("span", { class: "y" }, x.era === NOW ? "いま" : x.era)];
      const name = `${title(x.era)}：${x.n}回、1万字あたり${x.rate.toFixed(2)}回`;
      return el("li", {}, x.n ? el("a", { href: search(x.era), title: name, "aria-label": `${name}。使われている文を見る` }, ...body) : el("span", { class: "zero", title: ready ? name : "" }, ...body));
    })),
    top.length > 0 && el("p", { class: "muted" }, "いまの版で多い教科：", top.map((t) => `${state.school ? "" : `${schoolName(t.short)} `}${subjectLabel(t.name)}（${t.n}回）`).join("、")));
}
function render() {
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-school]")) b.setAttribute("aria-pressed", String(b.dataset.school === state.school));
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-by]")) b.setAttribute("aria-pressed", String(b.dataset.by === state.by));
  const ws = splitWords(state.w);
  opts.hidden = !ws.length;
  if (!ws.length) { charts.replaceChildren(); status.textContent = ""; return; }
  const all = ws.every((w) => complete(w.norm));
  if (!all) load().catch(() => { started = false; status.textContent = "本文を読み込めませんでした。通信状況を確認して、もう一度「数える」を押してください。"; });
  status.textContent = !all ? `本文を読み込んでいます…（${parts.size}／${YEARS.length}）` : "棒を押すと、その版で使われている文を見られます。棒の高さは言葉ごとの最大に合わせています。";
  $("#save").hidden = !all;
  const rows = [...parts.values()].flat();
  charts.classList.toggle("ready", all);
  charts.replaceChildren(...ws.map((w) => chart(w.word, w.norm, rows)));
}
$("#words-form").addEventListener("submit", (e) => { e.preventDefault(); state.w = input.value.trim() || first; go(); });
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-school]")) b.onclick = () => { state.school = b.dataset.school!; go(); };
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-by]")) b.onclick = () => { state.by = b.dataset.by!; go(); };
$("#save").onclick = () => {
  const rows = [...parts.values()].flat(), schools = state.school ? [state.school] : LONG_RUN;
  saveCsv(`言葉の移り変わり_${state.w}`, [["言葉", "学校", "版", "回数", "1万字あたり", "版の文字数"], ...splitWords(state.w).flatMap((w) => (known(w.norm)?.counts ?? countWord(rows, w.norm, schools)).map((x) => [w.word, schools.map(schoolName).join("・"), title(x.era), String(x.n), x.rate.toFixed(3), String(x.chars)]))]);
};
addEventListener("popstate", () => { readURL(); render(); });
readURL(); render();
