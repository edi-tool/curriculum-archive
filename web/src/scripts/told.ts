// トップの「「時間」は、こう書かれてきた」。似た項目の候補を年の順に自動で見せる。
// 年を選ぶか「止める」を押すと止まる。端末で動きを減らす設定にしている人には、自動では動かさない
const box = document.querySelector<HTMLElement>("#told")!;
const pages = [...box.querySelectorAll<HTMLElement>(".told-stage p")], years = [...box.querySelectorAll<HTMLButtonElement>(".told-years button")], play = box.querySelector<HTMLButtonElement>("#told-play")!;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let at = 0, running = !calm.matches, timer = 0, seen = false, held = false;
function show(i: number) {
  at = i;
  pages.forEach((p, n) => { p.classList.toggle("now", n === i); p.setAttribute("aria-hidden", String(n !== i)); });
  years.forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
}
function tick() {
  clearTimeout(timer);
  box.classList.toggle("running", running && seen && !held);
  play.textContent = running ? "止める" : "動かす";
  if (running && seen && !held && !document.hidden) timer = window.setTimeout(() => { show((at + 1) % pages.length); tick(); }, at === pages.length - 1 ? 5200 : 3400);
}
box.querySelector<HTMLElement>(".told-years")!.hidden = play.hidden = false;
years.forEach((b, i) => { b.onclick = () => { running = false; show(i); tick(); }; });
play.onclick = () => { running = !running; if (running) show((at + 1) % pages.length); tick(); };
// 文字を読んでいるあいだは進めない
box.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { held = true; tick(); } });
box.addEventListener("pointerleave", () => { held = false; tick(); });
document.addEventListener("visibilitychange", tick);
calm.addEventListener("change", () => { if (calm.matches) { running = false; tick(); } });
new IntersectionObserver(([e]) => { seen = e!.isIntersecting; tick(); }, { threshold: 0.4 }).observe(box);
show(running ? 0 : pages.length - 1);
export {};
