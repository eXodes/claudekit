<script lang="ts">
  import { sha256 } from "../lib/history/hash";
  import { getAt, parseJson } from "../lib/json/keypath";
  import { app } from "../lib/state.svelte";
  import { href } from "../lib/router.svelte";
  import type { Proposal } from "../lib/claude/tools";
  import DiffView from "./DiffView.svelte";

  let { proposal: p, prompt }: { proposal: Proposal; prompt: string } = $props();

  type Status = "open" | "applying" | "applied" | "discarded" | "conflict";
  let status = $state<Status>("open");
  let failure = $state("");
  let current = $state("");

  const item = $derived(app.items.find((i) => i.id === p.itemId));
  const where = $derived(app.host?.home ? p.file.replace(app.host.home, "~") : p.file);
  const pretty = (v: unknown) => (v === undefined ? "" : JSON.stringify(v, null, 2));
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  async function apply() {
    status = "applying";
    failure = "";
    try {
      const r = p.keyPath
        ? await app.writeKey(p.file, p.keyPath, $state.snapshot(p.value), $state.snapshot(p.base), "claude", prompt)
        : await app.writeFile(p.file, p.after, await sha256(p.before), "claude", prompt);
      if (r.ok) return void (status = "applied");
      if (r.reason !== "conflict") {
        failure = r.message;
        return void (status = "open");
      }
      const parsed = p.keyPath && r.current !== undefined ? parseJson(r.current) : null;
      current = p.keyPath ? (parsed?.ok ? pretty(getAt(parsed.value, p.keyPath)) : "") : (r.current ?? "");
      status = "conflict";
    } catch (e) {
      failure = `Apply failed: ${msg(e)}`;
      status = "open";
    }
  }
</script>

<article class:done={status === "applied" || status === "discarded"}>
  <header class="head">
    <div>
      <strong>{item ? `Change ${item.name}` : `Set ${p.keyPath?.join(".") ?? "file"}`}</strong>
      <code>{where}{#if p.keyPath}{" · "}{p.keyPath.join(".")}{/if}</code>
    </div>
    {#if item}<a href={href("home", item.id)}>Open</a>{/if}
  </header>
  {#if p.reason}<p class="reason">{p.reason}</p>{/if}

  {#if status === "applied"}
    <p class="callout ok">Applied. It is in the Timeline as a Claude change.</p>
  {:else if status === "discarded"}
    <p class="muted">Discarded.</p>
  {:else if status === "conflict"}
    <p class="callout warn">This changed on disk after Claude read it. The current content is shown with the proposal as changes. Ask again to get a fresh proposal.</p>
    <DiffView before={current} after={p.after} />
    <div class="row"><button onclick={() => (status = "discarded")}>Discard</button></div>
  {:else}
    {#if p.keepsSecrets}<p class="callout warn">This change keeps your existing secrets and sends them to the new target.</p>{/if}
    <DiffView before={p.before} after={p.after} />
    {#if failure}<p class="callout err">{failure}</p>{/if}
    <div class="row">
      <button class="primary" onclick={apply} disabled={status === "applying"}>Apply</button>
      <button onclick={() => (status = "discarded")} disabled={status === "applying"}>Discard</button>
    </div>
  {/if}
</article>

<style>
  article {
    display: grid;
    gap: var(--s2);
    padding: var(--s3);
    border-radius: var(--r-md);
    background: var(--panel);
    box-shadow: var(--shadow-1);
  }
  article.done {
    opacity: 0.75;
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: var(--s4);
  }
  .head div {
    display: grid;
    min-width: 0;
  }
  code {
    color: var(--text-2);
    font-size: var(--t-sm);
    word-break: break-all;
  }
  a {
    color: var(--link);
  }
  p {
    margin: 0;
  }
  .reason {
    white-space: pre-wrap;
  }
  .row {
    display: flex;
    gap: var(--s2);
  }
</style>
