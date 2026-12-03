<script lang="ts">
  import { onMount } from "svelte";
  import { app } from "../lib/state.svelte";
  import { fileLabel } from "../lib/views/timeline";
  import type { RestoreChange, RestorePlan, Scope } from "../lib/history/restore";
  import DiffView from "./DiffView.svelte";

  let { entryId, scope, title, undo = false, onclose }: { entryId: string; scope: Scope; undo?: boolean; title: string; onclose: () => void } = $props();

  type Shown = { change: RestoreChange; before: string; after: string };
  let plan = $state.raw<RestorePlan | null>(null);
  let shown = $state.raw<Shown[]>([]);
  let loadError = $state("");
  let failure = $state("");
  let running = $state(false);
  let el: HTMLElement;

  async function load() {
    loadError = "";
    plan = null;
    shown = [];
    try {
      const p = await (undo ? app.planUndo(entryId) : app.planRestore(entryId, scope));
      const rows: Shown[] = [];
      for (const change of p.changes)
        rows.push({
          change,
          before: (await app.currentText(change)) ?? "",
          after: change.target === null ? "" : await app.store.get(change.target),
        });
      plan = p;
      shown = rows;
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }

  onMount(() => {
    void load();
    el.scrollIntoView?.({ block: "nearest" });
    el.focus();
  });

  const secret = $derived(shown.some((s) => s.change.touchesSecret));
  const what = (c: RestoreChange) => (c.target === null ? (c.keyPath ? "Value will be removed" : "File will be moved to the trash") : c.current === null ? "Will be created" : "Will change");

  async function restore() {
    if (!plan || running) return;
    running = true;
    failure = "";
    try {
      const r = await app.restore(plan);
      if (r.ok) return onclose();
      failure = r.message;
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    await load();
    running = false;
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && !running && onclose()} />

<div class="dialog" role="dialog" aria-label={title} tabindex="-1" bind:this={el}>
  <h2>{title}</h2>
  {#if loadError}
    <p class="err">{loadError}</p>
  {:else if !plan}
    <p class="muted">Working out what would change…</p>
  {:else if !plan.changes.length}
    <p>Already at this state</p>
  {/if}
  {#if plan?.changes.length}
    {#if secret}<p class="warn">This restores an older secret. It may have been rotated.</p>{/if}
    {#if undo && plan.later}<p class="warn">Later changes to these files are also reverted.</p>{/if}
    {#each shown as s}
      <div class="change">
        <p class="label"><code>{fileLabel(s.change, app.host.home)}</code> <span class="muted">{what(s.change)}</span></p>
        <DiffView before={s.before} after={s.after} />
      </div>
    {/each}
  {/if}
  {#each [["not tracked then", "Not tracked at that time (left as is)"], ["no longer tracked", "No longer tracked (left as is)"]] as [reason, label]}
    {@const xs = plan?.skipped.filter((x) => x.reason === reason) ?? []}
    {#if xs.length}
      <div class="skipped">
        <p class="muted">{label}</p>
        <ul>{#each xs as x}<li><code>{fileLabel(x, app.host.home)}</code></li>{/each}</ul>
      </div>
    {/if}
  {/each}
  {#if failure}<p class="err" role="alert">{failure}</p>{/if}
  <div class="row">
    {#if plan?.changes.length && !loadError}
      <button class="primary" onclick={restore} disabled={running}>{running ? "Restoring…" : "Restore"}</button>
    {/if}
    <button onclick={onclose} disabled={running}>{plan && !plan.changes.length ? "Close" : "Cancel"}</button>
  </div>
</div>

<style>
  .dialog {
    margin: 0 0 1rem;
    padding: 0.75rem 1rem 1rem;
    border: 1px solid var(--accent);
    border-radius: 8px;
    background: var(--panel);
    outline: none;
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }
  .change {
    margin-bottom: 0.75rem;
  }
  .label {
    margin: 0 0 0.25rem;
    word-break: break-all;
  }
  code {
    font: 12px ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .muted {
    color: var(--muted);
  }
  .err {
    color: var(--err);
  }
  .warn {
    margin: 0 0 0.75rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--warn);
    border-radius: 6px;
    color: var(--warn);
  }
  .skipped p {
    margin: 0.25rem 0;
  }
  .skipped ul {
    margin: 0 0 0.75rem;
    padding-left: 1.25rem;
  }
  .row {
    display: flex;
    gap: 0.5rem;
  }
</style>
