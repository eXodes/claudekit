<script lang="ts">
  import { availableActions, type Action } from "../lib/actions";
  import { app, canEdit } from "../lib/state.svelte";
  import { href } from "../lib/router.svelte";
  import { effective, type Column } from "../lib/views/effective";
  import type { Item } from "../lib/scan/model";
  import { ENV_NAMES, settingMeta } from "../lib/schema/settings";

  let { item, onedit }: { item: Item; onedit: () => void } = $props();

  const COLS: Column[] = ["desktop", "global", "project-shared", "project-local"];
  const LAYER: Record<string, string> = {
    desktop: "Desktop",
    global: "Global",
    "project-shared": "Project (shared)",
    "project-local": "Project (local)",
    managed: "Managed",
    plugin: "Plugin",
  };
  const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

  const overrides = $derived.by(() => {
    const col = COLS.find((c) => c === item.layer);
    if (!col) return [];
    return (item.project ? [item.project] : app.prefs.projects).flatMap((p) => {
      const row = effective(app.items, p).find((r) => r.cells[col]?.itemId === item.id);
      if (!row?.winner || row.winner === col) return [];
      return [{ project: p, layer: row.winner, itemId: row.cells[row.winner]!.itemId }];
    });
  });
  const meta = $derived(item.kind === "setting" && item.layer !== "desktop" ? settingMeta(item.name) : undefined);
  const customEnv = $derived(
    item.kind === "setting" && item.name === "env" && item.value && typeof item.value === "object" ? Object.keys(item.value).filter((k) => !ENV_NAMES.has(k)) : [],
  );
  const findings = $derived(app.findings.filter((f) => f.itemId === item.id));
  const actions = $derived(availableActions(item));
  const editable = $derived(canEdit(item));
  const doc = $derived(
    item.value && typeof item.value === "object" && "body" in item.value && "frontmatter" in item.value
      ? (item.value as { frontmatter: Record<string, unknown>; body: string })
      : null,
  );
  const show = (v: unknown) => (typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? "undefined"));

  let pending = $state<Action | null>(null);
  let input = $state({ name: "", json: "" });
  let busy = $state(false);


  const needsInput = (a: Action) => a === "add";
  const needsConfirm = (a: Action) => a === "remove";

  async function run(a: Action) {
    if ((needsInput(a) || needsConfirm(a)) && pending !== a) {
      pending = a;
      app.notice = null;
      return;
    }
    busy = true;
    let r;
    try {
      r = await app.act(item, a, needsInput(a) ? { name: input.name, ...(item.kind === "mcp" ? { json: input.json } : {}) } : undefined);
    } catch (e) {
      app.notice = { ok: false, text: e instanceof Error ? e.message : String(e) };
      return;
    } finally {
      busy = false;
    }
    if (r.ok || !needsInput(a)) pending = null;
    if (r.ok && needsInput(a)) input = { name: "", json: "" };
    app.notice = r.ok ? { ok: true, text: r.message ?? `${a[0].toUpperCase() + a.slice(1)} done.` } : { ok: false, text: r.message };
  }
</script>

