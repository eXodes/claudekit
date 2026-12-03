<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { CHECKS } from "../lib/checks";
  import { expandHome } from "../lib/platform/host";
  import { isHome, suggestProjects } from "../lib/scan/projects";

  const snap = () => {
    const { claude, disabledChecks, driftMs, retention, redactPatterns } = $state.snapshot(app.prefs);
    return {
      tier: claude.modelTier,
      model: claude.model ?? "",
      effort: claude.effort ?? "",
      off: disabledChecks,
      drift: String(driftMs / 1000),
      age: retention.maxAgeDays ? String(retention.maxAgeDays) : "",
      entries: retention.maxEntries ? String(retention.maxEntries) : "",
      patterns: redactPatterns.join("\n"),
    };
  };
  let saved = $state(snap());
  let d = $state(snap());
  const dirty = $derived(JSON.stringify(d) !== JSON.stringify(saved));
  let status = $state<{ ok: boolean; text: string } | null>(null);
  let busy = $state(false);

  const NAMES: Record<string, string> = {
    "invalid-json": "Invalid JSON",
    "hook-missing-script": "Hook script missing",
    "mcp-duplicate": "Duplicate MCP server",
    "setting-shadowed": "Shadowed setting",
    "plugin-unused": "Unused plugin",
    "unknown-setting": "Unknown setting",
    "deprecated-setting": "Deprecated setting",
    "global-config-setting": "Global config key in settings",
  };
  const label = (id: string) => NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, " ");
  const posInt = (s: string) => (s.trim() ? (/^\d+$/.test(s.trim()) && Number(s) > 0 ? Number(s) : NaN) : undefined);

  const problem = $derived.by(() => {
    const secs = Number(d.drift);
    if (!Number.isFinite(secs) || secs < 2) return "Check for changes every 2 seconds or more";
    if (Number.isNaN(posInt(d.age)) || Number.isNaN(posInt(d.entries))) return "Retention limits must be whole numbers";
    if (/["\n]/.test(d.model.trim())) return "Model names cannot contain quotes";
    for (const p of d.patterns.split("\n").filter((x) => x.trim()))
      try {
        new RegExp(p.trim(), "i");
      } catch {
        return `Not a valid pattern: ${p.trim()}`;
      }
    return null;
  });

  async function save() {
    if (problem) return;
    busy = true;
    status = null;
    const maxAgeDays = posInt(d.age);
    const maxEntries = posInt(d.entries);
    try {
      await app.updatePrefs({
        claude: { modelTier: d.tier, ...(d.model.trim() ? { model: d.model.trim() } : {}), ...(d.effort ? { effort: d.effort as "low" | "medium" | "high" } : {}) },
        disabledChecks: d.off,
        driftMs: Math.round(Number(d.drift) * 1000),
        retention: { ...(maxAgeDays ? { maxAgeDays } : {}), ...(maxEntries ? { maxEntries } : {}) },
        redactPatterns: [...new Set(d.patterns.split("\n").map((x) => x.trim()).filter(Boolean))],
      });
      saved = snap();
      d = snap();
      status = { ok: true, text: "Saved." };
    } catch (e) {
      status = { ok: false, text: `Could not save: ${e instanceof Error ? e.message : e}` };
    } finally {
      busy = false;
    }
  }

  let suggestions = $state<{ path: string; exists: boolean }[]>([]);
  suggestProjects(app.host).then((s) => (suggestions = s)).catch(() => {});
  const untracked = $derived(suggestions.filter((s) => !app.prefs.projects.includes(s.path)));
  let newPath = $state("");
  let trackMsg = $state("");

  async function track(projects: string[], desktop = app.prefs.includeDesktop) {
    busy = true;
    trackMsg = "";
    try {
      await app.setTracking(projects, desktop);
    } catch (e) {
      trackMsg = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  async function addPath() {
    const p = expandHome(app.host.home, newPath.trim()).replace(/\/+$/, "");
    if (!p.startsWith("/")) return void (trackMsg = "Use a full path, like ~/work/app");
    if (isHome(app.host.home, p)) return void (trackMsg = "Pick a project folder, not your home folder");
    if (app.prefs.projects.includes(p)) return void (trackMsg = "Already tracked");
    const st = await app.host.stat(p);
    if (!st?.isDir) return void (trackMsg = "Folder not found");
    await track([...app.prefs.projects, p]);
    if (!trackMsg) newPath = "";
  }
</script>

<section>
  <h2>This app</h2>

  <h3>Tracked projects</h3>
  <ul>
    {#each app.prefs.projects as p (p)}
      <li><span>{p}</span><button onclick={() => track(app.prefs.projects.filter((x) => x !== p))} disabled={busy}>Remove</button></li>
    {:else}
      <li class="muted">No projects tracked.</li>
    {/each}
  </ul>
  {#if untracked.length}
    <p class="muted">From your Claude Code history:</p>
    <ul>
      {#each untracked as s (s.path)}
        <li class:muted={!s.exists}>
          <span>{s.path}</span>
          {#if s.exists}<button onclick={() => track([...app.prefs.projects, s.path])} disabled={busy}>Add</button>{:else}<small>Folder not found</small>{/if}
        </li>
      {/each}
    </ul>
  {/if}
  <div class="row">
    <input bind:value={newPath} placeholder="~/path/to/project" aria-label="Project folder" onkeydown={(e) => e.key === "Enter" && addPath()} />
    <button onclick={addPath} disabled={busy || !newPath.trim()}>Add folder</button>
  </div>
  <label class="check">
    <input type="checkbox" checked={app.prefs.includeDesktop} onchange={(e) => track(app.prefs.projects, e.currentTarget.checked)} disabled={busy} />
    Include Claude Desktop
  </label>
  {#if trackMsg}<p class="bad">{trackMsg}</p>{/if}

  <h3>Built-in Claude</h3>
  <div class="grid">
    <span>Model tier</span>
    <select bind:value={d.tier}><option value="quick">Quick</option><option value="default">Default</option><option value="complex">Complex</option></select>
    <span>Specific model</span>
    <input bind:value={d.model} placeholder="Use the tier" list="sample-models" />
    <span>Effort</span>
    <select bind:value={d.effort}><option value="">Not set</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select>
  </div>
  <datalist id="sample-models"><option value="claude-sonnet-5-5"></option><option value="claude-opus-5-5"></option></datalist>

  <h3>Checks</h3>
  {#each CHECKS as c (c.id)}
    <label class="check">
      <input type="checkbox" checked={!d.off.includes(c.id)} onchange={(e) => (d.off = e.currentTarget.checked ? d.off.filter((x) => x !== c.id) : [...d.off, c.id])} />
      {label(c.id)}
    </label>
  {/each}

  <h3>History</h3>
  <div class="grid">
    <span>Check for changes every (seconds)</span>
    <input bind:value={d.drift} inputmode="decimal" />
    <span>Keep entries for (days)</span>
    <input bind:value={d.age} inputmode="numeric" placeholder="Forever" />
    <span>Keep at most (entries)</span>
    <input bind:value={d.entries} inputmode="numeric" placeholder="No limit" />
  </div>

  <h3>Extra redaction patterns</h3>
  <p class="muted">One pattern per line. Keys matching a pattern are hidden from Claude, like token or password.</p>
  <textarea bind:value={d.patterns} rows="3" spellcheck="false" aria-label="Extra redaction patterns"></textarea>

  {#if problem && dirty}<p class="bad">{problem}</p>{/if}
  {#if status}<p class={status.ok ? "muted" : "bad"} role="status">{status.text}</p>{/if}
  <div class="row">
    <button class="primary" onclick={save} disabled={busy || !dirty || !!problem}>Save</button>
    <button onclick={() => (d = snap())} disabled={busy || !dirty}>Revert</button>
  </div>
</section>

<style>
  section {
    display: grid;
    gap: 0.5rem;
  }
  h2 {
    font-size: 1.05rem;
    margin: 0;
  }
  h3 {
    font-size: 0.95rem;
    margin: 0.6rem 0 0;
  }
  p {
    margin: 0;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
  }
  li {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    padding: 0.3rem 0.6rem;
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  li span {
    flex: 1;
    word-break: break-all;
  }
  .grid {
    display: grid;
    grid-template-columns: 15rem 14rem;
    gap: 0.4rem 0.75rem;
    align-items: center;
  }
  .row {
    display: flex;
    gap: 0.4rem;
  }
  .row input {
    width: 22rem;
  }
  .check {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  select {
    font: inherit;
    padding: 0.25rem 0.4rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
    color: var(--text);
  }
  textarea {
    max-width: 36rem;
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .muted {
    color: var(--muted);
  }
  .bad {
    color: var(--err);
  }
</style>
