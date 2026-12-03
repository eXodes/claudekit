<script lang="ts">
  import { sha256 } from "../lib/history/hash";
  import { getAt, parseJson } from "../lib/json/keypath";
  import { app, validateText } from "../lib/state.svelte";
  import { isSettingsFile, settingWarnings } from "../lib/schema/settings";
  import type { Item } from "../lib/scan/model";
  import DiffView from "./DiffView.svelte";

  let { item, onclose }: { item: Item; onclose: () => void } = $props();

  const keyed = $derived(!!item.keyPath);
  const pretty = (v: unknown) => JSON.stringify(v, null, 2) ?? "";

  let original = $state("");
  let text = $state("");
  let baseHash = $state<string | null>(null);
  let baseValue = $state<unknown>(undefined);
  let loaded = $state(false);
  let saving = $state(false);
  let showDiff = $state(false);
  let failure = $state("");
  let conflict = $state<{ current: string | null; value?: unknown } | null>(null);

  async function load(current?: string | null) {
    failure = "";
    conflict = null;
    if (item.keyPath) {
      const raw = current === undefined ? await app.host.read(item.file) : current;
      const p = raw === null ? null : parseJson(raw);
      baseValue = p?.ok ? getAt(p.value, item.keyPath) : current === undefined ? item.value : undefined;
      original = text = pretty(baseValue);
    } else {
      const raw = current === undefined ? await app.host.read(item.file) : current;
      baseHash = raw === null ? null : await sha256(raw);
      original = text = raw ?? "";
    }
    loaded = true;
  }

  // Home remounts the editor per item id; refreshes hand in a new item object and must not reload the text.
  load().catch((e) => (failure = `Could not read ${item.file}: ${e instanceof Error ? e.message : e}`));

  const error = $derived.by(() => {
    if (keyed || item.file.endsWith(".json")) {
      const p = parseJson(text);
      return p.ok ? null : `Invalid JSON: ${p.error}`;
    }
    return validateText(item.file, text);
  });

  const warnings = $derived.by(() => {
    if (error || !isSettingsFile(item.file)) return [];
    const p = parseJson(text);
    return p.ok ? settingWarnings(item.keyPath ?? [], p.value) : [];
  });

  async function save() {
    saving = true;
    failure = "";
    let r;
    try {
      r = keyed ? await app.saveKey(item, JSON.parse(text), baseValue) : await app.saveText(item.file, text, baseHash);
    } catch (e) {
      failure = `Save failed: ${e instanceof Error ? e.message : e}`;
      return;
    } finally {
      saving = false;
    }
    if (r.ok) return onclose();
    if (r.reason === "conflict") {
      const cur = r.current ?? null;
      if (keyed && cur !== null) {
        const p = parseJson(cur);
        conflict = { current: cur, value: p.ok ? getAt(p.value, item.keyPath!) : undefined };
      } else conflict = { current: cur };
    } else failure = r.message;
  }

  const conflictText = $derived(conflict ? (keyed ? pretty(conflict.value) : (conflict.current ?? "")) : "");
</script>

<section>
  <header>
    <h2>Edit {item.name}</h2>
    <code>{item.file}{#if item.keyPath}{" · "}{item.keyPath.join(".")}{/if}</code>
  </header>

  {#if conflict}
    <div class="conflict">
      <p>This changed on disk since you opened it. The current content is shown below with your edits as changes.</p>
      <DiffView before={conflictText} after={text} />
      <div class="row">
        <button onclick={() => load(conflict!.current)}>Reload</button>
        <button onclick={() => (conflict = null)}>Keep editing</button>
      </div>
    </div>
  {/if}

  {#if loaded}
    <textarea bind:value={text} spellcheck="false" aria-invalid={!!error}></textarea>
    <p class="status" class:bad={!!error}>{error ?? (text === original ? "No changes" : "Valid")}</p>
    {#each warnings as w}<p class="status warn">{w}</p>{/each}
    {#if showDiff && text !== original}<DiffView before={original} after={text} />{/if}
  {/if}
  {#if failure}<p class="status bad">{failure}</p>{/if}

  <div class="row">
    <button class="primary" onclick={save} disabled={!loaded || saving || !!error || text === original || !!conflict}>Save</button>
    <button onclick={() => (showDiff = !showDiff)} disabled={text === original}>{showDiff ? "Hide changes" : "Show changes"}</button>
    <button onclick={onclose}>Cancel</button>
  </div>
</section>

<style>
  section {
    padding: 0 1.5rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
  }
  h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  code {
    color: var(--muted);
    font-size: 12px;
    word-break: break-all;
  }
  textarea {
    min-height: 22rem;
    resize: vertical;
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
    tab-size: 2;
  }
  textarea[aria-invalid="true"] {
    border-color: var(--err);
  }
  .status {
    margin: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .status.warn {
    color: var(--warn);
  }
  .status.bad {
    color: var(--err);
  }
  .row {
    display: flex;
    gap: 0.4rem;
  }
  .conflict {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 1px solid var(--warn);
    border-radius: 8px;
  }
  .conflict p {
    margin: 0;
  }
</style>
