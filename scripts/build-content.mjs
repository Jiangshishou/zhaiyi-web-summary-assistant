import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build, transform } from "esbuild";
import ts from "typescript";

const PANEL_CSS_TEMPLATE_PATTERN = /export const panelCss = `([\s\S]*?)`;/;
const PANEL_CSS_TEMPLATE_FRAGMENTS = [
  "color-mix(in srgb,",
  "transparent",
  "align-items:center",
  "display:inline-flex",
  "position:relative",
  "font-size:var(--fs-xs)",
  "font-size:var(--fs-s)",
  "color:var(--text)",
  "color:var(--muted)",
  "color:var(--soft)",
  "outline:2px solid var(--accent)",
  "transition-duration:var(--duration-fast)",
  "display:inline-grid",
  "transform:translateY(1px)",
  "text-overflow:ellipsis",
  "text-wrap:balance",
  "font-variant-numeric:tabular-nums",
  "box-sizing:border-box",
  "white-space:nowrap",
  "pointer-events:none",
  "position:absolute",
  "flex:0 0 auto",
  "font-weight:700",
  "transition-timing-function:",
  "display:flex"
];
const TOAST_CSS_TEMPLATE_PATTERN = /const TOAST_CSS = `([\s\S]*?)`;/;
const TEMPLATE_INTERPOLATION_PATTERN = /\$\{[^}]+\}ms|\$\{[^}]+\}/g;
const HTML_TEMPLATE_FILES = /[\\/]src[\\/]content[\\/](panel|providerModelMenu|panelFormControls|subtitleTransform)\.ts$/;
const PRIVATE_MEMBER_FILES = /[\\/]src[\\/]content[\\/][^\\/]+\.ts$/;

/** Collects every CSS custom property referenced outside panelCss.ts so build-time shortening never breaks JS/cross-sheet hooks. */
async function collectExternalCssVars() {
  const reserved = new Set([
    "--clear-all-btn",
    "--ym-font-sans",
    "--tooltip-shift-x",
    "--menu-shift-x",
    "--opt-i",
    "--dock-action-index",
    "--provider-model-list-height",
    "--ym-toast-bottom",
    // Cross-stylesheet override contract with src/liquid-glass/shadowAdapter.ts.
    "--text",
    "--muted",
    "--soft",
    "--bg-elevated",
  ]);
  const contentDir = resolve("src/content");
  const entries = await readdir(contentDir);
  for (const name of entries) {
    if (!name.endsWith(".ts") || name === "panelCss.ts") continue;
    let text = await readFile(resolve(contentDir, name), "utf8");
    // SEGMENTED_CONTROL_CSS is tree-shaken out of the content bundle because panelCss already owns its rules.
    if (name === "panelFormControls.ts") {
      text = text.replace(/export const SEGMENTED_CONTROL_CSS = `[\s\S]*?`;/, "");
    }
    for (const match of text.matchAll(/--[a-zA-Z0-9_-]+/g)) {
      reserved.add(match[0]);
    }
  }
  return reserved;
}

function shortIdentName(index, prefix = "") {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (index < alphabet.length) return `${prefix}${alphabet[index]}`;
  const rest = index - alphabet.length;
  const first = alphabet[Math.floor(rest / alphabet.length)];
  const second = alphabet[rest % alphabet.length];
  return `${prefix}${first}${second}`;
}

function shortCssVarName(index) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  if (index < 26) return `--${alphabet[index]}`;
  const first = alphabet[Math.floor((index - 26) / 26)];
  const second = alphabet[(index - 26) % 26];
  return `--${first}${second}`;
}

