export function formatCount(value: number): string {
  const safe = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  const digits = safe < 1e21 ? String(safe) : BigInt(safe).toString();
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export const formatCharacterCount = (value: number): string => `${formatCount(value)} 字`;

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 秒";
  if (ms < 100) return "不到 0.1 秒";
  if (ms < 950) return `${(ms / 1000).toFixed(1)} 秒`;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} 秒`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes} 分 ${String(totalSeconds % 60).padStart(2, "0")} 秒`;
  return `${Math.floor(minutes / 60)} 小时 ${String(minutes % 60).padStart(2, "0")} 分`;
}
