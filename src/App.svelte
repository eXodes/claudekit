<script lang="ts">
  import { getDesktop, isInstalled } from "./lib/platform/claude";
  import { app, boot } from "./lib/state.svelte";
  import { route } from "./lib/router.svelte";
  import Landing from "./pages/Landing.svelte";
  import Home from "./pages/Home.svelte";
  import Placeholder from "./pages/Placeholder.svelte";
  import MapPage from "./pages/Map.svelte";
  import Effective from "./pages/Effective.svelte";
  import Timeline from "./pages/Timeline.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import Onboarding from "./components/Onboarding.svelte";

  const TITLES = { ask: "Ask Claude", preferences: "Preferences" };

  const desktop = getDesktop().then((d) => {
    if (isInstalled(d)) boot(d!);
    return d;
  });

  $effect(() => {
    if (route.page === "home") app.selected = route.param;
  });
  $effect(() => () => app.stop());

  const issues = $derived(Object.entries(app.unavailable));
</script>

{#await desktop then d}
  {#if isInstalled(d)}
    <div class="shell">
      {#if app.phase === "ready"}
        <div class="app">
          <Sidebar />
          <main>
            <div class="drag"></div>
            {#if issues.length}
              <div class="banner" role="status">
                {#each issues as [feature, reason]}<p><b>{feature} unavailable.</b> {reason}</p>{/each}
              </div>
            {/if}
            <div class="page">
              {#if route.page === "home"}<Home />
              {:else if route.page === "map"}<MapPage />
              {:else if route.page === "effective"}<Effective />
              {:else if route.page === "timeline"}<Timeline />
              {:else}<Placeholder title={TITLES[route.page]} />{/if}
            </div>
          </main>
        </div>
      {:else}
        <div class="drag"></div>
        {#if app.phase === "onboarding"}
          <Onboarding />
        {:else if app.phase === "no-access"}
          <section class="center">
            <h1>ClaudeKit needs full access</h1>
            <p>
              It reads and writes <code>~/.claude</code>, your project config and Claude Desktop config, and runs
              <code>claude</code> commands for plugin and MCP changes. Without full access it cannot show anything.
            </p>
            {#if app.refused}
              <p>Full access is on, but a file call was refused. This can happen briefly while Claude signs in.</p>
            {:else if app.access === "denied"}
              <p>Full access is turned off for this app. Turn it on in the app's permissions.</p>
            {:else if app.access === "unavailable"}
              <p>Claude has not confirmed access yet. This can happen while it signs in or when another organization is selected.</p>
            {/if}
            {#if app.watching}<p class="muted">Checking access…</p>{/if}
            <div class="row">
              {#if app.access === "denied" || app.access === "prompt"}
                <button class="primary" onclick={() => app.grantAccess()} disabled={app.busyBooting}>
                  {app.access === "prompt" ? "Allow full access" : "Open permissions"}
                </button>
              {/if}
              <button onclick={() => boot(d!)} disabled={app.busyBooting}>Try again</button>
            </div>
          </section>
        {:else if app.phase === "error"}
          <section class="center">
            <h1>Could not load config</h1>
            <p>{app.error}</p>
            <button onclick={() => boot(d!)}>Try again</button>
          </section>
        {:else}
          <p class="center muted">Loading config…</p>
        {/if}
      {/if}
    </div>
  {:else}
    <Landing desktop={d} />
  {/if}
{/await}

<style>
  :global(body) {
    margin: 0;
    font: 15px/1.55 system-ui, -apple-system, sans-serif;
    color: #1f1d1a;
    background: #faf9f5;
  }
  .shell {
    --bg: #faf9f5;
    --panel: #fff;
    --side: #f2f0e9;
    --line: #e3dfd3;
    --hover: rgb(0 0 0 / 0.05);
    --sel: #f1dfd5;
    --text: #1f1d1a;
    --muted: #6b665c;
    --accent: #c96442;
    --err: #b3261e;
    --warn: #93600a;
    --add: #e3f2e6;
    --del: #fbe6e3;
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    color: var(--text);
    background: var(--bg);
    color-scheme: light dark;
  }
  @media (prefers-color-scheme: dark) {
    .shell {
      --bg: #1f1e1c;
      --panel: #272623;
      --side: #2a2926;
      --line: #3b3934;
      --hover: rgb(255 255 255 / 0.06);
      --sel: #4a3328;
      --text: #ece9e1;
      --muted: #a39e93;
      --accent: #d9774f;
      --err: #f28b82;
      --warn: #e2b55c;
      --add: #1f3a26;
      --del: #46231f;
    }
  }
  .app {
    flex: 1;
    display: grid;
    grid-template-columns: 190px 1fr;
    min-height: 0;
  }
  main {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  .page {
    flex: 1;
    min-height: 0;
  }
  .drag {
    height: 36px;
    flex: none;
    -webkit-app-region: drag;
  }
  .banner {
    margin: 0 1.5rem 0.75rem;
    padding: 0.4rem 0.75rem;
    border: 1px solid var(--warn);
    border-radius: 6px;
    color: var(--warn);
  }
  .banner p {
    margin: 0;
  }
  .center {
    max-width: 34rem;
    margin: 4rem auto;
    padding: 0 1.5rem;
  }
  .center h1 {
    font-size: 1.4rem;
    margin: 0 0 0.5rem;
  }
  .muted {
    color: var(--muted);
  }
  .row {
    display: flex;
    gap: 0.5rem;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.92em;
  }
  .shell :global(button),
  .shell :global(.button) {
    font: inherit;
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
    color: var(--text);
    text-decoration: none;
    cursor: default;
    -webkit-app-region: no-drag;
  }
  .shell :global(button:hover:not(:disabled)),
  .shell :global(.button:hover) {
    background: var(--hover);
  }
  .shell :global(button:disabled) {
    opacity: 0.5;
  }
  .shell :global(button.primary) {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  .shell :global(button.danger) {
    color: var(--err);
  }
  .shell :global(input:not([type="checkbox"])),
  .shell :global(textarea) {
    font: inherit;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
    color: var(--text);
  }
</style>
