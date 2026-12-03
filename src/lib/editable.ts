import type { Item } from "./scan/model";

const EDITABLE = new Set<Item["kind"]>(["setting", "hook", "memory", "agent", "command"]);
export const canEdit = (i: Item) => EDITABLE.has(i.kind) && !i.readonly && !i.disabled && !i.fromPlugin;
