import { getAt } from "../json/keypath";

export const unitContent = (parsed: unknown, keyPath: string[]): string | null => {
  const v = getAt(parsed, keyPath);
  return v === undefined ? null : JSON.stringify(v, null, 2);
};
