<script lang="ts">
  import { APP_NAME } from "../lib/app";

  let { desktop }: { desktop: ClaudeDesktop | null } = $props();

  type Offer = "available" | "installed" | "unavailable";
  let phase = $state<Offer>("unavailable");
  let canOpen = $state(false);
  let busy = $state(false);
  let error = $state("");

  const offer = (s: string, from: "state" | "action") => {
    if (s === "opened" || s === "cancelled") return;
    phase = s === "available" || s === "installed" ? s : "unavailable";
    canOpen = phase === "installed" && !!desktop?.install.open;
    error = s === "failed" ? `${from === "action" ? "the install attempt" : "the check"} failed` : "";
  };

  const fail = (e: unknown) => {
    phase = "unavailable";
    canOpen = false;
    error = e instanceof Error ? e.message : String(e);
  };

  $effect(() => {
    desktop?.install.state().then((s) => offer(s, "state"), fail);
  });

  const act = async () => {
    if (!desktop || busy) return;
    busy = true;
    try {
      offer(await (canOpen ? desktop.install.open!() : desktop.install.request()), "action");
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
    }
  };

  const features = [
    ["Home", "Browse every config item in a layered tree with a source and override inspector."],
    ["Map", "See how layers, projects, plugins and MCP servers connect in one graph."],
    ["Effective", "Compare what each layer sets and which value wins for a project."],
    ["Timeline", "Review every change, including edits made outside the app, and restore any point in time."],
    ["Ask Claude", "Request reviews or edits in plain language and apply each change as a diff."],
    ["Preferences", "Change common Claude settings through forms that write to the real config files."],
  ];
</script>

<main>
  <h1>{APP_NAME}</h1>
  <p class="lead">
    One desktop app to see, edit and version everything that shapes Claude on your machine: Desktop,
    global and project config in one place.
  </p>

  <section class="cta">
    {#if phase === "available" || (phase === "installed" && canOpen)}
      <button onclick={act} disabled={busy}>{phase === "available" ? "Install" : "Open in app"}</button>
    {:else}
      <p class="note">
        {APP_NAME} works only as an installed app. Install it from the Claude desktop app on macOS.
      </p>
      {#if error}<p class="note error">Install is unavailable: {error}.</p>{/if}
    {/if}
  </section>

  <div class="preview" aria-hidden="true">
    <div class="bar"><i></i><i></i><i></i></div>
    <div class="body">
      <nav>
        <b>Home</b><span>Map</span><span>Effective</span><span>Timeline</span><span>Ask Claude</span><span>Preferences</span>
      </nav>
      <div class="tree">
        <em>Global</em>
        <span class="sel">settings.json</span>
        <span>hooks</span>
        <span>CLAUDE.md</span>
        <em>Projects / my-app</em>
        <span>settings.local.json</span>
        <span>MCP servers</span>
      </div>
      <div class="inspector">
        <strong>model</strong>
        <code>"opus"</code>
        <small>~/.claude/settings.json</small>
        <small class="warn">Overridden by my-app</small>
        <div class="line"></div><div class="line short"></div>
      </div>
    </div>
  </div>

  <section>
    <h2>What it does</h2>
    <ul class="features">
      {#each features as [name, text]}
        <li><strong>{name}</strong><span>{text}</span></li>
      {/each}
    </ul>
  </section>

  <section>
    <h2>Why it needs full access</h2>
    <p>
      {APP_NAME} reads and writes <code>~/.claude</code>, project config and Claude Desktop config, so
      it needs full access to your files. It runs only as an installed app and does nothing in the
      browser.
    </p>
  </section>

  <p class="platform"><strong>macOS now, Windows planned.</strong></p>
</main>

<style>
  main {
    max-width: 44rem;
    margin: 0 auto;
    padding: 3rem 1.5rem 4rem;
  }
  h1 {
    font-size: 2.25rem;
    margin: 0 0 0.5rem;
  }
  h2 {
    font-size: 1.1rem;
    margin: 2rem 0 0.75rem;
  }
  .lead {
    font-size: 1.15rem;
    color: #4a4640;
  }
  .cta {
    margin: 1.5rem 0;
  }
  button {
    font: inherit;
    font-weight: 600;
    padding: 0.6rem 1.4rem;
    border: 0;
    border-radius: 8px;
    background: #c96442;
    color: #fff;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .note {
    padding: 0.75rem 1rem;
    border: 1px solid #e3dfd3;
    border-radius: 8px;
    background: #fff;
  }
  .error {
    margin-top: 0.5rem;
    border-color: #e0b4a6;
    color: #8a3b1f;
  }
  .preview {
    margin: 2rem 0 0;
    border: 1px solid #e3dfd3;
    border-radius: 10px;
    background: #fff;
    overflow: hidden;
    font-size: 0.8rem;
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.08);
  }
  .bar {
    display: flex;
    gap: 6px;
    padding: 0.5rem 0.75rem;
    background: #efece2;
  }
  .bar i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #cfc9b8;
  }
  .body {
    display: grid;
    grid-template-columns: 7rem 1fr 1.2fr;
    min-height: 11rem;
  }
  .body > * {
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  nav {
    background: #faf9f5;
    border-right: 1px solid #e3dfd3;
    color: #6b665c;
  }
  nav b {
    color: #c96442;
  }
  .tree {
    border-right: 1px solid #e3dfd3;
  }
  .tree em {
    font-style: normal;
    font-weight: 600;
    color: #6b665c;
    margin-top: 0.25rem;
  }
  .tree span {
    padding-left: 0.75rem;
  }
  .tree .sel {
    background: #f4e3db;
    border-radius: 4px;
  }
  .inspector small {
    color: #6b665c;
  }
  .inspector .warn {
    color: #8a3b1f;
  }
  .line {
    height: 6px;
    border-radius: 3px;
    background: #e3dfd3;
  }
  .line.short {
    width: 60%;
  }
  .features {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }
  .features li {
    display: grid;
    grid-template-columns: 7rem 1fr;
    gap: 1rem;
    padding: 0.6rem 0;
    border-bottom: 1px solid #e3dfd3;
  }
  code {
    background: #efece2;
    padding: 0.1em 0.35em;
    border-radius: 4px;
  }
  .platform {
    margin-top: 2rem;
  }
</style>
