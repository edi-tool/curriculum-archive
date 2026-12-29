// 目次。広い画面では本文の左右に並べ、せまい画面では「目次」ボタンで左から引き出す（開閉はブラウザーのpopover）
const toc = document.querySelector<HTMLElement>("#toc");
if (toc) {
  const wide = matchMedia("(min-width: 1001px)"), three = matchMedia("(min-width: 1240px)"), other = toc.querySelector<HTMLDetailsElement>(".t-other")!;
  const showNow = () => { const a = other.querySelector<HTMLElement>("[aria-current]"); if (a) other.scrollTop = a.offsetTop - other.clientHeight / 2; };
  const fit = () => { if (wide.matches && toc.matches(":popover-open")) toc.hidePopover(); other.open = three.matches || !toc.querySelector(".t-here"); if (three.matches) showNow(); };
  for (const m of [wide, three]) m.addEventListener("change", fit);
  fit();
  toc.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("a") && toc.matches(":popover-open")) toc.hidePopover(); });
  toc.addEventListener("toggle", (e) => { if ((e as ToggleEvent).newState === "open") toc.querySelector<HTMLElement>(".t-here [aria-current]")?.scrollIntoView({ block: "center" }); });
}
