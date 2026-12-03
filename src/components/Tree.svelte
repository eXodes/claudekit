<script lang="ts">
  import type { Finding } from "../lib/checks";
  import type { Item } from "../lib/scan/model";
  import { baseName as name, treeSections, type Group } from "../lib/views/tree";
  import { href } from "../lib/router.svelte";

  let { items, findings, projects, missing, selected }: { items: Item[]; findings: Finding[]; projects: string[]; missing: string[]; selected?: string } =
    $props();

  const dupes = (g: Group) => new Set(g.items.map((i) => i.name).filter((n, x, a) => a.indexOf(n) !== x));
  const sections = $derived(treeSections(items, projects, missing));

  const severity = $derived.by(() => {
    const m = new Map<string, Finding["severity"]>();
    const rank = { error: 3, warning: 2, info: 1 };
    for (const f of findings) if (rank[f.severity] > rank[m.get(f.itemId) ?? "info"] || !m.has(f.itemId)) m.set(f.itemId, f.severity);
    return m;
  });

  const detail = (i: Item, dup: Set<string>) =>
    [i.detail ?? (dup.has(i.name) ? name(i.file) : ""), i.layer === "project-local" && i.kind !== "mcp-state" ? "local" : "", i.fromPlugin ?? "", i.disabled ? "disabled" : "", i.error ? "error" : ""]
      .filter(Boolean)
      .join(" · ");
</script>

<div class="tree">
  {#each sections as s (s.key)}
    <details open>
      <summary>{s.label}{#if s.note}<span class="note">{s.note}</span>{/if}</summary>
      {#if !s.groups.length}<p class="none">No config files</p>{/if}
      {#each s.groups as g (g.label)}
        {@const dup = dupes(g)}
        <details open class="group">
          <summary>{g.label} <span class="n faint">{g.items.length}</span></summary>
          <ul>
            {#each g.items as i (i.id)}
              <li>
                <a href={href("home", i.id)} class:sel={i.id === selected} class:off={i.disabled} title={i.file}>
                  <span class="name">{i.name}</span>
                  {#if detail(i, dup)}<span class="detail">{detail(i, dup)}</span>{/if}
                  {#if severity.get(i.id)}<span class="dot {severity.get(i.id)}" role="img" aria-label={severity.get(i.id)}></span>{/if}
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
    padding: 0 var(--s2) var(--s4);
  }
  summary {
    cursor: default;
    padding: var(--s1);
    font-size: var(--t-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-2);
    list-style-position: inside;
  }
  .group summary {
    display: flex;
    align-items: center;
    gap: var(--s1);
    padding-left: var(--s3);
    font-size: var(--t-md);
    font-weight: 500;
    text-transform: none;
    letter-spacing: normal;
    list-style: none;
  }
  /* flex needs a drawn marker: the native one vanishes in Chromium and misplaces in WebKit */
  .group summary::-webkit-details-marker {
    display: none;
  }
  .group summary::before {
    content: "\25B8" / "";
    font-size: var(--t-xs);
  }
  .group[open] > summary::before {
    content: "\25BE" / "";
  }
  .n {
    margin-left: auto;
    font-weight: 400;
    font-size: var(--t-xs);
  }
  .note {
    margin-left: var(--s2);
    font-weight: 500;
    text-transform: none;
    letter-spacing: normal;
    color: var(--warn);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0 0 var(--s1);
  }
  a {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 28px;
    box-sizing: border-box;
    padding: 0 var(--s2) 0 var(--s6);
    border-radius: var(--r-sm);
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
  }
  a:hover {
    background: var(--hover);
  }
  a.sel {
    background: var(--sel);
    color: var(--sel-text);
  }
  a.sel .detail {
    color: inherit;
  }
  a.off .name {
    color: var(--text-2);
    text-decoration: line-through;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .detail {
    font-size: var(--t-xs);
    color: var(--text-2);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  a .dot {
    margin-left: auto;
  }
  .none {
    margin: 0 0 var(--s1) var(--s6);
    color: var(--text-2);
  }
  .empty {
    color: var(--text-2);
    padding: var(--s2);
  }
</style>
