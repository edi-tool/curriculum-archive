import { sides } from "../lib/diff.ts";
import type { Edition, Pair, Section } from "../lib/types.ts";
import { isPartial, NOW, shortPath, subjectLabel } from "../lib/labels.ts";
import { normalize, terms } from "../lib/normalize.ts";
import { $, base, el, getJSON } from "./util.ts";

type Kind = "same" | "similar" | "added" | "removed";
type RowT = [number | null, number | null, Kind, number];
const school = $<HTMLSelectElement>("#school"), oldSel = $<HTMLSelectElement>("#old"), newSel = $<HTMLSelectElement>("#new"), subject = $<HTMLSelectElement>("#subject"), out = $("#rows"), status = $("#status");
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
const at = (id: string) => eds.get(id)!.date;
/** 「2008年」。同じ年に一部改正が重なるときは月までつける。 */
const y = (id: string) => { const e = eds.get(id)!, year = e.date.slice(0, 4); return [...eds.values()].some((x) => x !== e && x.has_text && x.school === e.school && x.date.startsWith(year)) ? `${year}年${Number(e.date.slice(5, 7))}月` : `${year}年`; };
const LABEL = (k: Kind, p: Pair) => ({ same: "同じ", similar: "変わった", added: `${y(p.to)}だけ`, removed: `${y(p.from)}だけ` })[k];
const pair = () => pairs.find((p) => p.from === oldSel.value && p.to === newSel.value)!;
/** 学校の版を新しい順に並べる。学校を変えたときは、選んでいた年にいちばん近い版を引き継ぐ。 */
function fillYears(from?: string, to?: string) {
  const es = [...eds.values()].filter((e) => e.has_text && e.school === school.value).sort((a, b) => b.date.localeCompare(a.date));
  const near = (date: string, not?: string) => es.filter((e) => e.id !== not).sort((a, b) => Number(isPartial(a)) - Number(isPartial(b)) || Math.abs(Date.parse(a.date) - Date.parse(date)) - Math.abs(Date.parse(b.date) - Date.parse(date)))[0]!.id;
  const major = es.filter((e) => !isPartial(e)), dates = [from ? at(from) : major[1]!.date, to ? at(to) : major[0]!.date] as const;
  for (const s of [oldSel, newSel]) s.replaceChildren(...es.map((e) => option(e.id, y(e.id) + (isPartial(e) ? "（一部改正）" : e.group === NOW ? "（いま）" : ""))));
  const has = (id?: string) => es.some((e) => e.id === id);
  const n = has(to) ? to! : near(dates[1]), o = has(from) ? from! : near(dates[0], n);
  setYears(o, n);
}
/** 古い年が必ず左に来るようにする。 */
function setYears(a: string, b: string) { [oldSel.value, newSel.value] = at(a) <= at(b) ? [a, b] : [b, a]; [oldSel.dataset.was, newSel.dataset.was] = [oldSel.value, newSel.value]; }
/** 同じ年を選んだら、もう一方には、いままで選んでいた年を入れる。 */
const pickYear = (me: HTMLSelectElement, other: HTMLSelectElement) => setYears(me.value, me.value === other.value ? me.dataset.was! : other.value);
let subjects: Pair["subjects"] = [];
function fillSubjects(want?: string) {
  const ss = subjects = pair().subjects;
  subject.replaceChildren(...ss.map((s) => option(s.slug, subjectLabel(s.name) + (!s.left ? `（${y(pair().to)}だけ）` : !s.right ? `（${y(pair().from)}だけ）` : ""))));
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
    p = cands.find((x) => !isPartial(eds.get(x.from)!) && !isPartial(eds.get(x.to)!)) ?? cands[0];
  }
  school.value = (p ?? pairs.find((x) => x.school === "小学校")!).school;
  fillYears(p?.from, p?.to);
  fillSubjects(params.get("subject") ?? (code ? slugOf(code) : undefined));
  draw();
}

function cell(s: Section | undefined, ed: string, slug: string | null, side: string, body: (Node | string)[]) {
  if (!s) return el("div", { class: "cell none" }, el("span", { class: "side" }, side), `${side}の版には、似た文が見つかりません`);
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
  $("#h-old").textContent = `${y(p.from)}の版`;
  $("#h-new").textContent = `${y(p.to)}の版`;
  $("#counts").replaceChildren(...KINDS.map((k) => {
    const b = el("button", { type: "button", class: `chip kind ${k}`, "aria-pressed": String(show.has(k)), "data-k": k }, LABEL(k, p), el("span", { class: "n" }, String(s.n[k])));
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
      el("div", { class: "row-kind" }, el("span", { class: `tag ${kind}` }, LABEL(kind, p)), kind === "similar" && el("span", { class: "score" }, `似ている度合い ${Math.round(score * 100)}%`)),
      cell(a, p.from, s.left, y(p.from), lt), cell(b, p.to, s.right, y(p.to), rt));
    if (focus) target = row;
    frag.append(row);
  }
  flush();
  out.replaceChildren(frag);
  status.textContent = focusCode && !target ? "選んだ項目は、この組み合わせにはありませんでした。" : !shown ? "当てはまる項目がありません。見せるものを増やすか、言葉を消してください。" : "";
  target?.scrollIntoView({ block: "center" });
}
const change = (f: () => void) => () => { const name = subjects.find((s) => s.slug === subject.value)?.name; focusCode = ""; f(); fillSubjects(name); draw(); };
school.onchange = change(() => fillYears(oldSel.value, newSel.value));
oldSel.onchange = change(() => pickYear(oldSel, newSel));
newSel.onchange = change(() => pickYear(newSel, oldSel));
subject.onchange = () => { focusCode = ""; draw(); };
let timer = 0;
only.oninput = (e) => { if ((e as InputEvent).isComposing) return; clearTimeout(timer); timer = window.setTimeout(draw, 200); };
only.addEventListener("compositionend", () => draw());
start();
