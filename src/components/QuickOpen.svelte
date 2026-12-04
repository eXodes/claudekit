<script lang="ts">
  import { tick } from "svelte";
  import { app } from "../lib/state.svelte";
  import { go } from "../lib/router.svelte";
  import { PAGE_ICON, quickResults, type QuickResult } from "../lib/views/quickopen";
  import Icon from "./Icon.svelte";

  let dlg: HTMLDialogElement;
  let input: HTMLInputElement;
  let list: HTMLUListElement;
  let query = $state("");
  let sel = $state(0);
  const results = $derived(quickResults(app.items, query));
  const cur = $derived(Math.max(0, Math.min(sel, results.length - 1)));

  const mac = navigator.platform.startsWith("Mac");

  function onWindowKey(e: KeyboardEvent) {
    // Ctrl+K off macOS. Non-Latin layouts report another e.key, so fall back to the physical key.
    const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() === "k" : e.code === "KeyK";
    if (!(mac ? e.metaKey : e.ctrlKey) || !k || e.isComposing) return;
    e.preventDefault();
    if (e.repeat) return;
    if (dlg.open) return input.focus();
    query = "";
    sel = 0;
    dlg.showModal();
  }

  function open(r: QuickResult) {
    if (r.kind === "page") go(r.page);
    else go("home", r.id);
    dlg.close();
  }

  async function onKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      sel = Math.max(0, Math.min(cur + (e.key === "ArrowDown" ? 1 : -1), results.length - 1));
      await tick();
      list.children[cur]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && results[cur]) {
      e.preventDefault();
      open(results[cur]);
    }
  }
</script>

<svelte:window onkeydown={onWindowKey} />

<dialog bind:this={dlg} aria-label="Quick open" onkeydown={(e) => e.key === "Escape" && e.stopPropagation()}>
  <input
    bind:this={input}
    bind:value={query}
    oninput={() => (sel = 0)}
    onkeydown={onKey}
    aria-label="Quick open"
    placeholder="Jump to a page or item…"
    role="combobox"
    aria-expanded="true"
    aria-controls="quickopen-list"
    aria-activedescendant={results.length ? `quickopen-${cur}` : undefined}
    autocomplete="off"
    spellcheck="false"
    autofocus
  />
  <ul id="quickopen-list" role="listbox" aria-label="Results" bind:this={list}>
    {#each results as r, i (r.kind === "page" ? `p:${r.page}` : r.id)}
      <li id="quickopen-{i}" role="option" aria-selected={i === cur} tabindex="-1" onclick={() => open(r)} onkeydown={onKey} onmousemove={() => (sel = i)}>
        <Icon name={r.kind === "page" ? PAGE_ICON[r.page] : "search"} />
        <span class="label">{r.label}</span>
        {#if r.kind === "item"}<span class="faint detail">{r.detail}</span>{/if}
      </li>
    {:else}
      <li class="faint empty">No matches</li>
    {/each}
  </ul>
</dialog>

<style>
  dialog {
    width: min(560px, 90vw);
    margin-top: 15vh;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-md);
    background: var(--panel);
    color: var(--text);
    box-shadow: var(--shadow-1);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.25);
  }
  input {
    width: 100%;
    box-sizing: border-box;
    padding: var(--s3) var(--s4);
    border: 0;
    border-bottom: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: var(--t-lg);
    outline-offset: -2px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: var(--s1);
    max-height: 50vh;
    overflow-y: auto;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: var(--s2) var(--s3);
    border-radius: var(--r-sm);
    white-space: nowrap;
    cursor: default;
  }
  li[aria-selected="true"] {
    background: var(--sel);
    color: var(--sel-text);
  }
  li[aria-selected="true"] .detail {
    color: inherit;
  }
  .label {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .detail {
    flex: 1 1 40%;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--t-sm);
  }
  .empty {
    justify-content: center;
  }
</style>
