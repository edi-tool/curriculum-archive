import { diff } from "../lib/diff.ts";
import type { Edition, Pair, Section } from "../lib/types.ts";
import { $, base, el, getJSON } from "./util.ts";

type Kind = "same" | "similar" | "added" | "removed";
type RowT = [number | null, number | null, Kind, number];
const LABEL: Record<Kind, string> = { same: "同文", similar: "変更", added: "新版のみ", removed: "旧版のみ" };
const school = $<HTMLSelectElement>("#school"), pairSel = $<HTMLSelectElement>("#pair"), subject = $<HTMLSelectElement>("#subject"), out = $("#rows"), status = $("#status");
const onlyChanged = $<HTMLInputElement>("#changed");
const pairs = await getJSON<Pair[]>("compare/index.json");
const eds = new Map((await getJSON<Edition[]>("editions.json")).map((e) => [e.id, e]));
const params = new URLSearchParams(location.search);
let focusCode = params.get("code") ?? "", token = 0;

const option = (v: string, t: string) => el("option", { value: v }, t);
const y = (id: string) => { const m = id.match(/-(\d{4})-(.+)$/)!; return `${eds.get(id)!.date.slice(0, 4)}年${m[1] === m[2] ? "" : "一部改正"}`; };
const pair = () => pairs.find((p) => p.id === pairSel.value)!;
function fillPairs(want?: string) {
  const ps = pairs.filter((p) => p.school === school.value);
  // 全面改訂どうしの比較を先頭に置く
  const major = (p: Pair) => (y(p.from).includes("一部") || y(p.to).includes("一部") ? 1 : 0);
  ps.sort((a, b) => major(a) - major(b));
  pairSel.replaceChildren(...ps.map((p) => option(p.id, `${y(p.from)} → ${y(p.to)}`)));
  if (want && ps.some((p) => p.id === want)) pairSel.value = want;
}
function fillSubjects(want?: string) {
  const ss = pair().subjects;
  subject.replaceChildren(...ss.map((s) => option(s.slug, s.name + (!s.left ? "（新設）" : !s.right ? "（旧版のみ）" : ""))));
  const hit = want && ss.find((s) => s.name === want || s.old_name === want || s.slug === want || s.left === want || s.right === want);
  // 指定がなければ、文言の変更が最も多い教科を見せる
  const first = [...ss].sort((a, b) => b.n.similar - a.n.similar)[0];
  subject.value = (hit || first || ss[0]!).slug;
}
const slugOf = (code: string) => [...code.slice(0, 3)].map((c) => (/[a-z]/.test(c) ? "x" + c : c.toLowerCase())).join("");

function start() {
  school.replaceChildren(...[...new Set(pairs.map((p) => p.school))].map((s) => option(s, s)));
  const code = focusCode, ed = params.get("ed");
  let p = pairs.find((x) => x.id === params.get("pair"));
  if (!p && code) {
    const slug = slugOf(code);
    const cands = pairs.filter((x) => x.subjects.some((s) => s.left === slug || s.right === slug) && (!ed || x.from === ed || x.to === ed));
    p = cands.find((x) => !y(x.from).includes("一部") && !y(x.to).includes("一部")) ?? cands[0];
  }
  school.value = (p ?? pairs.find((x) => x.school === "小学校")!).school;
  fillPairs(p?.id);
  fillSubjects(params.get("subject") ?? (code ? slugOf(code) : undefined));
  draw();
}

function cell(s: Section | undefined, ed: string, slug: string | null, side: "旧" | "新", body: (Node | string)[]) {
  if (!s) return el("div", { class: "cell none" }, el("span", { class: "side" }, side), side === "旧" ? "旧版に対応する記述なし" : "新版に対応する記述なし");
  const depthPath = (s.p ?? "").split(" / ").slice(0, -1).join(" › ");
  return el("div", { class: "cell" }, el("span", { class: "side" }, side),
    el("a", { class: "crumbs", href: `${base}/document/${ed}/${slug}/#c${s.c}`, title: "この版の本文で開く" }, [depthPath, s.g && `第${s.g}学年`].filter(Boolean).join("　") || "本文で開く"),
    el("p", {}, ...body));
}

async function draw() {
  const my = ++token, p = pair(), s = p.subjects.find((x) => x.slug === subject.value)!;
  status.textContent = "読み込んでいます…";
  const q = new URLSearchParams({ pair: p.id, subject: s.slug });
  if (focusCode) q.set("code", focusCode);
  history.replaceState(null, "", `?${q}`);
  const empty = { sections: [] as Section[] };
  const [L, R, C] = await Promise.all([
    s.left ? getJSON<typeof empty>(`text/${p.from}/${s.left}.json`) : empty,
    s.right ? getJSON<typeof empty>(`text/${p.to}/${s.right}.json`) : empty,
    getJSON<{ rows: RowT[] }>(`compare/${p.id}/${s.slug}.json`)]);
  if (my !== token) return;
  $("#h-old").textContent = `旧　${eds.get(p.from)!.name}`;
  $("#h-new").textContent = `新　${eds.get(p.to)!.name}`;
  $("#counts").replaceChildren(...(Object.keys(LABEL) as Kind[]).map((k) => el("span", { class: `tag ${k}` }, `${LABEL[k]} ${s.n[k]}`)));
  const frag = document.createDocumentFragment();
  let skipped = 0, target: HTMLElement | null = null;
  const flush = () => { if (skipped) frag.append(el("p", { class: "skip" }, `同文 ${skipped}件を省略`)); skipped = 0; };
  for (const [i, j, kind, score] of C.rows) {
    const a = i === null ? undefined : L.sections[i], b = j === null ? undefined : R.sections[j];
    const focus = !!focusCode && (a?.c === focusCode || b?.c === focusCode);
    if (kind === "same" && onlyChanged.checked && !focus) { skipped++; continue; }
    flush();
    let lt: (Node | string)[] = [a?.t.trim() ?? ""], rt: (Node | string)[] = [b?.t.trim() ?? ""];
    if (kind === "similar") {
      const ops = diff(a!.t.trim(), b!.t.trim());
      lt = ops.filter((o) => o[0] !== "+").map((o) => (o[0] === "-" ? el("del", {}, o[1]) : o[1]));
      rt = ops.filter((o) => o[0] !== "-").map((o) => (o[0] === "+" ? el("ins", {}, o[1]) : o[1]));
    }
    const row = el("section", { class: `row ${kind}${focus ? " focus" : ""}` },
      el("div", { class: "row-kind" }, el("span", { class: `tag ${kind}` }, LABEL[kind]), kind === "similar" && el("span", { class: "score" }, `類似度 ${Math.round(score * 100)}%`)),
      cell(a, p.from, s.left, "旧", lt), cell(b, p.to, s.right, "新", rt));
    if (focus) target = row;
    frag.append(row);
  }
  flush();
  out.replaceChildren(frag);
  status.textContent = focusCode && !target ? "指定の項目はこの組み合わせに見つかりませんでした。" : "";
  target?.scrollIntoView({ block: "center" });
}
const change = (f: () => void) => () => { const name = subject.selectedOptions[0]?.textContent?.replace(/（(新設|旧版のみ)）$/, ""); focusCode = ""; f(); fillSubjects(name); draw(); };
school.onchange = change(() => fillPairs());
pairSel.onchange = change(() => {});
subject.onchange = () => { focusCode = ""; draw(); };
onlyChanged.onchange = () => draw();
start();
