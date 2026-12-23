export function applyNoTranslate(el: Element): void {
  el.setAttribute("translate", "no");
  el.classList.add("notranslate");
  el.setAttribute("lang", "zh-CN");
}
