import type { Host } from "../platform/host";
import type { Item } from "../scan/model";

export type Finding = { check: string; severity: "error" | "warning" | "info"; itemId: string; message: string };
export type Check = { id: string; run(items: Item[], host: Host): Promise<Finding[]> };

export const live = (items: Item[]): Item[] => items.filter((i) => !i.error);
export const isProject = (i: Item): boolean => i.layer === "project-shared" || i.layer === "project-local";
