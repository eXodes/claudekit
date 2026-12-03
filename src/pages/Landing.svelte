<script lang="ts">
  import { APP_NAME } from "../lib/app";
  import { iconSvg } from "../lib/icon";
  import { PAGES } from "../lib/router.svelte";
  import { PAGE_ICON, PAGE_LABEL } from "../lib/views/quickopen";
  import Icon from "../components/Icon.svelte";

  const logo = `data:image/svg+xml,${encodeURIComponent(iconSvg())}`;
  const REPO = "https://github.com/eXodes/claudekit";
  const NAV = PAGES.map((p) => [PAGE_LABEL[p], PAGE_ICON[p]] as const);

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
    ["Home", "Open on a health overview of errors and warnings, then browse every config item in a layered tree with a source and override inspector."],
    ["Map", "See how layers, projects, plugins and MCP servers connect in one graph."],
    ["Effective", "Compare what each layer sets and which value wins for a project."],
    ["Timeline", "Review every change, including edits made outside the app, and restore any point in time."],
    ["Ask Claude", "Request reviews or edits in plain language and apply each change as a diff."],
    ["Preferences", "Change common Claude settings through forms that write to the real config files."],
    ["Quick open", "Press ⌘K to jump to any page or config item."],
  ];
</script>

<main>
  <h1 class="hero"><img src={logo} width="48" height="48" alt="" />{APP_NAME}</h1>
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
        {#each NAV as [label, icon], i}
          <span class:active={i === 0}><Icon name={icon} size={14} />{label}{#if i === 0}<b class="count">1</b>{/if}</span>
        {/each}
        <small class="hint">⌘K Quick open</small>
      </nav>
      <div class="tree">
        <em>Global</em>
        <span>model</span>
        <span>hooks <i class="dot err"></i></span>
        <span>CLAUDE.md</span>
        <em>my-app</em>
        <span>permissions</span>
        <span>github <i class="dot warn"></i></span>
      </div>
      <div class="overview">
        <strong>1 error · 2 warnings</strong>
        <em>Hook script missing</em>
        <span><i class="dot err"></i>PreToolUse <small>~/.claude/settings.json</small></span>
        <em>Duplicate MCP server</em>
        <span><i class="dot warn"></i>github <small>my-app/.mcp.json</small></span>
        <em>Recent changes</em>
        <span class="faint">You · 2 min ago · settings.json</span>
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
  <p>
    <a class="gh" href={REPO} target="_blank" rel="noopener noreferrer">
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
      View on GitHub
    </a>
  </p>
</main>

<style>
  main {
    max-width: 44rem;
    margin: 0 auto;
    padding: var(--s7) var(--s5) var(--s8);
  }
  /* The hero title sits above the type scale on purpose. */
  .hero {
    font-size: 2.25rem;
    font-weight: 600;
    margin: 0 0 var(--s2);
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  .gh {
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
    color: var(--grey-700);
  }
  h2 {
    font-size: var(--t-xl);
    font-weight: 600;
    margin: var(--s6) 0 var(--s3);
  }
  .lead {
    font-size: var(--t-lg);
    color: var(--grey-600);
  }
  .cta {
    margin: var(--s5) 0;
  }
  button {
    font-weight: 600;
    padding: var(--s2) var(--s5);
    border: 0;
    border-radius: var(--r-md);
    background: var(--accent-600);
    color: #fff;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-600) 85%, #000);
  }
  button:focus-visible,
  .gh:focus-visible {
    outline-color: var(--accent-600);
  }
  button:disabled {
    cursor: default;
  }
  .note {
    padding: var(--s3) var(--s4);
    border: 1px solid var(--grey-200);
    border-radius: var(--r-md);
    background: #fff;
  }
  .error {
    margin-top: var(--s2);
    border-color: var(--accent-200);
    color: #8a3b1f;
  }
  .preview {
    margin: var(--s6) 0 0;
    border: 1px solid var(--grey-200);
    border-radius: var(--r-md);
    background: #fff;
    overflow: hidden;
    font-size: var(--t-sm);
    box-shadow: var(--shadow-1);
  }
  .bar {
    display: flex;
    gap: var(--s1);
    padding: var(--s2) var(--s3);
    background: var(--grey-100);
  }
  .bar i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--grey-300);
  }
  .body {
    display: grid;
    grid-template-columns: 8.5rem 1fr 1.4fr;
    min-height: 12rem;
  }
  .body > * {
    padding: var(--s3);
    display: flex;
    flex-direction: column;
    gap: var(--s1);
    min-width: 0;
  }
  .body span {
    display: flex;
    align-items: center;
    gap: var(--s2);
    white-space: nowrap;
  }
  nav {
    background: var(--grey-100);
    border-right: 1px solid var(--grey-200);
    color: var(--grey-700);
  }
  nav span {
    padding: 2px var(--s2);
    border-radius: var(--r-sm);
  }
  nav .active {
    background: var(--accent-100);
    color: var(--accent-700);
  }
  .count {
    margin-left: auto;
    padding: 0 var(--s1);
    border-radius: 999px;
    background: #f6dedb;
    color: #9a2a22;
    font-size: var(--t-xs);
  }
  .hint {
    margin-top: auto;
    color: var(--grey-550);
    font-size: var(--t-xs);
  }
  em {
    font-style: normal;
    font-weight: 600;
    font-size: var(--t-xs);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--grey-600);
    margin-top: var(--s1);
  }
  .tree span {
    padding-left: var(--s3);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
  }
  .tree .dot {
    margin-left: auto;
  }
  .dot.err {
    background: #b3261e;
  }
  .dot.warn {
    background: #93600a;
  }
  .overview strong {
    font-size: var(--t-lg);
  }
  .overview small,
  .faint {
    color: var(--grey-550);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .features {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: var(--s2);
  }
  .features li {
    display: grid;
    grid-template-columns: 7rem 1fr;
    gap: var(--s4);
    padding: var(--s2) 0;
    border-bottom: 1px solid var(--grey-200);
  }
  code {
    background: var(--grey-100);
    padding: 0.1em 0.35em;
    border-radius: var(--r-sm);
  }
  .platform {
    margin-top: var(--s6);
  }
</style>
