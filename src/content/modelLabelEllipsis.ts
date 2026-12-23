const MIN_SHARED_PREFIX = 12, MIN_TAIL = 10;

export function formatModelDisplayLabels(ids: string[], maxChars = 26): Map<string, string> {
  const result = new Map(ids.map((id) => [id, id]));
  const limit = Number.isFinite(maxChars) ? Math.max(1, Math.floor(maxChars)) : 26;
  const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const groups = new Map<string, Array<{ id: string; chars: string[] }>>();
  for (const id of result.keys()) {
    const chars = Array.from(seg.segment(id), ({ segment }) => segment);
    if (chars.length < MIN_SHARED_PREFIX) continue;
    const key = chars.slice(0, MIN_SHARED_PREFIX).join("");
    const g = groups.get(key) ?? []; g.push({ id, chars }); groups.set(key, g);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    let shared = MIN_SHARED_PREFIX;
    while (group.every(({ chars }) => chars[shared] !== undefined && chars[shared] === group[0].chars[shared])) shared++;
    const proposed = new Map<string, string[]>();
    for (const { id, chars } of group) {
      if (chars.length <= limit) continue;
      const tail = Math.max(MIN_TAIL, chars.length - shared), head = Math.min(shared - 1, limit - tail - 1);
      if (head < 6 || head + tail + 1 >= chars.length) continue;
      const label = `${chars.slice(0, head).join("")}…${chars.slice(-tail).join("")}`;
      const owners = proposed.get(label) ?? []; owners.push(id); proposed.set(label, owners);
    }
    for (const [label, owners] of proposed) if (owners.length === 1 && !result.has(label)) result.set(owners[0], label);
  }
  return result;
}
