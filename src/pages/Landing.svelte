<script lang="ts">
  import { APP_NAME } from "../lib/app";

  let { desktop }: { desktop: ClaudeDesktop | null } = $props();

  type Offer = "available" | "installed" | "unavailable";
  let phase = $state<Offer>("unavailable");
  let canOpen = $state(false);
  let busy = $state(false);

  const offer = (s: string) => {
    if (s === "opened" || s === "cancelled") return;
    phase = s === "available" || s === "installed" ? s : "unavailable";
    canOpen = phase === "installed" && !!desktop?.install.open;
  };

  $effect(() => {
    desktop?.install.state().then(offer, () => offer("unavailable"));
  });

  const act = async () => {
    if (!desktop || busy) return;
    busy = true;
    try {
      offer(await (canOpen ? desktop.install.open!() : desktop.install.request()));
    } catch {
      offer("unavailable");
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
    {/if}
  </section>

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
