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
