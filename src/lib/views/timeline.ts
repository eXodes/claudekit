import type { Entry, FileChange, Source } from "../history/store";

export const SOURCE_LABEL: Record<Source, string> = {
  baseline: "First snapshot",
  editor: "Edited in app",
  preferences: "Preferences",
  claude: "Claude",
  drift: "Changed outside the app",
  restore: "Restore",
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function relativeTime(ts: number, now: number): string {
  const d = now - ts;
  if (d < 45_000) return "just now";
  if (d < HOUR) return `${Math.max(1, Math.round(d / MIN))} min ago`;
  if (d < DAY) return `${Math.round(d / HOUR)} h ago`;
  if (d < 2 * DAY) return "yesterday";
  if (d < 30 * DAY) return `${Math.floor(d / DAY)} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export const touches = (e: Entry, file?: string): boolean => !file || e.files.some((f) => f.path === file);

export const filterEntries = (entries: Entry[], file?: string): Entry[] => (file ? entries.filter((e) => touches(e, file)) : entries);

export const visibleFiles = (e: Entry, file?: string): FileChange[] => (file ? e.files.filter((f) => f.path === file) : e.files);

export function shortPath(path: string, home: string): string {
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path;
}

export const fileLabel = (f: { path: string; keyPath?: string[] }, home: string): string =>
  f.keyPath ? `${shortPath(f.path, home)} · ${f.keyPath.join(".")}` : shortPath(f.path, home);

export const sourceLabel = (e: Entry): string => (e.source === "baseline" && e.note ? "Started tracking" : SOURCE_LABEL[e.source]);
