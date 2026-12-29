import { cite } from "../lib/cite.ts";
import { sides, type Op } from "../lib/diff.ts";
import { trace, type MatchRow, type Step } from "../lib/history.ts";
import { editionLabel, shortPath, subjectLabel } from "../lib/labels.ts";
import type { Edition, Pair, Section } from "../lib/types.ts";
import { noteButton } from "./notes.ts";
import { $, base, copy, el, getJSON } from "./util.ts";

const params = new URLSearchParams(location.search), code = params.get("code") ?? "", ed = params.get("ed") ?? "";
const status = $("#status"), list = $("#steps");
const src = {
  sections: (e: string, s: string) => getJSON<{ sections: Section[] }>(`text/${e}/${s}.json`).then((d) => d.sections),
  rows: (p: string, s: string) => getJSON<{ rows: MatchRow[] }>(`compare/${p}/${s}.json`).then((d) => d.rows),
};
const slugOf = (c: string) => c.includes("-") ? c.slice(0, c.lastIndexOf("-")) : [...c.slice(0, 3)].map((x) => (/[a-z]/.test(x) ? "x" + x : x.toLowerCase())).join("");

/** 文字ごとに「前の版になかった」「次の版で消える」の印をつけ、同じ印の続きを1つの要素にまとめる。 */
function paint(text: string, fromPrev: Op[] | null, toNext: Op[] | null): (Node | string)[] {
  const flags = (ops: Op[] | null, kind: Op[0]) => ops ? ops.flatMap(([k, t]) => [...t].map(() => k === kind)) : [];
  const ins = flags(fromPrev, "+"), del = flags(toNext, "-"), out: (Node | string)[] = [];
  let run = "", key = "";
  const flush = () => { if (run) out.push(key === "i" ? el("ins", {}, run) : key === "d" ? el("del", {}, run) : key === "b" ? el("ins", { class: "gone" }, run) : run); run = ""; };
  [...text].forEach((c, i) => { const k = ins[i] ? (del[i] ? "b" : "i") : del[i] ? "d" : ""; if (k !== key) { flush(); key = k; } run += c; });
  flush();
  return out;
}
const name = (s: Step) => s.edition.subjects.find((x) => x.slug === s.slug)!.name;
const link = (s: Step) => `/document/${s.edition.id}/${s.slug}/#c${s.section!.c}`;

async function start() {
  const [editions, pairs] = await Promise.all([getJSON<Edition[]>("editions.json"), getJSON<Pair[]>("compare/index.json")]);
  const slug = code && slugOf(code), e = editions.find((x) => x.id === ed && x.has_text && x.subjects.some((s) => s.slug === slug));
  const steps = e ? await trace(editions, pairs, src, e, slug, code) : [];
  if (!e || !steps.length) { status.textContent = "項目が見つかりませんでした。本文か検索結果の「移り変わり」から開いてください。"; return; }
  const found = steps.filter((s) => s.section), subject = e.subjects.find((s) => s.slug === slug)!.name;
  $("#path").replaceChildren(el("a", { href: `${base}/document/${e.id}/` }, `${e.school} ${editionLabel(e)}`), " › ", el("a", { href: `${base}/document/${e.id}/${slug}/#c${code}` }, subjectLabel(subject)));
  document.title = `${e.school} ${subjectLabel(subject)}：${document.title}`;
  status.textContent = found.length > 1 ? `${steps.length}つの版のうち、${found.length}つで似た文が見つかりました。` : "ほかの版には、似た文が見つかりませんでした。";
  list.replaceChildren(...steps.map((s) => {
    const year = el("div", { class: "when" }, el("strong", {}, s.edition.date.slice(0, 4)), s.edition === e && el("span", { class: "tag" }, "選んだ項目"));
    if (!s.section) return el("li", { class: "step none" }, year, el("p", { class: "muted" }, "似た文が見つかりません"));
    const i = found.indexOf(s), prev = found[i - 1], next = found[i + 1], text = s.section.t.trim();
    const a = prev && sides(prev.section!.t.trim(), text)[1], b = next && sides(text, next.section!.t.trim())[0];
    const same = !!a && a.every((o) => o[0] === "=") && sides(prev.section!.t.trim(), text)[0].every((o) => o[0] === "=");
    const pair = prev && pairs.find((p) => p.from === prev.edition.id && p.to === s.edition.id);
    const where = [s.section.g && `${s.section.g}年`, shortPath(s.section.p ?? "")].filter(Boolean).join("　"), id = `d:${s.edition.id}:${s.section.c}`;
    return el("li", { class: s.edition === e ? "step origin" : "step" }, year, el("div", { class: "what" },
      el("p", { class: "crumbs" }, [name(s) !== subject && subjectLabel(name(s)), where].filter(Boolean).join("　"), same && el("span", { class: "tag" }, "前の版と同じ文")),
      el("p", { class: "src-text" }, ...paint(text, a ?? null, b ?? null)),
      el("div", { class: "acts" }, el("a", { class: "act", href: base + link(s) }, "本文で開く"),
        pair && el("a", { class: "act", href: `${base}/compare/?${new URLSearchParams({ pair: pair.id, subject: s.slug!, code: s.section.c })}` }, "前の版と並べる"),
        noteButton(id, () => ({ id, path: link(s), head: `${s.edition.school}　${subjectLabel(name(s))}　${s.edition.date.slice(0, 4)}年`, where, text, cite: cite(text, s.edition, name(s), s.section!.c, location.origin + base + link(s)) })))));
  }));
  $("#after").hidden = false;
  $("#copy").onclick = (ev) => copy(found.map((s) => cite(s.section!.t, s.edition, name(s), s.section!.c, location.origin + base + link(s))).join("\n\n"), ev.currentTarget as HTMLElement);
}
start().catch(() => { status.textContent = "読み込めませんでした。通信状況を確認して、ページを再読み込みしてください。"; });
