<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href } from "../lib/router.svelte";
  import type { Entry } from "../lib/history/store";
  import { overview } from "../lib/views/overview";
  import { relativeTime, shortPath, sourceLabel } from "../lib/views/timeline";
  import Icon from "./Icon.svelte";

  const o = $derived(overview(app.findings, app.items));
  const home = $derived(app.host.home);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  // With no scan, no findings is not "all clear".
  const blocked = $derived(Boolean(app.unavailable["Config scan"] || app.unavailable.Checks));

  let entries = $state.raw<Entry[] | null>(null);
  let seq = 0;

  // Every refresh and drift tick reassigns items, so this also picks up new entries.
  $effect(() => {
    void app.items;
    void load();
  });

  async function load() {
    const n = ++seq;
    const next = await app.store.entries().catch(() => null);
    if (n !== seq) return; // a newer load started; drop this stale result
    if (next?.length !== entries?.length || next?.[0]?.id !== entries?.[0]?.id) entries = next;
  }
</script>

<div class="page">
  <div class="page-head">
    {#if o.errors || o.warnings}
      <h1>{plural(o.errors, "error")} · {plural(o.warnings, "warning")}</h1>
    {:else if blocked}
      <h1>Checks didn't run</h1>
    {:else}
      <h1 class="clear"><Icon name="check" size={20} /> All clear</h1>
    {/if}
  </div>
  {#if !o.errors && !o.warnings}
    <p class="muted">{blocked ? "See the banner above for why." : "No errors or warnings in your config."}</p>
  {/if}

  {#each o.groups as g (g.check)}
    <section>
      <h2 class="muted">{g.check}</h2>
      <ul>
        {#each g.rows as r}
          <li>
            <span class="dot {r.severity}" role="img" aria-label={r.severity}></span>
            {#if r.exists}<a class="name" href={href("home", r.itemId)}>{r.name}</a>{:else}<span class="name">{r.name}</span>{/if}
            <span class="muted message">{r.message}</span>
            {#if r.file}<span class="faint path" title={r.file}>{shortPath(r.file, home)}</span>{/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}

  {#if entries?.length}
    <section>
      <h2 class="muted">Recent changes</h2>
      <ul>
        {#each entries.slice(0, 5) as e (e.id)}
          <li class="muted">
            <span class="message">
              {sourceLabel(e)} · {relativeTime(e.ts, Date.now())} · {e.files.length === 1 ? shortPath(e.files[0].path, home) : `${e.files.length} files`}
            </span>
          </li>
        {/each}
      </ul>
      <a href={href("timeline")}>View all</a>
    </section>
  {/if}
</div>

<style>
  .clear {
    display: flex;
    align-items: center;
    gap: var(--s2);
    color: var(--ok);
  }
  section {
    margin-top: var(--s5);
  }
  h2 {
    font-size: var(--t-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: 0 0 var(--s2);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: var(--s1) 0;
    min-width: 0;
  }
  li > * {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    flex: none;
    max-width: 40%;
    font-weight: 500;
  }
  .message {
    flex: 1;
  }
  .path {
    flex: 0 1 auto;
    max-width: 35%;
  }
  a {
    color: var(--link);
  }
</style>
