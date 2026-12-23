import type { Settings } from "../shared/types";

const DARK_TOKEN = /(^|\s)(bili-dark|bilibili-dark|bili-theme-dark|dark-theme|theme-dark|dark)(\s|$)/;
const LIGHT_TOKEN = /(^|\s)(bili-light|bilibili-light|bili-theme-light|light-theme|theme-light|light)(\s|$)/;

export function resolveTheme(settings: Settings): "light" | "dark" {
  if (settings.themeMode === "light" || settings.themeMode === "dark") return settings.themeMode;
  for (const el of [document.documentElement, document.body].filter(Boolean)) {
    const tokens = [el.getAttribute("data-theme"), el.getAttribute("data-color-mode"), el.getAttribute("data-v-theme"), el.className].join(" ").toLowerCase();
    if (DARK_TOKEN.test(tokens)) return "dark";
    if (LIGHT_TOKEN.test(tokens)) return "light";
  }
  const rgb = findPageBackground();
  if (rgb) {
    const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45 ? "dark" : "light";
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function findPageBackground(): [number, number, number] | undefined {
  for (const el of [document.body, document.documentElement].filter(Boolean)) {
    const bg = getComputedStyle(el).backgroundColor, rgb = parseRgb(bg);
    const alpha = bg.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/i)?.[1];
    if (rgb && !(alpha !== undefined && Number.parseFloat(alpha) === 0)) return rgb;
  }
  const content = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content?.trim();
  if (!content) return undefined;
  const hex = content.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2] : hex;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  }
  return parseRgb(content);
}

const parseRgb = (v: string): [number, number, number] | undefined => {
  const m = v.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
};
