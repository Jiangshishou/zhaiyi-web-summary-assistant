const ESCAPE_RE = /[&<>"']/;
const ESCAPE_ALL_RE = /[&<>"']/g;
const ESCAPE_MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" };

export function escapeHtml(value: string): string {
  return ESCAPE_RE.test(value) ? value.replace(ESCAPE_ALL_RE, (ch) => ESCAPE_MAP[ch]) : value;
}

export const escapeAttribute = escapeHtml;
