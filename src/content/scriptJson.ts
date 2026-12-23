export function findScriptJson(doc: Document, variableName: string): unknown {
  for (const script of Array.from(doc.scripts)) {
    const text = script.textContent ?? "";
    let searchFrom = 0;
    while (searchFrom < text.length) {
      const idx = text.indexOf(variableName, searchFrom);
      if (idx < 0) break;
      searchFrom = idx + variableName.length;
      const start = text.indexOf("{", searchFrom);
      if (start < 0) break;
      const jsonText = extractBalancedObject(text, start);
      if (!jsonText) continue;
      try { return JSON.parse(jsonText) as unknown; } catch { /* try next occurrence */ }
    }
  }
  return undefined;
}

function extractBalancedObject(text: string, start: number): string | undefined {
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) { if (escaped) escaped = false; else if (ch === "\\") escaped = true; else if (ch === "\"") inString = false; continue; }
    if (ch === "\"") inString = true; else if (ch === "{") depth++; else if (ch === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return undefined;
}