function createCssVarRenameMap(minifiedCss, reserved) {
  const counts = new Map();
  for (const match of minifiedCss.matchAll(/--[a-zA-Z0-9_-]+/g)) {
    const name = match[0];
    if (reserved.has(name) || name.startsWith("--ym-build-tpl-")) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const ordered = [...counts.entries()].sort((a, b) => (b[0].length * b[1]) - (a[0].length * a[1]));
  const renameMap = new Map();
  let nextIdx = 0;
  for (const [name] of ordered) {
    let candidate = shortCssVarName(nextIdx++);
    while (reserved.has(candidate) || counts.has(candidate)) candidate = shortCssVarName(nextIdx++);
    if (candidate.length < name.length) renameMap.set(name, candidate);
  }
  return renameMap;
}

function replaceCssVars(text, renameMap) {
  return text.replace(/--[a-zA-Z0-9_-]+/g, (token) => renameMap.get(token) ?? token);
}

function shortenInternalCssVars(minifiedCss, reserved) {
  return replaceCssVars(minifiedCss, createCssVarRenameMap(minifiedCss, reserved));
}

/** Tightens insignificant spaces preserved by esbuild inside CSS custom property declarations and strips redundant Chrome 120+ prefixes. */
function tightenCustomPropertyValues(minifiedCss) {
  const parts = minifiedCss.split(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      .replace(/(--[a-zA-Z0-9_-]+):\s+/g, "$1:")
      .replace(/,\s+/g, ",")
      .replace(/(?<![0-9a-fA-F])#([0-9a-fA-F])\1([0-9a-fA-F])\2([0-9a-fA-F])\3(?![0-9a-fA-F])/g, "#$1$2$3")
      .replace(/-webkit-mask-image:[^;}]+;(?=mask-image:)/g, "")
      .replace(/-webkit-backdrop-filter:[^;}]+;(?=backdrop-filter:)/g, "")
      .replace(/ {2,}/g, " ");
  }
  return parts.join("");
}

function hasModifier(node, kind) {
  return Boolean(ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === kind));
}

/**
 * AST-safe build-time shortener for strictly `private` class fields/methods accessed via `this.<name>`,
 * plus keys of strictly `private readonly` object-literal state bags accessed exclusively as `this.<bag>.<key>`.
 * Leaves TypeScript source readable while shrinking production class-member strings without mangling public APIs.
 */
