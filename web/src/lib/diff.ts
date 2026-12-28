export type Op = [kind: "=" | "-" | "+", text: string];

/** 文字単位の差分（LCS）。短い断片が散らばると読みにくいので、1文字だけの一致は前後の変更に含める。 */
export function diff(a: string, b: string): Op[] {
  const x = [...a], y = [...b];
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const p = x.slice(s, x.length - e), q = y.slice(s, y.length - e);
  const ops: Op[] = [];
  const push = (k: Op[0], t: string) => { if (!t) return; const l = ops.at(-1); if (l && l[0] === k) l[1] += t; else ops.push([k, t]); };
  push("=", x.slice(0, s).join(""));
  if (p.length * q.length > 4_000_000) { push("-", p.join("")); push("+", q.join("")); }
  else {
    const w = q.length + 1, L = new Uint16Array((p.length + 1) * w);
    for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--)
      L[i * w + j] = p[i] === q[j] ? L[(i + 1) * w + j + 1]! + 1 : Math.max(L[(i + 1) * w + j]!, L[i * w + j + 1]!);
    let i = 0, j = 0;
    while (i < p.length || j < q.length) {
      if (i < p.length && j < q.length && p[i] === q[j]) { push("=", p[i]!); i++; j++; }
      else if (j >= q.length || (i < p.length && L[(i + 1) * w + j]! >= L[i * w + j + 1]!)) push("-", p[i++]!);
      else push("+", q[j++]!);
    }
  }
  push("=", e ? x.slice(-e).join("") : "");
  return tidy(ops);
}

function tidy(ops: Op[]): Op[] {
  const out: Op[] = [];
  let del = "", ins = "";
  const flush = () => { if (del) out.push(["-", del]); if (ins) out.push(["+", ins]); del = ins = ""; };
  ops.forEach(([k, t], n) => {
    if (k === "-") del += t;
    else if (k === "+") ins += t;
    else if ([...t].length < 2 && n > 0 && n < ops.length - 1) { del += t; ins += t; }
    else { flush(); const l = out.at(-1); if (l && l[0] === "=") l[1] += t; else out.push(["=", t]); }
  });
  flush();
  return out;
}

const IGNORED = /[\s　、，,。．.]/;
/** 半角・全角のちがいを区別しない比較用の1文字。 */
const fold = (c: string) => { const f = c.normalize("NFKC"); return [...f].length === 1 ? f : c; };

/**
 * 左右それぞれの表示用の差分。読点の種類（「、」と「，」）、空白、改行、全角・半角のちがいには色を付けない。
 * 文字は原文のまま返すので、つなげると元の文に戻る。
 */
export function sides(a: string, b: string): [left: Op[], right: Op[]] {
  const key = (t: string) => [...t].filter((c) => !IGNORED.test(c)).map(fold).join("");
  const ops = diff(key(a), key(b));
  const restore = (text: string, drop: Op[0]): Op[] => {
    const chars = [...text], out: Op[] = [];
    let at = 0;
    const rest = () => { let s = ""; while (at < chars.length && IGNORED.test(chars[at]!)) s += chars[at++]; return s; };
    const lead = rest();
    if (lead) out.push(["=", lead]);
    for (const [k, t] of ops) {
      if (k === drop) continue;
      let s = "";
      for (let n = [...t].length; n > 0; n--) { s += chars[at++]; if (n > 1) s += rest(); }
      out.push([k, s]);
      const tail = rest();
      if (tail) out.push(["=", tail]);
    }
    return out;
  };
  return [restore(a, "+"), restore(b, "-")];
}
