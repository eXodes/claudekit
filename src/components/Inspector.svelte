<script lang="ts">
  import { availableActions, type Action } from "../lib/actions";
  import { app, canEdit } from "../lib/state.svelte";
  import { href } from "../lib/router.svelte";
  import { effective, type Column } from "../lib/views/effective";
  import type { Item } from "../lib/scan/model";
  import { ENV_NAMES, settingMeta } from "../lib/schema/settings";
  import Icon from "./Icon.svelte";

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
    <p class="meta">
      <span class="badge">{LAYER[item.layer] ?? item.layer}</span>
      <span class="badge">{item.kind}</span>
      {#if item.disabled}<span class="badge warn">disabled</span>{/if}
    </p>
    {#if meta?.description}<p class="desc">{#if meta.deprecated}<b>Deprecated.</b> {/if}{meta.description}</p>{/if}
  </header>

  {#if item.error}<p class="callout err">{item.error}</p>{/if}
  {#if item.kind === "mcp-state" && (item.value as { locked?: string }).locked}<p class="callout">{(item.value as { locked: string }).locked}</p>{/if}
  {#each findings as f}
    <p class="callout {f.severity === 'error' ? 'err' : f.severity === 'warning' ? 'warn' : ''}"><b>{f.check}</b> {f.message}</p>
  {/each}

  <dl>
    <dt class="faint">File</dt>
    <dd><code>{item.file}</code></dd>
    {#if item.keyPath}
      <dt class="faint">Key</dt>
      <dd><code>{item.keyPath.join(".")}</code></dd>
    {/if}
    {#if item.project}
      <dt class="faint">Project</dt>
      <dd>{item.project}</dd>
    {/if}
    {#if customEnv.length}
      <dt class="faint">Custom variables</dt>
      <dd>{customEnv.join(", ")}</dd>
    {/if}
    {#if item.fromPlugin}
      <dt class="faint">Provided by</dt>
      <dd>Plugin {item.fromPlugin}</dd>
    {/if}
    {#if overrides.length}
      <dt class="faint">Overridden by</dt>
      <dd>
        {#each overrides as o}
          <a href={href("home", o.itemId)}>{LAYER[o.layer]} in {base(o.project)}</a><br />
        {/each}
      </dd>
    {/if}
  </dl>

  <div class="actions">
    {#if editable}<button class="primary" onclick={onedit}>Edit</button>{/if}
    {#each actions as a}
      <button onclick={() => run(a)} disabled={busy} class:danger={a === "remove"}>
        {pending === a && needsConfirm(a) ? `Confirm remove ${item.name}` : a[0].toUpperCase() + a.slice(1)}
      </button>
    {/each}
    <a class="link-btn" href={href("timeline", item.file)}><Icon name="history" /> History</a>
    <a class="link-btn" href={href("ask", item.id)}><Icon name="sparkle" /> Ask Claude</a>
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
  {#if app.notice}<p class="callout {app.notice.ok ? 'ok' : 'err'}" role="status">{app.notice.text}</p>{/if}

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
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s3);
    padding: 0 var(--s5) var(--s6);
  }
  h2 {
    margin: 0;
    font-size: var(--t-xl);
    font-weight: 600;
    word-break: break-all;
  }
  h3 {
    margin: var(--s3) 0 0;
    font-size: var(--t-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-2);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
    margin: var(--s1) 0 0;
  }
  .desc {
    margin: var(--s2) 0 0;
  }
  .callout {
    margin: 0;
  }
  .src {
    margin: 0;
    color: var(--text-2);
    font-size: var(--t-sm);
    word-break: break-all;
  }
  dl {
    display: grid;
    grid-template-columns: 7rem 1fr;
    gap: var(--s1) var(--s3);
    margin: 0;
    font-size: var(--t-sm);
  }
  dd {
    margin: 0;
    word-break: break-all;
  }
  dd a {
    color: var(--link);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s2);
  }
  .actions .danger {
    margin-left: auto;
  }
  /* app.css .link-btn uses --accent, which fails AA as link text */
  .actions .link-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    color: var(--link);
    text-decoration: none;
  }
  .add {
    display: grid;
    gap: var(--s2);
    max-width: 32rem;
  }
  pre {
    font-size: var(--t-sm);
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 28rem;
  }
</style>
