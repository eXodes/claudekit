<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href, route } from "../lib/router.svelte";
  import type { Entry } from "../lib/history/store";
  import type { Scope } from "../lib/history/restore";
  import { filterEntries, relativeTime, shortPath, sourceLabel, visibleFiles } from "../lib/views/timeline";
  import FileDiff from "../components/FileDiff.svelte";
  import RestoreDialog from "../components/RestoreDialog.svelte";
  import Icon from "../components/Icon.svelte";

  const PAGE = 50;

  let entries = $state.raw<Entry[]>([]);
  let loaded = $state(false);
  let error = $state("");
  let now = $state(Date.now());
  let limit = $state(PAGE);
  let open = $state<Record<string, boolean>>({});
  let restoring = $state<{ entryId: string; scope: Scope; title: string; undo?: boolean } | null>(null);

  const file = $derived(route.param);
  const shown = $derived(filterEntries(entries, file));
  const home = $derived(app.host.home);

  async function reload() {
    try {
      const next = await app.store.entries();
      if (next.length !== entries.length || next[0]?.id !== entries[0]?.id) entries = next;
      error = "";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    now = Date.now();
    loaded = true;
  }

  // Every refresh and drift tick reassigns items, so this also picks up new entries.
  $effect(() => {
    void app.items;
    void reload();
  });

  $effect(() => {
    void route.param;
    limit = PAGE;
  });

  const entryTitle = (e: Entry) => `Restore everything to ${new Date(e.ts).toLocaleString()}`;
</script>

<div class="page">
  <header class="page-head"><h1>Timeline</h1></header>
  {#if file}
    <p class="filter">
      Changes to <code title={file}>{shortPath(file, home)}</code> · <a href={href("timeline")}>Show all</a>
    </p>
  {/if}

  {#if restoring}
    {#key restoring}
      <RestoreDialog {...restoring} onclose={() => ((restoring = null), void reload())} />
    {/key}
  {/if}

  {#if error}<p class="callout err">{error}</p>{/if}
  {#if !loaded}
    <p class="muted">Loading history…</p>
  {:else if !shown.length}
    <p class="muted">{file ? "No recorded changes to this file." : "No history yet."}</p>
  {/if}

  {#each shown.slice(0, limit) as e (e.id)}
    {@const files = visibleFiles(e, file)}
    <article class="entry">
      <button class="summary" aria-expanded={!!open[e.id]} onclick={() => (open[e.id] = !open[e.id])}>
        <span class="chev"><Icon name="chevron" /></span>
        <span class="badge {e.source === 'drift' ? 'warn' : ''}">{sourceLabel(e)}</span>
        <time datetime={new Date(e.ts).toISOString()} title={new Date(e.ts).toLocaleString()}>{relativeTime(e.ts, now)}</time>
        <span class="files">
          {files.length === 1 ? shortPath(files[0].path, home) : `${files.length} files`}
        </span>
      </button>
      {#if e.note}<p class="note">{e.note}</p>{/if}
      {#if e.prompt}<p class="note prompt">{e.prompt}</p>{/if}
      {#if open[e.id]}
        <div class="body">
          {#each files as f (`${f.path}#${f.keyPath?.join(".") ?? ""}`)}
            <FileDiff
              file={f}
              open={files.length <= 3}
              onrestore={() => (restoring = { entryId: e.id, scope: { path: f.path, ...(f.keyPath ? { keyPath: f.keyPath } : {}) }, title: "Restore file" })}
            />
          {/each}
          <div class="all">
            <button onclick={() => (restoring = { entryId: e.id, scope: "all", title: entryTitle(e) })}>Restore to here</button>
            {#if e.source !== "baseline"}
              <button onclick={() => (restoring = { entryId: e.id, scope: "all", title: "Undo this change", undo: true })}>Undo this change</button>
            {/if}
          </div>
        </div>
      {/if}
    </article>
  {/each}

  {#if shown.length > limit}
    <button class="more" onclick={() => (limit += PAGE)}>Show more</button>
  {/if}
</div>

<style>
  .filter {
    margin: 0 0 var(--s3);
    color: var(--text-2);
  }
  .filter a {
    color: var(--link);
  }
  .callout {
    margin-bottom: var(--s3);
  }
  code {
    font-size: var(--t-sm);
  }
  .entry {
    border-radius: var(--r-md);
    background: var(--panel);
    margin-bottom: var(--s2);
    padding: var(--s1) var(--s3);
  }
  .entry:hover {
    box-shadow: var(--shadow-1);
  }
  .summary {
    width: 100%;
    display: flex;
    gap: var(--s2);
    align-items: center;
    text-align: left;
    border-color: transparent;
    background: none;
    padding: var(--s1) 0;
  }
  .summary:hover:not(:disabled) {
    background: var(--hover);
  }
  .chev {
    display: flex;
    color: var(--text-3);
    transition: transform 0.1s;
  }
  [aria-expanded="true"] .chev {
    transform: rotate(90deg);
  }
  time,
  .files {
    color: var(--text-2);
  }
  .files {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .note {
    margin: 0 0 var(--s1) var(--s5);
    color: var(--text-2);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .body {
    padding: 0 0 var(--s2) var(--s5);
  }
  .all {
    display: flex;
    gap: var(--s2);
    margin-top: var(--s3);
  }
</style>
