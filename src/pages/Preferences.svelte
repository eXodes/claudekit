<script lang="ts">
  import ClaudeSettings from "../components/ClaudeSettings.svelte";
  import AppPrefs from "../components/AppPrefs.svelte";
</script>

<div class="page prefs">
  <header class="page-head"><h1>Preferences</h1></header>
  <ClaudeSettings />
  <hr />
  <AppPrefs />
</div>

<style>
  .prefs {
    display: grid;
    align-content: start;
    gap: var(--s4);
  }
  .page-head {
    margin-bottom: 0;
  }
  hr {
    width: 100%;
    border: 0;
    border-top: 1px solid var(--line);
  }
</style>
