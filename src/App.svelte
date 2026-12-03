<script lang="ts">
  import { getDesktop, isInstalled } from "./lib/platform/claude";
  import Landing from "./pages/Landing.svelte";
</script>

{#await getDesktop() then desktop}
  {#if isInstalled(desktop)}
    <p class="loading">Loading config…</p>
  {:else}
    <Landing {desktop} />
  {/if}
{/await}

<style>
  :global(body) {
    margin: 0;
    font: 15px/1.55 system-ui, -apple-system, sans-serif;
    color: #1f1d1a;
    background: #faf9f5;
  }
  .loading {
    padding: 2rem;
  }
</style>
