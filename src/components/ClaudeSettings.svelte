<script lang="ts">
  import { app, canEdit } from "../lib/state.svelte";
  import { sha256 } from "../lib/history/hash";
  import { getAt } from "../lib/json/keypath";
  import { parseFrontmatter } from "../lib/scan/frontmatter";
  import { layerFile, overriddenBy, setFrontmatterKey, targets } from "../lib/views/prefs";

  type Field = { key: string[]; label: string; type: "text" | "select" | "bool" | "int"; options?: string[]; list?: string };
  const EFFORT = ["low", "medium", "high", "xhigh"];
  const FIELDS: Field[] = [
    { key: ["model"], label: "Default model", type: "text", list: "model-aliases" },
    { key: ["effortLevel"], label: "Effort", type: "select", options: EFFORT },
    { key: ["maxEffortLevel"], label: "Maximum effort", type: "select", options: [...EFFORT, "max"] },
    { key: ["permissions", "defaultMode"], label: "Permission mode", type: "select", options: ["default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions", "manual"] },
    { key: ["alwaysThinkingEnabled"], label: "Thinking", type: "bool" },
    { key: ["fastMode"], label: "Fast mode", type: "bool" },
    { key: ["outputStyle"], label: "Output style", type: "text" },
    { key: ["language"], label: "Language", type: "text" },
    { key: ["theme"], label: "Theme", type: "select", options: ["auto", "dark", "light", "dark-daltonized", "light-daltonized", "dark-ansi", "light-ansi"] },
    { key: ["editorMode"], label: "Editor mode", type: "select", options: ["normal", "vim"] },
    { key: ["autoUpdatesChannel"], label: "Update channel", type: "select", options: ["latest", "stable"] },
    { key: ["autoMemoryEnabled"], label: "Auto memory", type: "bool" },
    { key: ["cleanupPeriodDays"], label: "Keep sessions (days)", type: "int" },
  ];
  const ALIASES = ["default", "best", "sonnet", "opus", "haiku", "fable", "sonnet[1m]", "opus[1m]", "opusplan", "opusplan[1m]", "claude-sonnet-5", "claude-opus-5-5"];
  const AGENT_MODELS = ["inherit", "sonnet", "opus", "haiku", "fable", "claude-sonnet-5", "claude-opus-5-5"];

  const options = $derived(targets(app.prefs.projects));
  let targetId = $state("global");
  const target = $derived((options.find((o) => o.id === targetId) ?? options[0]).target);
  const file = $derived(layerFile(app.host.home, target));

  let drafts = $state<Record<string, string>>({});
  let status = $state<{ ok: boolean; text: string } | null>(null);
  let busy = $state(false);
  const id = (f: Field) => f.key.join(".");

  const current = (f: Field): unknown => {
    const it = app.items.find((i) => i.file === file && i.kind === "setting" && i.name === f.key[0]);
    return it ? getAt(it.value, f.key.slice(1)) : undefined;
  };
  const show = (v: unknown) => (v === undefined ? "" : typeof v === "boolean" ? (v ? "on" : "off") : String(v));
  const shown = (f: Field) => drafts[id(f)] ?? show(current(f));

  function parse(f: Field, s: string): { value: unknown } | string {
    const t = s.trim();
    if (!t) return { value: undefined };
    if (f.type === "bool") return { value: t === "on" };
    if (f.type === "int") return /^\d+$/.test(t) && Number(t) >= 1 ? { value: Number(t) } : "Use a whole number of 1 or more";
    return { value: t };
  }

  async function run(fn: () => Promise<{ ok: true } | { ok: false; reason: string; message: string }>, done: string) {
    busy = true;
    status = null;
    try {
      const r = await fn();
      if (r.ok) status = { ok: true, text: done };
      else if (r.reason === "conflict") {
        status = { ok: false, text: "This changed on disk. The current value is shown now." };
        await app.refresh();
      } else status = { ok: false, text: r.message };
      return r.ok || r.reason === "conflict";
    } catch (e) {
      status = { ok: false, text: e instanceof Error ? e.message : String(e) };
      return false;
    } finally {
      busy = false;
    }
  }

  async function save(f: Field) {
    const p = parse(f, drafts[id(f)] ?? "");
    if (typeof p === "string") return void (status = { ok: false, text: p });
    const label = options.find((o) => o.id === targetId)?.label ?? "Global";
    if (await run(() => app.writeKey(file, f.key, p.value, current(f), "preferences"), `Saved ${f.label.toLowerCase()} in ${label}.`)) delete drafts[id(f)];
  }

  const agents = $derived(app.items.filter((i) => i.kind === "agent" && canEdit(i)));
  const agentModel = (v: unknown) => {
    const m = (v as { frontmatter?: Record<string, unknown> })?.frontmatter?.model;
    return typeof m === "string" ? m : "";
  };
  let agentDrafts = $state<Record<string, string>>({});

  async function saveAgent(file: string, name: string) {
    const v = (agentDrafts[file] ?? "").trim();
    if (/["\n]/.test(v)) return void (status = { ok: false, text: "Model names cannot contain quotes or line breaks" });
    const ok = await run(async () => {
      const text = await app.host.read(file);
      if (text === null) return { ok: false, reason: "io", message: "The agent file is gone" };
      const next = setFrontmatterKey(text, "model", v || undefined);
      if (!parseFrontmatter(next).ok) return { ok: false, reason: "invalid", message: "Could not update the frontmatter" };
      return app.writeFile(file, next, await sha256(text), "preferences");
    }, `Saved the model for ${name}.`);
    if (ok) delete agentDrafts[file];
  }
</script>

<section>
  <h2>Claude settings</h2>
  <label class="target">
    Write to
    <select bind:value={targetId} onchange={() => ((drafts = {}), (status = null))}>
      {#each options as o (o.id)}<option value={o.id}>{o.label}</option>{/each}
    </select>
    <code>{file.replace(app.host.home, "~")}</code>
  </label>

  <datalist id="model-aliases">{#each ALIASES as a}<option value={a}></option>{/each}</datalist>
  <datalist id="agent-models">{#each AGENT_MODELS as a}<option value={a}></option>{/each}</datalist>

  <div class="grid">
    {#each FIELDS as f (id(f))}
      {@const over = overriddenBy(app.items, target, f.key, app.prefs.projects)}
      {@const value = shown(f)}
      <span class="label">{f.label}</span>
      <span class="control">
        {#if f.type === "select" || f.type === "bool"}
          <select value={value} onchange={(e) => (drafts[id(f)] = e.currentTarget.value)} aria-label={f.label}>
            <option value="">Not set</option>
            {#if f.type === "select" && value && !f.options!.includes(value)}<option value={value}>{value}</option>{/if}
            {#each f.type === "bool" ? ["on", "off"] : f.options! as o}<option value={o}>{f.type === "bool" ? (o === "on" ? "On" : "Off") : o}</option>{/each}
          </select>
        {:else}
          <input value={value} oninput={(e) => (drafts[id(f)] = e.currentTarget.value)} list={f.list} inputmode={f.type === "int" ? "numeric" : undefined} placeholder="Not set" aria-label={f.label} />
        {/if}
        <button onclick={() => save(f)} disabled={busy || drafts[id(f)] === undefined || drafts[id(f)] === show(current(f))}>Save</button>
      </span>
      <span class="note">
        {#if over.length}<span class="warn">Overridden by {over.join(", ")}</span>{/if}
        {#if id(f) === "permissions.defaultMode" && target.layer !== "global" && (value === "auto" || value === "bypassPermissions")}
          <span class="warn">Ignored from project files</span>
        {/if}
      </span>
    {/each}
  </div>

  <h3>Agent models</h3>
  {#if agents.length}
    <div class="grid">
      {#each agents as a (a.id)}
        <span class="label" title={a.file}>{a.name} <small>{a.project ? a.project.slice(a.project.lastIndexOf("/") + 1) : "Global"}</small></span>
        <span class="control">
          <input value={agentDrafts[a.file] ?? agentModel(a.value)} oninput={(e) => (agentDrafts[a.file] = e.currentTarget.value)} list="agent-models" placeholder="Not set" aria-label="Model for {a.name}" />
          <button onclick={() => saveAgent(a.file, a.name)} disabled={busy || agentDrafts[a.file] === undefined || agentDrafts[a.file] === agentModel(a.value)}>Save</button>
        </span>
        <span class="note"></span>
      {/each}
    </div>
  {:else}
    <p class="muted">No editable agents.</p>
  {/if}

  {#if status}<p class={status.ok ? "muted" : "bad"} role="status">{status.text}</p>{/if}
</section>

<style>
  section {
    display: grid;
    gap: 0.6rem;
  }
  h2 {
    font-size: 1.05rem;
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
    margin: 0.5rem 0 0;
  }
  .target {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
  }
  code,
  small {
    color: var(--muted);
    font-size: 12px;
  }
  .grid {
    display: grid;
    grid-template-columns: 11rem auto 1fr;
    gap: 0.4rem 0.75rem;
    align-items: center;
  }
  .control {
    display: flex;
    gap: 0.4rem;
  }
  .control input,
  .control select {
    width: 14rem;
    box-sizing: border-box;
  }
  select {
    font: inherit;
    padding: 0.25rem 0.4rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
    color: var(--text);
  }
  .note {
    font-size: 12px;
    display: flex;
    gap: 0.5rem;
  }
  .warn {
    color: var(--warn);
  }
  .muted {
    color: var(--muted);
    margin: 0;
  }
  .bad {
    color: var(--err);
    margin: 0;
  }
</style>
