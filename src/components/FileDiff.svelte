<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { fileLabel } from "../lib/views/timeline";
  import type { FileChange } from "../lib/history/store";
  import DiffView from "./DiffView.svelte";

  let { file, open = false, onrestore }: { file: FileChange; open?: boolean; onrestore: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let shown = $state(open);
  let texts = $state.raw<{ before: string; after: string } | null>(null);
  let error = $state("");

  const blob = async (h: string | null) => (h === null ? "" : app.store.get(h));

  $effect(() => {
    if (!shown || texts || error) return;
    Promise.all([blob(file.before), blob(file.after)]).then(
      ([before, after]) => (texts = { before, after }),
      () => (error = "This version is no longer stored."),
    );
  });

  const kind = $derived(file.before === null ? "Created" : file.after === null ? "Removed" : "Changed");
</script>

<div class="file">
  <div class="head">
    <button class="toggle" aria-expanded={shown} onclick={() => (shown = !shown)}>
      <span class="chev">{shown ? "▾" : "▸"}</span>
      <code title={file.path}>{fileLabel(file, app.host.home)}</code>
      <span class="kind">{kind}</span>
    </button>
    <button onclick={onrestore}>Restore file</button>
  </div>
  {#if shown}
    {#if error}<p class="err">{error}</p>
    {:else if texts}<DiffView before={texts.before} after={texts.after} />
    {:else}<p class="muted">Loading…</p>{/if}
  {/if}
</div>

<style>
  .file {
    margin-top: 0.5rem;
  }
  .head {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
  }
  .toggle {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
    text-align: left;
    border-color: transparent;
    background: none;
    padding-left: 0;
  }
  code {
    font: 12px ui-monospace, SFMono-Regular, Menlo, monospace;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .kind,
  .muted {
    color: var(--muted);
  }
  .err {
    color: var(--err);
    margin: 0.3rem 0 0;
  }
</style>
