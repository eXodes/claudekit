<script lang="ts">
  import { app } from "../lib/state.svelte";

  let chosen = $state<string[]>(app.suggestions.filter((s) => s.exists).map((s) => s.path));
  let busy = $state(false);

  const finish = async (projects: string[] | null) => {
    busy = true;
    await app.finishOnboarding(projects);
  };
</script>

<section class="page onboarding">
  <header class="page-head"><h1>Pick projects to track</h1></header>
  <p class="muted">
    These folders appear in your Claude Code history. ClaudeKit reads their project config alongside your
    global and Desktop config. You can change this later in Preferences.
  </p>
  {#if app.suggestions.length}
    <ul>
      {#each app.suggestions as s (s.path)}
        <li class:missing={!s.exists}>
          <label>
            <input type="checkbox" value={s.path} bind:group={chosen} disabled={!s.exists} />
            <span>{s.path}</span>
            {#if !s.exists}<small>Folder not found</small>{/if}
          </label>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">No projects found in ~/.claude.json.</p>
  {/if}
  <div class="row">
    <button class="primary" onclick={() => finish(chosen)} disabled={busy || !chosen.length}>Save</button>
    <button onclick={() => finish(null)} disabled={busy}>Skip</button>
  </div>
</section>

<style>
  .onboarding {
    max-width: 40rem;
    margin: 0 auto;
    padding-top: var(--s7);
  }
  .page-head {
    margin-bottom: var(--s2);
  }
  ul {
    list-style: none;
    padding: 0;
    margin: var(--s4) 0;
    border-radius: var(--r-md);
    background: var(--panel);
    box-shadow: var(--shadow-1);
    max-height: 50vh;
    overflow: auto;
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  label {
    display: flex;
    gap: var(--s2);
    align-items: center;
    padding: var(--s2) var(--s3);
  }
  span {
    word-break: break-all;
  }
  .missing {
    color: var(--text-2);
  }
  small {
    margin-left: auto;
    white-space: nowrap;
  }
  .row {
    display: flex;
    gap: var(--s2);
  }
</style>
