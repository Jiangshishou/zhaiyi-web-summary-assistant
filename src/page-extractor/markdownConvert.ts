import TurndownService from "turndown";
import { setTrustedInnerHTML } from "../content/trustedHtml";

const LANG_CLASS_RE = /(?:^|\s)(?:language-|lang-|highlight-source-)([a-z0-9_+#.-]+)/iu;

const cleanCell = (raw: string): string =>
  raw
    .replace(/\r\n?/gu, "\n")
    .replace(/\n+/gu, " ")
    .replace(/\|/gu, "\\|")
    .replace(/\s+/gu, " ")
    .trim();

const detectCodeLanguage = (preEl: HTMLElement, codeEl: HTMLElement | null): string => {
  const candidates = [
    codeEl?.getAttribute("data-lang"),
    codeEl?.getAttribute("data-language"),
    preEl.getAttribute("data-lang"),
    preEl.getAttribute("data-language"),
    codeEl?.getAttribute("class"),
    preEl.getAttribute("class")
  ];
  for (const value of candidates) {
    if (!value) continue;
    if (/^[a-z0-9_+#.-]{1,24}$/iu.test(value.trim())) return value.trim().toLowerCase();
    const m = value.match(LANG_CLASS_RE);
    if (m?.[1]) return m[1].toLowerCase();
  }
  return "";
};

const isSafeLinkHref = (href: string): boolean => {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) return false;
  if (/^(?:javascript:|vbscript:|data:)/iu.test(trimmed)) return false;
  return true;
};

function createTurndownService(pageUrl?: string): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
    strongDelimiter: "**"
  });

  // Preserve technical identifiers (e.g. `Q4_K_M`, `max_connections`) without backslash noise.
  (service as unknown as { escape: (input: string) => string }).escape = (input: string): string =>
    input
      .replace(/^(\s{0,3})(#{1,6}\s)/gmu, "$1\\$2")
      .replace(/^(\s{0,3})>/gmu, "$1\\>");

  service.remove(["script", "style", "noscript", "template", "button"]);

  // Preserve stamped content image anchors (`<!--ym-img:img-N-->`) so background OCR
  // can inject extracted text right where the screenshot appeared.
  service.addRule("ymStampedImage", {
    filter: (node) => node.nodeName === "IMG",
    replacement: (_content, node) => {
      const imgId = node.getAttribute("data-ym-img-id");
      const alt = (node.getAttribute("alt") ?? "").replace(/\s+/gu, " ").trim();
      if (imgId) {
        return alt && alt.length >= 4 && !/^image$/iu.test(alt)
          ? `\n\n<!--ym-img:${imgId}-->\n*(配图说明：${alt})*\n\n`
          : `\n\n<!--ym-img:${imgId}-->\n\n`;
      }
      return alt && alt.length >= 12 ? ` [${alt}] ` : "";
    }
  });

  // Preserve fenced code blocks with detected language tags without splitting inline code.
  service.addRule("ymFencedCodeBlock", {
    filter: (node) => node.nodeName === "PRE",
    replacement: (_content, node) => {
      const codeEl = node.querySelector("code");
      const lang = detectCodeLanguage(node, codeEl);
      const raw = (codeEl ? codeEl.textContent : node.textContent) ?? "";
      const body = raw.replace(/^\n+|\n+$/gu, "");
      if (!body.trim()) return "";
      const fence = body.includes("```") ? "~~~~" : "```";
      return `\n\n${fence}${lang}\n${body}\n${fence}\n\n`;
    }
  });

  // Proper inline code (fixes legacy nodeToMd turning inline <code> into multiline code blocks).
  service.addRule("ymInlineCode", {
    filter: (node) => node.nodeName === "CODE" && node.parentElement?.nodeName !== "PRE",
    replacement: (_content, node) => {
      const raw = (node.textContent ?? "").replace(/\r?\n/gu, " ").trim();
      if (!raw) return "";
      const tick = raw.includes("`") ? "``" : "`";
      return `${tick}${raw.startsWith("`") || raw.endsWith("`") ? ` ${raw} ` : raw}${tick}`;
    }
  });

  // Full GFM Markdown table support (headers, alignment row, escaped pipes).
  service.addRule("ymGfmTable", {
    filter: (node) => node.nodeName === "TABLE",
    replacement: (_content, node) => {
      const rows = Array.from(node.querySelectorAll("tr")).filter((tr) => tr.closest("table") === node);
      if (!rows.length) return "";
      const matrix: string[][] = [];
      for (const tr of rows) {
        const cells = Array.from(tr.children).filter((c) => c.nodeName === "TD" || c.nodeName === "TH");
        if (!cells.length) continue;
        const rowVals = cells.map((cell) => cleanCell(service.turndown(cell)));
        if (rowVals.some((v) => v.length > 0)) matrix.push(rowVals);
      }
      if (!matrix.length) return "";
      const colCount = Math.max(...matrix.map((r) => r.length));
      // Single-column layout table: emit as plain paragraphs instead of awkward 1-col markdown table.
      if (colCount <= 1) {
        return `\n\n${matrix.map((r) => r[0] ?? "").filter(Boolean).join("\n\n")}\n\n`;
      }
      const padded = matrix.map((r) => {
        const out = r.slice();
        while (out.length < colCount) out.push("");
        return out;
      });
      const header = padded[0];
      const sep = Array.from({ length: colCount }, () => "---");
      const body = padded.slice(1);
      const lines = [
        `| ${header.join(" | ")} |`,
        `| ${sep.join(" | ")} |`,
        ...body.map((r) => `| ${r.join(" | ")} |`)
      ];
      return `\n\n${lines.join("\n")}\n\n`;
    }
  });

  // Expand <details><summary> blocks so collapsible documentation / forum logs aren't lost.
  service.addRule("ymDetails", {
    filter: (node) => node.nodeName === "DETAILS",
    replacement: (content, node) => {
      const summary = node.querySelector("summary")?.textContent?.replace(/\s+/gu, " ").trim() ?? "";
      const body = content.trim();
      if (!body) return "";
      if (summary && body.startsWith(summary)) return `\n\n${body}\n\n`;
      return summary ? `\n\n**${summary}**\n\n${body}\n\n` : `\n\n${body}\n\n`;
    }
  });

  // Safe links: resolve relative URLs when pageUrl is given; avoid wrapping stamped screenshot anchors.
  service.addRule("ymSafeLinks", {
    filter: (node) => node.nodeName === "A",
    replacement: (content, node) => {
      if (node.querySelector("img[data-ym-img-id]") && !(node.textContent ?? "").trim()) {
        return content;
      }
      const text = content.replace(/\s+/gu, " ").trim();
      const rawHref = node.getAttribute("href") ?? "";
      if (!text) return "";
      if (!isSafeLinkHref(rawHref)) return text;
      let href = rawHref.trim();
      if (pageUrl) {
        try { href = new URL(href, pageUrl).href; } catch { /* keep raw */ }
      }
      if (text === href) return href;
      return `[${text}](${href})`;
    }
  });

  // Discourse quote cleanup (`<aside class="quote">`): avoid double `> >` when wrapping a <blockquote>.
  service.addRule("ymDiscourseQuote", {
    filter: (node) => node.nodeName === "ASIDE" && node.classList.contains("quote"),
    replacement: (content, node) => {
      const cleaned = content.trim();
      if (!cleaned) return "";
      if (node.querySelector("blockquote")) return `\n\n${cleaned}\n\n`;
      return `\n\n${cleaned.split("\n").map((l) => (l.trim() ? `> ${l}` : ">")).join("\n")}\n\n`;
    }
  });

  return service;
}

export function normalizeConvertedMarkdown(md: string): string {
  return md
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

export function elementToGfmMarkdown(el: Element, pageUrl?: string): string {
  const service = createTurndownService(pageUrl);
  return normalizeConvertedMarkdown(service.turndown(el));
}

export function htmlToGfmMarkdown(html: string, doc: Document, pageUrl?: string): string {
  if (!html.trim()) return "";
  const tpl = doc.createElement("template");
  setTrustedInnerHTML(tpl, html);
  const wrapper = doc.createElement("div");
  wrapper.appendChild(tpl.content);
  return elementToGfmMarkdown(wrapper, pageUrl);
}
