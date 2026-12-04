<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { fileLabel } from "../lib/views/timeline";
  import type { FileChange } from "../lib/history/store";
  import DiffView from "./DiffView.svelte";
  import Icon from "./Icon.svelte";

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
      <span class="chev"><Icon name="chevron" size={14} /></span>
      <code title={file.path}>{fileLabel(file, app.host.home)}</code>
      <span class="kind">{kind}</span>
    </button>
    <button onclick={onrestore}>Restore file</button>
  </div>
  {#if shown}
    {#if error}<p class="callout err">{error}</p>
    {:else if texts}<DiffView before={texts.before} after={texts.after} />
    {:else}<p class="muted">Loading…</p>{/if}
  {/if}
</div>

<style>
  .file {
    margin-top: var(--s2);
  }
  .head {
    display: flex;
    gap: var(--s2);
    align-items: center;
    justify-content: space-between;
  }
  .toggle {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: var(--s2);
    align-items: center;
    text-align: left;
    border-color: transparent;
    background: none;
    padding-left: 0;
  }
  .toggle:hover:not(:disabled) {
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
  code {
    font-size: var(--t-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .kind {
    color: var(--text-2);
  }
  .callout {
    margin-top: var(--s1);
  }
</style>
