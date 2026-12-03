<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href, route } from "../lib/router.svelte";
  import type { Entry } from "../lib/history/store";
  import type { Scope } from "../lib/history/restore";
  import { filterEntries, relativeTime, shortPath, SOURCE_LABEL, visibleFiles } from "../lib/views/timeline";
  import FileDiff from "../components/FileDiff.svelte";
  import RestoreDialog from "../components/RestoreDialog.svelte";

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
  <h1>Timeline</h1>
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

  {#if error}<p class="err">{error}</p>{/if}
  {#if !loaded}
    <p class="muted">Loading history…</p>
  {:else if !shown.length}
    <p class="muted">{file ? "No recorded changes to this file." : "No history yet."}</p>
  {/if}

  {#each shown.slice(0, limit) as e (e.id)}
    {@const files = visibleFiles(e, file)}
    <article class="entry">
      <button class="summary" aria-expanded={!!open[e.id]} onclick={() => (open[e.id] = !open[e.id])}>
        <span class="chev">{open[e.id] ? "▾" : "▸"}</span>
        <span class="source {e.source}">{SOURCE_LABEL[e.source]}</span>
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
  .page {
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    padding: 0 1.5rem 2rem;
  }
  h1 {
    font-size: 1.25rem;
    margin: 0 0 0.5rem;
  }
  .filter,
  .muted {
    color: var(--muted);
  }
  .filter a {
    color: var(--accent);
  }
  .err {
    color: var(--err);
  }
  code {
    font: 12px ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .entry {
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
    margin-bottom: 0.5rem;
    padding: 0.35rem 0.75rem;
  }
  .summary {
    width: 100%;
    display: flex;
    gap: 0.6rem;
    align-items: baseline;
    text-align: left;
    border-color: transparent;
    background: none;
    padding: 0.2rem 0;
  }
  .source {
    font-weight: 600;
  }
  .source.drift {
    color: var(--warn);
  }
  time,
  .files {
    color: var(--muted);
  }
  .files {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .note {
    margin: 0.1rem 0 0.2rem 1.4rem;
    color: var(--muted);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .body {
    padding: 0 0 0.4rem 1.4rem;
  }
  .all {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
