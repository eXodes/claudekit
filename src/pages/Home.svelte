<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { route } from "../lib/router.svelte";
  import Tree from "../components/Tree.svelte";
  import Inspector from "../components/Inspector.svelte";
  import Editor from "../components/Editor.svelte";

  let editing = $state(false);
  const item = $derived(app.items.find((i) => i.id === app.selected));

  $effect(() => {
    void route.param;
    editing = false;
    app.notice = null;
  });
</script>

<div class="home">
  <div class="pane tree">
    <Tree items={app.items} findings={app.findings} projects={app.prefs.projects} missing={app.missingProjects} selected={app.selected} />
  </div>
  <div class="pane main">
    {#if item && editing}
      {#key item.id}<Editor {item} onclose={() => (editing = false)} />{/key}
    {:else if item}
      {#key item.id}<Inspector {item} onedit={() => (editing = true)} />{/key}
    {:else}
      <p class="empty">Select an item to see where it comes from and what overrides it.</p>
    {/if}
  </div>
</div>

<style>
  .home {
    display: grid;
    grid-template-columns: minmax(240px, 320px) 1fr;
    height: 100%;
    min-height: 0;
  }
  .pane {
    overflow: auto;
    min-height: 0;
  }
  .tree {
    border-right: 1px solid var(--line);
  }
  .empty {
    color: var(--muted);
    padding: 0 1.5rem;
  }
</style>