function shortenClassPrivateMembers(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const replacements = [];

  for (const stmt of sf.statements) {
    if (!ts.isClassDeclaration(stmt) || stmt.heritageClauses?.length) continue;

    const occupied = new Set();
    const privateMembers = new Set();
    const declNodes = [];
    const bags = new Map();

    for (const member of stmt.members) {
      if (ts.isConstructorDeclaration(member)) {
        for (const param of member.parameters) {
          if (ts.isIdentifier(param.name)) {
            occupied.add(param.name.text);
          }
        }
        continue;
      }
      if (!member.name || !ts.isIdentifier(member.name)) continue;
      const name = member.name.text;
      if (
        hasModifier(member, ts.SyntaxKind.PrivateKeyword) &&
        (ts.isPropertyDeclaration(member) ||
          ts.isMethodDeclaration(member) ||
          ts.isGetAccessorDeclaration(member) ||
          ts.isSetAccessorDeclaration(member))
      ) {
        privateMembers.add(name);
        declNodes.push({ start: member.name.getStart(sf), end: member.name.getEnd(), name });
        if (
          ts.isPropertyDeclaration(member) &&
          hasModifier(member, ts.SyntaxKind.ReadonlyKeyword) &&
          member.initializer &&
          ts.isObjectLiteralExpression(member.initializer) &&
          member.initializer.properties.length > 0 &&
          member.initializer.properties.every((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name))
        ) {
          const keys = new Set();
          const propDecls = [];
          for (const p of member.initializer.properties) {
            keys.add(p.name.text);
            propDecls.push({ start: p.name.getStart(sf), end: p.name.getEnd(), name: p.name.text });
          }
          bags.set(name, { propDecls, keys, accesses: [], unsafe: false });
        }
      } else {
        occupied.add(name);
      }
    }

    if (privateMembers.size === 0) continue;

    const accesses = [];
    const unsafeNames = new Set();
    let abortClass = false;

    function visit(node, inForeignThis) {
      if (abortClass) return;

      if (ts.isElementAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword) {
        abortClass = true;
        return;
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        node.right.kind === ts.SyntaxKind.ThisKeyword
      ) {
        abortClass = true;
        return;
      }
      if (
        ts.isVariableDeclaration(node) &&
        node.initializer?.kind === ts.SyntaxKind.ThisKeyword
      ) {
        abortClass = true;
        return;
      }

      if (
        ts.isPropertyAccessExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ThisKeyword &&
        privateMembers.has(node.name.text)
      ) {
        const memberName = node.name.text;
        if (inForeignThis) {
          unsafeNames.add(memberName);
          const bag = bags.get(memberName);
          if (bag) bag.unsafe = true;
        } else {
          accesses.push({ start: node.name.getStart(sf), end: node.name.getEnd(), name: memberName });
          const bag = bags.get(memberName);
          if (bag) {
            const parent = node.parent;
            if (ts.isPropertyAccessExpression(parent) && parent.expression === node && bag.keys.has(parent.name.text)) {
              bag.accesses.push({ start: parent.name.getStart(sf), end: parent.name.getEnd(), name: parent.name.text });
            } else {
              bag.unsafe = true;
            }
          }
        }
        return;
      }

      const entersForeignThis =
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isClassExpression(node) ||
        (ts.isClassDeclaration(node) && node !== stmt) ||
        (ts.isMethodDeclaration(node) && node.parent !== stmt) ||
        (ts.isGetAccessorDeclaration(node) && node.parent !== stmt) ||
        (ts.isSetAccessorDeclaration(node) && node.parent !== stmt);

      ts.forEachChild(node, (child) => visit(child, inForeignThis || entersForeignThis));
    }

    for (const member of stmt.members) {
      ts.forEachChild(member, (child) => visit(child, false));
    }

    if (abortClass) continue;
    for (const bad of unsafeNames) {
      privateMembers.delete(bad);
    }

    const counts = new Map();
    for (const item of [...declNodes, ...accesses]) {
      if (!privateMembers.has(item.name)) continue;
      counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    }

    const ordered = [...counts.entries()].sort((a, b) => (b[0].length * b[1]) - (a[0].length * a[1]));
    const renameMap = new Map();
    let idx = 0;
    for (const [name] of ordered) {
      let candidate = shortIdentName(idx++, "$");
      while (occupied.has(candidate) || privateMembers.has(candidate)) {
        candidate = shortIdentName(idx++, "$");
      }
      if (candidate.length < name.length) {
        renameMap.set(name, candidate);
      }
    }

    for (const item of [...declNodes, ...accesses]) {
      const next = renameMap.get(item.name);
      if (next) {
        replacements.push({ start: item.start, end: item.end, text: next });
      }
    }

    for (const [bagName, bag] of bags) {
      if (bag.unsafe || !privateMembers.has(bagName)) continue;
      const keyCounts = new Map();
      for (const item of [...bag.propDecls, ...bag.accesses]) {
        keyCounts.set(item.name, (keyCounts.get(item.name) ?? 0) + 1);
      }
      const keyOrdered = [...keyCounts.entries()].sort((a, b) => (b[0].length * b[1]) - (a[0].length * a[1]));
      const keyMap = new Map();
      let kIdx = 0;
      for (const [k] of keyOrdered) {
        let candidate = shortIdentName(kIdx++, "");
        while (bag.keys.has(candidate)) {
          candidate = shortIdentName(kIdx++, "");
        }
        if (candidate.length < k.length) {
          keyMap.set(k, candidate);
        }
      }
      for (const item of [...bag.propDecls, ...bag.accesses]) {
        const next = keyMap.get(item.name);
        if (next) {
          replacements.push({ start: item.start, end: item.end, text: next });
        }
      }
    }
  }

  if (replacements.length === 0) return source;
  replacements.sort((a, b) => b.start - a.start);
  let out = source;
  for (const r of replacements) {
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
  }
  return out;
}