<article>
  <header>
    <h2>{item.name}</h2>
    <p class="meta">{LAYER[item.layer] ?? item.layer} · {item.kind}{#if item.disabled} · disabled{/if}</p>
    {#if meta?.description}<p class="desc">{#if meta.deprecated}<b>Deprecated.</b> {/if}{meta.description}</p>{/if}
  </header>

  <dl>
    <dt>File</dt>
    <dd><code>{item.file}</code></dd>
    {#if item.keyPath}
      <dt>Key</dt>
      <dd><code>{item.keyPath.join(".")}</code></dd>
    {/if}
    {#if item.project}
      <dt>Project</dt>
      <dd>{item.project}</dd>
    {/if}
    {#if customEnv.length}
      <dt>Custom variables</dt>
      <dd>{customEnv.join(", ")}</dd>
    {/if}
    {#if item.fromPlugin}
      <dt>Provided by</dt>
      <dd>Plugin {item.fromPlugin}</dd>
    {/if}
    {#if overrides.length}
      <dt>Overridden by</dt>
      <dd>
        {#each overrides as o}
          <a href={href("home", o.itemId)}>{LAYER[o.layer]} in {base(o.project)}</a><br />
        {/each}
      </dd>
    {/if}
  </dl>

  {#if item.error}<p class="msg err">{item.error}</p>{/if}
  {#if item.kind === "mcp-state" && (item.value as { locked?: string }).locked}<p class="msg">{(item.value as { locked: string }).locked}</p>{/if}
  {#each findings as f}
    <p class="msg {f.severity}"><b>{f.check}</b> {f.message}</p>
  {/each}

  <div class="actions">
    {#if editable}<button onclick={onedit}>Edit</button>{/if}
    {#each actions as a}
      <button onclick={() => run(a)} disabled={busy} class:danger={a === "remove"}>
        {pending === a && needsConfirm(a) ? `Confirm remove ${item.name}` : a[0].toUpperCase() + a.slice(1)}
      </button>
    {/each}
    <a class="button" href={href("timeline", item.file)}>History</a>
    <a class="button" href={href("ask", item.id)}>Ask Claude</a>
  </div>

  {#if pending === "add"}
    <form class="add" onsubmit={(e) => (e.preventDefault(), run("add"))}>
      <input placeholder={item.kind === "plugin" ? "name@marketplace" : "Server name"} bind:value={input.name} />
      {#if item.kind === "mcp"}
        <textarea rows="4" placeholder={'{"command": "npx", "args": []}'} bind:value={input.json} spellcheck="false"></textarea>
      {/if}
      <div>
        <button type="submit" disabled={busy || !input.name.trim()}>Add</button>
        <button type="button" onclick={() => (pending = null)}>Cancel</button>
      </div>
    </form>
  {/if}
  {#if app.notice}<p class="msg {app.notice.ok ? 'ok' : 'err'}" role="status">{app.notice.text}</p>{/if}

  <h3>Value</h3>
  {#if doc}
    {#if Object.keys(doc.frontmatter).length}<pre>{show(doc.frontmatter)}</pre>{/if}
    <pre>{doc.body}</pre>
  {:else}
    <pre>{show(item.value)}</pre>
  {/if}
  {#each item.sources ?? [] as src (src.file)}
    <h3>Extension settings</h3>
    <p class="src"><code>{src.file}</code></p>
    <pre>{show(src.value)}</pre>
  {/each}
</article>

<style>
  article {
    padding: 0 1.5rem 2rem;
  }
  h2 {
    margin: 0;
    font-size: 1.2rem;
    word-break: break-all;
  }
  h3 {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin: 1.25rem 0 0.4rem;
  }
  .meta {
    margin: 0.1rem 0 0.75rem;
    color: var(--muted);
  }
  .src {
    margin: 0 0 0.4rem;
    color: var(--muted);
    font-size: 12px;
    word-break: break-all;
  }
  .desc {
    margin: -0.4rem 0 0.75rem;
  }
  dl {
    display: grid;
    grid-template-columns: 7rem 1fr;
    gap: 0.3rem 0.75rem;
    margin: 0;
  }
  dt {
    color: var(--muted);
  }
  dd a {
    color: var(--accent);
  }
  dd {
    margin: 0;
    word-break: break-all;
  }
  .msg {
    margin: 0.5rem 0 0;
    padding: 0.4rem 0.6rem;
    border-radius: 6px;
    border: 1px solid var(--line);
  }
  .msg.err,
  .msg.error {
    border-color: var(--err);
    color: var(--err);
  }
  .msg.warning {
    border-color: var(--warn);
    color: var(--warn);
  }
  .msg.ok {
    color: var(--muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 1rem;
  }
  .add {
    display: grid;
    gap: 0.4rem;
    margin-top: 0.75rem;
    max-width: 32rem;
  }
  pre {
    margin: 0 0 0.5rem;
    padding: 0.6rem 0.75rem;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 28rem;
    overflow: auto;
  }
</style>
