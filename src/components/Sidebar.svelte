<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href, route, type Page } from "../lib/router.svelte";
  import Icon, { type IconName } from "./Icon.svelte";

  const links: [Page, string, IconName][] = [
    ["home", "Home", "home"],
    ["map", "Map", "map"],
    ["effective", "Effective", "table"],
    ["timeline", "Timeline", "clock"],
    ["ask", "Ask Claude", "sparkle"],
    ["preferences", "Preferences", "gear"],
  ];
  const errors = $derived(app.findings.filter((f) => f.severity === "error").length);
  const warnings = $derived(app.findings.filter((f) => f.severity === "warning").length);
</script>

<aside>
  <div class="drag"></div>
  <nav>
    {#each links as [page, label, icon]}
      <a href={href(page)} class:active={route.page === page} aria-current={route.page === page ? "page" : undefined}>
        <Icon name={icon} />
        <span class="label">{label}</span>
        {#if page === "home"}
          {#if errors}<span class="badge err">{errors}</span>
          {:else if warnings}<span class="badge warn">{warnings}</span>{/if}
        {/if}
      </a>
    {/each}
  </nav>
  <p class="faint">⌘K Quick open</p>
</aside>

<style>
  aside {
    background: var(--side);
    border-right: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .drag {
    height: 36px;
    flex: none;
    -webkit-app-region: drag;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: var(--s1) var(--s2);
  }
  a {
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: 5px var(--s2);
    border-radius: var(--r-sm);
    color: var(--text-2);
    text-decoration: none;
  }
  a:hover {
    background: var(--hover);
    color: var(--text);
  }
  a.active {
    background: var(--sel);
    color: var(--accent-700);
  }
  /* --sel is accent-700 in dark mode, so accent-700 text would vanish there */
  @media (prefers-color-scheme: dark) {
    a.active {
      color: var(--text);
    }
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  p {
    margin: auto 0 0;
    padding: var(--s3) var(--s4);
    font-size: var(--t-xs);
  }
</style>
