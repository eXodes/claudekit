<script lang="ts">
  import ClaudeSettings from "../components/ClaudeSettings.svelte";
  import AppPrefs from "../components/AppPrefs.svelte";
</script>

<div class="page">
  <h1>Preferences</h1>
  <ClaudeSettings />
  <hr />
  <AppPrefs />
</div>

<style>
  .page {
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    padding: 0 1.5rem 2rem;
    display: grid;
    align-content: start;
    gap: 1rem;
  }
  h1 {
    font-size: 1.25rem;
    margin: 0;
  }
  hr {
    width: 100%;
    border: 0;
    border-top: 1px solid var(--line);
  }
</style>
