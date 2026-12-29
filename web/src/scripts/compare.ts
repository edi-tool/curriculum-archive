import { sides } from "../lib/diff.ts";
import type { Edition, Pair, Section } from "../lib/types.ts";
import { shortPath, subjectLabel } from "../lib/labels.ts";
import { normalize, terms } from "../lib/normalize.ts";
import { $, base, el, getJSON } from "./util.ts";

type Kind = "same" | "similar" | "added" | "removed";
type RowT = [number | null, number | null, Kind, number];
const LABEL: Record<Kind, string> = { same: "同じ", similar: "変わった", added: "新しい版だけ", removed: "前の版だけ" };
const school = $<HTMLSelectElement>("#school"), pairSel = $<HTMLSelectElement>("#pair"), subject = $<HTMLSelectElement>("#subject"), out = $("#rows"), status = $("#status");
const only = $<HTMLInputElement>("#only");
const pairs = await getJSON<Pair[]>("compare/index.json");
const eds = new Map((await getJSON<Edition[]>("editions.json")).map((e) => [e.id, e]));
const params = new URLSearchParams(location.search);
let focusCode = params.get("code") ?? "", token = 0;
const KINDS: Kind[] = ["similar", "added", "removed", "same"], DEFAULT = "similar,added,removed";
const wanted = (params.get("show") ?? DEFAULT).split(",").filter((k): k is Kind => KINDS.includes(k as Kind));
const show = new Set<Kind>(wanted.length ? wanted : KINDS.slice(0, 3));
only.value = params.get("find") ?? "";

const option = (v: string, t: string) => el("option", { value: v }, t);
const y = (id: string) => { const m = id.match(/-(\d{4})-(.+)$/)!; return `${eds.get(id)!.date.slice(0, 4)}年${m[1] === m[2] ? "" : "一部改正"}`; };
const pair = () => pairs.find((p) => p.id === pairSel.value)!;
function fillPairs(want?: string) {
  const ps = pairs.filter((p) => p.school === school.value);
  // 全面改訂どうしの比較を先頭に置く
  const major = (p: Pair) => (y(p.from).includes("一部") || y(p.to).includes("一部") ? 1 : 0);
  const at = (id: string) => Date.parse(eds.get(id)!.date), gap = (p: Pair) => at(p.to) - at(p.from);
  // 続けて行われた改訂を新しい順に、その後に離れた改訂どうしを置く
  const near = (p: Pair) => (gap(p) > 13 * 365 * 864e5 ? 1 : 0);
  ps.sort((a, b) => major(a) - major(b) || near(a) - near(b) || at(b.to) - at(a.to) || gap(a) - gap(b));
  pairSel.replaceChildren(...ps.map((p) => option(p.id, `${y(p.from)} → ${y(p.to)}`)));
  if (want && ps.some((p) => p.id === want)) pairSel.value = want;
}
let subjects: Pair["subjects"] = [];
function fillSubjects(want?: string) {
  const ss = subjects = pair().subjects;
  subject.replaceChildren(...ss.map((s) => option(s.slug, subjectLabel(s.name) + (!s.left ? "（新しい版だけ）" : !s.right ? "（前の版だけ）" : ""))));
  const hit = want && ss.find((s) => s.name === want || s.old_name === want || s.slug === want || s.left === want || s.right === want);
  // 指定がなければ、文言の変更が最も多い教科を見せる
  const first = [...ss].sort((a, b) => b.n.similar - a.n.similar)[0];
  subject.value = (hit || first || ss[0]!).slug;
}
const slugOf = (code: string) => code.includes("-") ? code.slice(0, code.lastIndexOf("-")) : [...code.slice(0, 3)].map((c) => (/[a-z]/.test(c) ? "x" + c : c.toLowerCase())).join("");

const span = (p: Pair) => Date.parse(eds.get(p.to)!.date) - Date.parse(eds.get(p.from)!.date);
function start() {
  school.replaceChildren(...[...new Set(pairs.map((p) => p.school))].map((s) => option(s, s)));
  const code = focusCode, ed = params.get("ed");
  let p = pairs.find((x) => x.id === params.get("pair"));
  if (!p && code) {
    const slug = slugOf(code);
    const cands = pairs.filter((x) => x.subjects.some((s) => s.left === slug || s.right === slug) && (!ed || x.from === ed || x.to === ed))
      .sort((a, b) => span(a) - span(b));
    p = cands.find((x) => !y(x.from).includes("一部") && !y(x.to).includes("一部")) ?? cands[0];
  }
  school.value = (p ?? pairs.find((x) => x.school === "小学校")!).school;
  fillPairs(p?.id);
  fillSubjects(params.get("subject") ?? (code ? slugOf(code) : undefined));
  draw();
}

