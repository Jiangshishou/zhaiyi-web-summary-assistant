export function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (t) => {
    const r = Math.floor(Math.random() * 16);
    return (t === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
