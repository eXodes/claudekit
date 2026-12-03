export function valueText(v: unknown): string {
  if (typeof v === "string") return v;
  return JSON.stringify(v) ?? "undefined";
}

export function truncate(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

export const fullText = (v: unknown): string => (typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? "undefined"));