function cell(s: Section | undefined, ed: string, slug: string | null, side: "前" | "新", body: (Node | string)[]) {
  if (!s) return el("div", { class: "cell none" }, el("span", { class: "side" }, side), side === "前" ? "前の版には、似た文が見つかりません" : "新しい版には、似た文が見つかりません");
  const depthPath = shortPath(s.p ?? "");
  return el("div", { class: "cell" }, el("span", { class: "side" }, side),
    el("a", { class: "crumbs", href: `${base}/document/${ed}/${slug}/#c${s.c}`, title: "この版の本文で開く" }, [depthPath, s.g && `${s.g}年`].filter(Boolean).join("　") || "本文で開く"),
    el("p", {}, ...body));
}

async function draw() {
  const my = ++token, p = pair(), s = p.subjects.find((x) => x.slug === subject.value)!;
  status.textContent = "読み込んでいます…";
  const q = new URLSearchParams({ pair: p.id, subject: s.slug });
  if (focusCode) q.set("code", focusCode);
  const chosen = KINDS.filter((k) => show.has(k)).join(), words = terms(only.value);
  if (chosen !== DEFAULT) q.set("show", chosen);
  if (only.value.trim()) q.set("find", only.value.trim());
  history.replaceState(null, "", `?${q}`);
  const empty = { sections: [] as Section[] };
  const [L, R, C] = await Promise.all([
    s.left ? getJSON<typeof empty>(`text/${p.from}/${s.left}.json`) : empty,
    s.right ? getJSON<typeof empty>(`text/${p.to}/${s.right}.json`) : empty,
    getJSON<{ rows: RowT[] }>(`compare/${p.id}/${s.slug}.json`)]);
  if (my !== token) return;
  $("#h-old").textContent = `前の版　${eds.get(p.from)!.name}`;
  $("#h-new").textContent = `新しい版　${eds.get(p.to)!.name}`;
  $("#counts").replaceChildren(...KINDS.map((k) => {
    const b = el("button", { type: "button", class: `chip kind ${k}`, "aria-pressed": String(show.has(k)), "data-k": k }, LABEL[k], el("span", { class: "n" }, String(s.n[k])));
    b.onclick = () => { if (show.has(k)) { if (show.size === 1) return; show.delete(k); } else show.add(k); draw().then(() => $(`[data-k="${k}"]`).focus()); };
    return b;
  }));
  const frag = document.createDocumentFragment();
  let skipped = 0, shown = 0, target: HTMLElement | null = null;
  const flush = () => { if (skipped) frag.append(el("p", { class: "skip" }, `ここで ${skipped}件を省いています`)); skipped = 0; };
  for (const [i, j, kind, score] of C.rows) {
    const a = i === null ? undefined : L.sections[i], b = j === null ? undefined : R.sections[j];
    const focus = !!focusCode && (a?.c === focusCode || b?.c === focusCode);
    if (!focus && (!show.has(kind) || (words.length && !words.every((w) => normalize(`${a?.t ?? ""} ${b?.t ?? ""}`).includes(w))))) { skipped++; continue; }
    shown++;
    flush();
    let lt: (Node | string)[] = [a?.t.trim() ?? ""], rt: (Node | string)[] = [b?.t.trim() ?? ""];
    if (kind === "similar") {
      const [lo, ro] = sides(a!.t.trim(), b!.t.trim());
      lt = lo.map((o) => (o[0] === "-" ? el("del", {}, o[1]) : o[1]));
      rt = ro.map((o) => (o[0] === "+" ? el("ins", {}, o[1]) : o[1]));
    }
    const row = el("section", { class: `row ${kind}${focus ? " focus" : ""}` },
      el("div", { class: "row-kind" }, el("span", { class: `tag ${kind}` }, LABEL[kind]), kind === "similar" && el("span", { class: "score" }, `似ている度合い ${Math.round(score * 100)}%`)),
      cell(a, p.from, s.left, "前", lt), cell(b, p.to, s.right, "新", rt));
    if (focus) target = row;
    frag.append(row);
  }
  flush();
  out.replaceChildren(frag);
  status.textContent = focusCode && !target ? "選んだ項目は、この組み合わせにはありませんでした。" : !shown ? "当てはまる項目がありません。見せるものを増やすか、言葉を消してください。" : "";
  target?.scrollIntoView({ block: "center" });
}
const change = (f: () => void) => () => { const name = subjects.find((s) => s.slug === subject.value)?.name; focusCode = ""; f(); fillSubjects(name); draw(); };
school.onchange = change(() => fillPairs());
pairSel.onchange = change(() => {});
subject.onchange = () => { focusCode = ""; draw(); };
let timer = 0;
only.oninput = (e) => { if ((e as InputEvent).isComposing) return; clearTimeout(timer); timer = window.setTimeout(draw, 200); };
only.addEventListener("compositionend", () => draw());
start();
