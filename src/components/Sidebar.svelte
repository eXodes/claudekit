<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href, route, type Page } from "../lib/router.svelte";

  const links: [Page, string][] = [
    ["home", "Home"],
    ["map", "Map"],
    ["effective", "Effective"],
    ["timeline", "Timeline"],
    ["ask", "Ask Claude"],
    ["preferences", "Preferences"],
  ];
  const errors = $derived(app.findings.filter((f) => f.severity === "error").length);
</script>

<aside>
  <div class="drag"></div>
  <nav>
    {#each links as [page, label]}
      <a href={href(page)} class:active={route.page === page} aria-current={route.page === page ? "page" : undefined}>
        {label}
        {#if page === "home" && errors}<span class="count">{errors}</span>{/if}
      </a>
    {/each}
  </nav>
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
    app-region: drag;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0.25rem 0.5rem;
  }
  a {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.3rem 0.6rem;
    border-radius: 6px;
    color: var(--text);
    text-decoration: none;
  }
  a:hover {
    background: var(--hover);
  }
  a.active {
    background: var(--sel);
    font-weight: 600;
  }
  .count {
    font-size: 11px;
    min-width: 1.4em;
    text-align: center;
    border-radius: 9px;
    background: var(--err);
    color: #fff;
    padding: 0 0.35em;
  }
</style>
