<script lang="ts">
  import { app } from "../lib/state.svelte";

  let chosen = $state<string[]>(app.suggestions.filter((s) => s.exists).map((s) => s.path));
  let busy = $state(false);

  const finish = async (projects: string[] | null) => {
    busy = true;
    await app.finishOnboarding(projects);
  };
</script>

<section>
  <h1>Pick projects to track</h1>
  <p>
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
  section {
    max-width: 40rem;
    margin: 0 auto;
    padding: 3rem 1.5rem;
  }
  h1 {
    font-size: 1.4rem;
    margin: 0 0 0.5rem;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 1rem 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
    max-height: 50vh;
    overflow: auto;
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    padding: 0.4rem 0.75rem;
  }
  span {
    word-break: break-all;
  }
  .missing {
    color: var(--muted);
  }
  small {
    margin-left: auto;
    white-space: nowrap;
  }
  .muted {
    color: var(--muted);
  }
  .row {
    display: flex;
    gap: 0.5rem;
  }
</style>
