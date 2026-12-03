<script lang="ts">
  import type { Finding } from "../lib/checks";
  import type { Item, Kind } from "../lib/scan/model";
  import { href } from "../lib/router.svelte";

  let { items, findings, missing, selected }: { items: Item[]; findings: Finding[]; missing: string[]; selected?: string } = $props();

  const KINDS: [Kind, string][] = [
    ["setting", "Settings"],
    ["hook", "Hooks"],
    ["mcp", "MCP servers"],
    ["plugin", "Plugins"],
    ["agent", "Agents"],
    ["skill", "Skills"],
    ["command", "Commands"],
    ["memory", "CLAUDE.md"],
    ["extension", "Extensions"],
  ];
  type Group = { label: string; items: Item[] };
  type Section = { label: string; note?: string; groups: Group[] };

  const byKind = (list: Item[]): Group[] =>
    KINDS.map(([k, label]) => ({ label, items: list.filter((i) => i.kind === k) })).filter((g) => g.items.length);
  const dupes = (g: Group) => new Set(g.items.map((i) => i.name).filter((n, x, a) => a.indexOf(n) !== x));
  const name = (p: string) => p.slice(p.lastIndexOf("/") + 1);

  const sections = $derived.by(() => {
    const out: Section[] = [];
    const add = (label: string, list: Item[], note?: string) => (list.length || note) && out.push({ label, note, groups: byKind(list) });
    for (const [layer, label] of [["desktop", "Desktop"], ["global", "Global"], ["managed", "Managed"], ["plugin", "Plugins"]] as const)
      add(label, items.filter((i) => i.layer === layer));
    const projects = [...new Set(items.flatMap((i) => (i.project ? [i.project] : [])).concat(missing))];
    for (const p of projects) add(name(p), items.filter((i) => i.project === p), missing.includes(p) ? "Missing" : undefined);
    return out;
  });

  const severity = $derived.by(() => {
    const m = new Map<string, Finding["severity"]>();
    const rank = { error: 3, warning: 2, info: 1 };
    for (const f of findings) if (rank[f.severity] > rank[m.get(f.itemId) ?? "info"] || !m.has(f.itemId)) m.set(f.itemId, f.severity);
    return m;
  });

  const detail = (i: Item, dup: Set<string>) =>
    [dup.has(i.name) ? name(i.file) : "", i.layer === "project-local" ? "local" : "", i.fromPlugin ?? "", i.disabled ? "disabled" : "", i.error ? "error" : ""]
      .filter(Boolean)
      .join(" · ");
</script>

<div class="tree">
  {#each sections as s (s.label)}
    <details open>
      <summary>{s.label}{#if s.note}<span class="note">{s.note}</span>{/if}</summary>
      {#each s.groups as g (g.label)}
        {@const dup = dupes(g)}
        <details open class="group">
          <summary>{g.label} <span class="n">{g.items.length}</span></summary>
          <ul>
            {#each g.items as i (i.id)}
              <li>
                <a href={href("home", i.id)} class:sel={i.id === selected} class:off={i.disabled} title={i.file}>
                  <span class="name">{i.name}</span>
                  {#if detail(i, dup)}<span class="detail">{detail(i, dup)}</span>{/if}
                  {#if severity.get(i.id)}<span class="dot {severity.get(i.id)}" aria-label={severity.get(i.id)}></span>{/if}
                </a>
              </li>
            {/each}
          </ul>
        </details>
      {/each}
    </details>
  {:else}
    <p class="empty">No config found.</p>
  {/each}
</div>

<style>
  .tree {
    padding: 0 0.5rem 1rem;
  }
  summary {
    cursor: default;
    padding: 0.25rem 0.25rem;
    font-weight: 600;
    list-style-position: inside;
  }
  .group summary {
    font-weight: 500;
    color: var(--muted);
    padding-left: 0.75rem;
  }
  .n {
    font-weight: 400;
    font-size: 11px;
  }
  .note {
    margin-left: 0.5rem;
    font-size: 11px;
    font-weight: 500;
    color: var(--warn);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0 0 0.25rem;
  }
  a {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.15rem 0.5rem 0.15rem 1.9rem;
    border-radius: 5px;
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
  }
  a:hover {
    background: var(--hover);
  }
  a.sel {
    background: var(--sel);
  }
  a.off .name {
    color: var(--muted);
    text-decoration: line-through;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .detail {
    font-size: 11px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    margin-left: auto;
    background: var(--muted);
  }
  .dot.error {
    background: var(--err);
  }
  .dot.warning {
    background: var(--warn);
  }
  .empty {
    color: var(--muted);
    padding: 0.5rem;
  }
</style>
