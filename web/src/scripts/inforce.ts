import { $ } from "./util.ts";
// 年度か生まれた年度に合う版だけを目立たせる
const year = $<HTMLInputElement>("#year"), born = $<HTMLSelectElement>("#born"), chips = [...document.querySelectorAll<HTMLElement>("#inforce [data-from]")];
// 学校ごとの在学期間（生まれた年度からの年数）
const AGES: Record<string, [number, number]> = { 幼: [4, 6], 小: [7, 12], 中: [13, 15], 高: [16, 18] };
function draw() {
  const y = Number(year.value), b = Number(born.value);
  for (const c of chips) {
    const from = Number(c.dataset.from), to = Number(c.dataset.to), [a, z] = b ? AGES[c.dataset.s!]!.map((n) => b + n) as [number, number] : [y, y];
    const on = !!(b || year.value) && from <= z && to >= a;
    c.classList.toggle("match", on);
    c.classList.toggle("dim", !!(b || year.value) && !on);
  }
}
year.oninput = () => { born.value = ""; draw(); };
born.onchange = () => { year.value = ""; draw(); };
$("#pickyear").hidden = false;
