// 学校 → 学年 → 教科の順に選ぶ。JavaScriptがなければ、全部の学校がそのまま並ぶ
const root = document.querySelector<HTMLElement>("#picker")!;
const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-school]")], panels = [...root.querySelectorAll<HTMLElement>("[data-panel]")];
const KEY = "school";
const remembered = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
function show(school: string, save = true) {
  for (const t of tabs) t.setAttribute("aria-pressed", String(t.dataset.school === school));
  for (const p of panels) p.hidden = p.dataset.panel !== school;
  if (save) try { localStorage.setItem(KEY, school); } catch { /* 保存できなくても使える */ }
}
for (const t of tabs) t.onclick = () => show(t.dataset.school!);
for (const p of panels) {
  const grades = [...p.querySelectorAll<HTMLButtonElement>("[data-grade]")];
  for (const b of grades) b.onclick = () => {
    const g = b.dataset.grade!;
    for (const x of grades) x.setAttribute("aria-pressed", String(x === b));
    for (const li of p.querySelectorAll<HTMLElement>(".tiles > li")) {
      const has = li.dataset.g?.split(" "), a = li.querySelector("a")!;
      li.hidden = !!g && !!has && !has.includes(g);
      a.search = g && has ? `?g=${g}` : "";
    }
  };
}
root.classList.add("on");
const first = remembered();
show(tabs.some((t) => t.dataset.school === first) ? first! : "小", false);
