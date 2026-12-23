export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const readRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

export const readArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const isPresent = <T>(value: T | undefined | null): value is T => value !== undefined && value !== null;
