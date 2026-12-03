import { getAt } from "../json/keypath";
import type { Ctx } from "../write";

export type Scope = Pick<Ctx, "tracks" | "keyedUnits">;
const sameKey = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);
export const stillTracked = (scope: Scope, u: { path: string; keyPath?: string[] }) =>
  (scope.tracks?.(u.path) ?? true) && (u.keyPath ? !!scope.keyedUnits?.(u.path)?.some((k) => sameKey(k, u.keyPath!)) : !scope.keyedUnits?.(u.path));

export const unitContent = (parsed: unknown, keyPath: string[]): string | null => {
  const v = getAt(parsed, keyPath);
  return v === undefined ? null : JSON.stringify(v, null, 2);
};
