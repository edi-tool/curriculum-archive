import { expand } from "../lib/match.ts";
import { $, highlight } from "./util.ts";
// 検索や指導要領の本文から来たとき、言葉に色をつけ、来た場所を示す
const root = $("#kaisetsu"), ts = [...new Set(expand(new URLSearchParams(location.search).get("q") ?? "").flat())];
if (ts.length) for (const p of root.querySelectorAll<HTMLElement>("p[id]")) highlight(p, ts);
const jump = () => {
  document.querySelector("#kaisetsu .on, h1.on")?.classList.remove("on");
  const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  const to = t && (t.closest<HTMLElement>("h1") ?? (root.contains(t) ? t : null));
  if (to) { to.classList.add("on"); to.scrollIntoView({ block: "center" }); }
};
addEventListener("hashchange", jump);
jump();