function compactHtmlTemplates(source) {
  return source
    .replace(/>\r?\n[ \t]+</g, "><")
    .replace(/>\r?\n[ \t]+(?=\$\{)/g, ">")
    .replace(/\}\r?\n[ \t]+</g, "}<")
    .replace(/`\r?\n[ \t]+</g, "`<")
    .replace(/>\r?\n[ \t]+`/g, ">`");
}

/** Extracts repeated pure-CSS literal fragments from minified panelCss into module-local template constants with bit-for-bit identical runtime output. */
function dedupeCssTemplateFragments(cssTemplateBody) {
  const head = cssTemplateBody.slice(0, 20);
  let tail = cssTemplateBody.slice(20);
  const declLines = [];
  for (let i = 0; i < PANEL_CSS_TEMPLATE_FRAGMENTS.length; i += 1) {
    const frag = PANEL_CSS_TEMPLATE_FRAGMENTS[i];
    const parts = tail.split(/(\$\{[^}]+\})/g);
    let count = 0;
    for (let j = 0; j < parts.length; j += 2) {
      count += parts[j].split(frag).length - 1;
    }
    const netGain = count * (frag.length - 4) - (frag.length + 5);
    if (netGain <= 40) continue;
    const varName = `__ymCss${i}`;
    for (let j = 0; j < parts.length; j += 2) {
      parts[j] = parts[j].split(frag).join(`\${${varName}}`);
    }
    tail = parts.join("");
    declLines.push(`const ${varName} = ${JSON.stringify(frag)};`);
  }
  return { decls: declLines.join("\n"), body: head + tail };
}

async function minifyCssTemplate(rawCss, reservedVars) {
  const placeholders = [];
  const cssWithSentinels = rawCss.replace(TEMPLATE_INTERPOLATION_PATTERN, (expr) => {
    const token = `var(--ym-build-tpl-${placeholders.length})`;
    placeholders.push({ token, expr });
    return token;
  });

  const minified = await transform(cssWithSentinels, {
    loader: "css",
    minify: true,
    charset: "utf8",
    target: "chrome120"
  });

  let cssBody = tightenCustomPropertyValues(minified.code.trim());
  if (reservedVars) {
    cssBody = shortenInternalCssVars(cssBody, reservedVars);
  }

  cssBody = cssBody
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${");

  for (const { token, expr } of placeholders) {
    if (!cssBody.includes(token)) {
      throw new Error(`minify-panel-css: placeholder ${token} lost during CSS minification`);
    }
    cssBody = cssBody.replaceAll(token, expr);
  }
  return cssBody;
}

/**
 * Minifies the CSS template literals in `panelCss.ts` and `toastHost.ts` at build time
 * while leaving the TypeScript sources untouched for formatted-CSS unit tests.
 */
const minifyPanelCssPlugin = {
  name: "minify-panel-css",
  setup(buildContext) {
    const reservedVarsPromise = collectExternalCssVars();

    buildContext.onLoad({ filter: /[\\/]src[\\/]content[\\/]panelCss\.ts$/ }, async (args) => {
      const source = await readFile(args.path, "utf8");
      const match = PANEL_CSS_TEMPLATE_PATTERN.exec(source);
      if (!match) return { contents: source, loader: "ts" };
      const reservedVars = await reservedVarsPromise;
      const cssTemplateBody = await minifyCssTemplate(match[1], reservedVars);
      const { decls, body } = dedupeCssTemplateFragments(cssTemplateBody);
      const nextSource = source.replace(
        PANEL_CSS_TEMPLATE_PATTERN,
        () => `${decls ? `${decls}\n` : ""}export const panelCss = \`${body}\`;`
      );
      return { contents: nextSource, loader: "ts" };
    });

    buildContext.onLoad({ filter: /[\\/]src[\\/]content[\\/]toastHost\.ts$/ }, async (args) => {
      const source = await readFile(args.path, "utf8");
      const match = TOAST_CSS_TEMPLATE_PATTERN.exec(source);
      if (!match) return { contents: source, loader: "ts" };
      const cssTemplateBody = await minifyCssTemplate(match[1], null);
      const renameMap = createCssVarRenameMap(cssTemplateBody, new Set(["--ym-font-sans", "--ym-toast-bottom"]));
      const compactCssBody = replaceCssVars(cssTemplateBody, renameMap);
      const compactThemeVars = (name, value) => "const " + name + "=\"" + replaceCssVars(tightenCustomPropertyValues(value), renameMap) + "\";";
      const nextSource = source.replace(TOAST_CSS_TEMPLATE_PATTERN, () => "const TOAST_CSS=`" + compactCssBody + "`;").replace(/const (LIGHT_VARS|DARK_VARS) = "([^"]*)";/g, (full, name, value) => compactThemeVars(name, value));
      return { contents: nextSource, loader: "ts" };
    });

    buildContext.onLoad({ filter: /[\\/]src[\\/]content[\\/]panelIcons\.ts$/ }, async (args) => {
      let source = await readFile(args.path, "utf8");
      // Strip redundant SVG attributes already inherited from outer <svg> and default 24x24 viewBox defaulted in renderKubaiIcon.
      // Keep <g data-l="..."> layers and non-default stroke/fill/mask attributes intact for Kubai hover motion.
      source = source
        .replace(/ fill=\\?"none\\?" stroke=\\?"currentColor\\?" stroke-width=\\?"2\\?" stroke-linecap=\\?"round\\?" stroke-linejoin=\\?"round\\?" pathLength=\\?"1\\?"/g, "")
        .replace(/ pathLength=\\?"1\\?"/g, "")
        .replace(/\r?\n[ \t]*viewBox: "0 0 24 24",/g, "")
        .replace(/>\r?\n[ \t]+</g, "><")
        .replace(/`\r?\n[ \t]+</g, "`<")
        .replace(/>\r?\n[ \t]+`/g, ">`");
      return { contents: source, loader: "ts" };
    });

    buildContext.onLoad({ filter: /[\\/]src[\\/]content[\\/][^\\/]+\.ts$/ }, async (args) => {
      let source = await readFile(args.path, "utf8");
      if (PRIVATE_MEMBER_FILES.test(args.path)) {
        source = shortenClassPrivateMembers(source, args.path);
      }
      if (HTML_TEMPLATE_FILES.test(args.path)) {
        source = compactHtmlTemplates(source);
      }
      return { contents: source, loader: "ts" };
    });
  }
};

const stripLocalPageExtractorPlugin = {
  name: "strip-local-page-extractor",
  setup(buildContext) {
    buildContext.onResolve({ filter: /page-extractor\/localEngineLoader$/ }, () => ({
      path: resolve("src/page-extractor/emptyEngineLoader.ts")
    }));
  }
};

await build({
  entryPoints: [resolve("src/content/index.ts")],
  bundle: true,
  minify: true,
  legalComments: "none",
  charset: "utf8",
  sourcemap: false,
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  loader: { ".css": "text" },
  alias: {
    fs: resolve("src/shims/emptyNodeModule.ts"),
    path: resolve("src/shims/emptyNodeModule.ts")
  },
  plugins: [stripLocalPageExtractorPlugin, minifyPanelCssPlugin],
  outfile: resolve("dist/assets/content.js")
});

const trustedTypesVendorPatchPlugin = {
  name: "trusted-types-vendor-patch",
  setup(buildContext) {
    // Route third-party Defuddle/Readability/Turndown HTML parsing & innerHTML writes through Trusted Types
    // so page-extractor.js never throws on strict Trusted Types CSP sites (YouTube, Google, Gmail).
    const helperSnippet =
      `var __ymToTrusted=function(html){try{var tt=globalThis.trustedTypes;if(tt&&typeof tt.createPolicy==="function"){var p=globalThis.__ymPageExtractorTtPolicy||(globalThis.__ymPageExtractorTtPolicy=tt.createPolicy("youmind-page-extractor",{createHTML:function(s){return s;}}));return p.createHTML(html);}}catch(e){}return html;};` +
      `var __ymSafeHtml=function(el,html){el.innerHTML=__ymToTrusted(html);};`;
    buildContext.onLoad({ filter: /[\\/]node_modules[\\/]defuddle[\\/]dist[\\/]index\.js$/ }, async (args) => {
      let source = await readFile(args.path, "utf8");
      source = source
        .replace(/([A-Za-z_$][\w$]*)\.innerHTML\s*=\s*([A-Za-z_$][\w$]*)/g, "__ymSafeHtml($1,$2)");
      return { contents: helperSnippet + source, loader: "js" };
    });
    buildContext.onLoad({ filter: /[\\/]node_modules[\\/]@mozilla[\\/]readability[\\/]Readability\.js$/ }, async (args) => {
      let source = await readFile(args.path, "utf8");
      source = source
        .replace(/page\.innerHTML\s*=\s*pageCacheHtml;/g, "__ymSafeHtml(page,pageCacheHtml);")
        .replace(/tmp\.innerHTML\s*=\s*noscript\.innerHTML;/g, "__ymSafeHtml(tmp,noscript.innerHTML);");
      return { contents: helperSnippet + source, loader: "js" };
    });
    buildContext.onLoad({ filter: /[\\/]node_modules[\\/]turndown[\\/]lib[\\/]turndown\.browser\.es\.js$/ }, async (args) => {
      let source = await readFile(args.path, "utf8");
      source = source
        .replace(/\.parseFromString\(\s*''\s*,\s*'text\/html'\s*\)/g, ".parseFromString(__ymToTrusted(''), 'text/html')")
        .replace(/htmlParser\(\)\.parseFromString\(\s*\n?\s*'(<x-turndown[^>]*>)'\s*\+\s*input\s*\+\s*'(<\/x-turndown>)'\s*,\s*'text\/html'\s*\)/g, "htmlParser().parseFromString(__ymToTrusted('$1' + input + '$2'), 'text/html')");
      return { contents: helperSnippet + source, loader: "js" };
    });
  }
};

await build({
  entryPoints: [resolve("src/page-extractor/entry.ts")],
  bundle: true,
  minify: true,
  keepNames: true,
  legalComments: "none",
  charset: "utf8",
  sourcemap: false,
  format: "iife",
  target: "es2022",
  alias: {
    fs: resolve("src/shims/emptyNodeModule.ts"),
    path: resolve("src/shims/emptyNodeModule.ts")
  },
  plugins: [trustedTypesVendorPatchPlugin],
  outfile: resolve("dist/assets/page-extractor.js")
});

const GLSL_MACRO_CANDIDATES = [
  "float",
  "smoothstep",
  "uniform",
  "return",
  "clamp",
  "length",
  "texture",
  "normalize",
  "max",
  "min"
];

/** Compacts GLSL float literals and emits lossless `#define` aliases only when net byte savings are positive. */
function compactGlslSource(rawBody) {
  const cleaned = rawBody.replace(/\/\*[\s\S]*?\*\//g, "");
  const lines = [];
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/[^\n]*/g, "").trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      lines.push(line);
    } else {
      lines.push(
        line
          .replace(/[ \t]+/g, " ")
          .replace(/[ \t]*([,;(){}?:=<>!&|*/])[ \t]*/g, "$1")
          .replace(/(?<![eE+-])[ \t]*([+-])[ \t]*(?![+-])/g, "$1")
          .replace(/(?<![0-9A-Za-z_.])(\d+)\.0(?![0-9A-Za-z_.])/g, "$1.")
          .replace(/(?<![0-9A-Za-z_.])0\.(\d+)(?![0-9A-Za-z_])/g, ".$1")
      );
    }
  }
  const codeLines = lines.slice(1);
  if (lines[0]?.startsWith("#version") && codeLines.length > 0) {
    const usedIds = new Set(codeLines.join("\n").match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []);
    const pool = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".split("").filter((ch) => !usedIds.has(ch));
    const defs = [];
    for (const word of GLSL_MACRO_CANDIDATES) {
      if (pool.length === 0) break;
      const re = new RegExp(`(?<![A-Za-z0-9_.])${word}(?![A-Za-z0-9_])`, "g");
      let count = 0;
      for (const l of codeLines) {
        if (!l.startsWith("#")) count += l.match(re)?.length ?? 0;
      }
      const alias = pool[0];
      const defLine = `#define ${alias} ${word}`;
      const netSaving = count * (word.length - alias.length) - (defLine.length + 1);
      if (netSaving > 0) {
        pool.shift();
        usedIds.add(alias);
        defs.push(defLine);
        for (let i = 0; i < codeLines.length; i += 1) {
          if (!codeLines[i].startsWith("#")) codeLines[i] = codeLines[i].replace(re, alias);
        }
      }
    }
    if (defs.length > 0) {
      lines.splice(1, lines.length - 1, ...defs, ...codeLines);
    }
  }
  let compact = "";
  for (let i = 0; i < lines.length; i += 1) {
    const cur = lines[i];
    if (i === 0) {
      compact = cur;
    } else if (cur.startsWith("#") || lines[i - 1].startsWith("#")) {
      compact += "\n" + cur;
    } else if (/[;{}]$/.test(lines[i - 1]) || cur.startsWith("}")) {
      compact += cur;
    } else {
      compact += " " + cur;
    }
  }
  return compact;
}

const stripUpstreamGlslCommentsPlugin = {
  name: "strip-upstream-glsl-comments",
  setup(buildContext) {
    buildContext.onLoad({ filter: /[\\/]src[\\/]liquid-glass[\\/](controlsInteraction|runtimePool)\.ts$/ }, async (args) => {
      const source = await readFile(args.path, "utf8");
      return { contents: shortenClassPrivateMembers(source, args.path), loader: "ts" };
    });
    buildContext.onLoad({ filter: /[\\/]src[\\/]liquid-glass[\\/]upstream[\\/].*\.ts$/ }, async (args) => {
      const source = await readFile(args.path, "utf8");
      const contents = source.replace(/`(#version 300 es[\s\S]*?)`/g, (_full, body) => "`" + compactGlslSource(body) + "`");
      return { contents, loader: "ts" };
    });
  }
};

const lgResult = await build({
  entryPoints: [resolve("src/liquid-glass/entry.ts")],
  bundle: true,
  format: "iife",
  target: "es2022",
  minify: true,
  sourcemap: false,
  charset: "utf8",
  legalComments: "none",
  metafile: true,
  plugins: [stripUpstreamGlslCommentsPlugin],
  outfile: resolve("dist/assets/liquid-glass-controls.js")
});

const FORBIDDEN_LG_DEP_RE = /(?:^|[\\/])node_modules[\\/](react|react-dom|tailwindcss|three|framer-motion)(?:[\\/]|$)/i;
const forbiddenInputs = Object.keys(lgResult.metafile.inputs).filter((input) => FORBIDDEN_LG_DEP_RE.test(input));
if (forbiddenInputs.length > 0) {
  throw new Error(`liquid-glass-controls.js must not bundle forbidden dependencies: ${forbiddenInputs.join(", ")}`);
}

const contentOutput = await readFile(resolve("dist/assets/content.js"), "utf8");
const pageExtractorOutput = await readFile(resolve("dist/assets/page-extractor.js"));
const liquidGlassOutput = await readFile(resolve("dist/assets/liquid-glass-controls.js"));
console.log("[build-content] content.js UTF-8 bytes: " + Buffer.byteLength(contentOutput, "utf8"));
console.log("[build-content] content.js UTF-16 chars: " + contentOutput.length);
console.log("[build-content] page-extractor.js bytes: " + pageExtractorOutput.byteLength);
console.log("[build-content] liquid-glass-controls.js bytes: " + liquidGlassOutput.byteLength);
