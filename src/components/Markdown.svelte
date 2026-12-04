<script lang="ts">
  import { markdown, type Inline } from "../lib/views/markdown";

  let { text }: { text: string } = $props();
  const blocks = $derived(markdown(text));
</script>

{#snippet spans(nodes: Inline[])}
  {#each nodes as n}
    {#if n.t === "text"}{n.v}
    {:else if n.t === "code"}<code>{n.v}</code>
    {:else if n.t === "strong"}<strong>{@render spans(n.c)}</strong>
    {:else if n.t === "em"}<em>{@render spans(n.c)}</em>
    {:else if n.t === "link"}<a href={n.href} target="_blank" rel="noopener noreferrer">{@render spans(n.c)}</a>{/if}
  {/each}
{/snippet}

<div class="md">
  {#each blocks as b}
    {#if b.t === "p"}<p>{@render spans(b.c)}</p>
    {:else if b.t === "h"}<p class="h">{@render spans(b.c)}</p>
    {:else if b.t === "pre"}<pre>{b.v}</pre>
    {:else if b.t === "ul"}<ul>{#each b.items as it}<li>{@render spans(it)}</li>{/each}</ul>
    {:else}<ol start={b.start}>{#each b.items as it}<li>{@render spans(it)}</li>{/each}</ol>{/if}
  {/each}
</div>

<style>
  .md {
    display: grid;
    gap: var(--s3);
    min-width: 0;
  }
  p,
  ul,
  ol,
  pre {
    margin: 0;
  }
  p {
    white-space: pre-line;
  }
  /* Headings in a chat answer read as section labels, not page titles. */
  .h {
    font-weight: 600;
  }
  ul,
  ol {
    padding-left: var(--s5);
    display: grid;
    gap: var(--s1);
  }
  code {
    padding: 0 var(--s1);
    border-radius: var(--r-sm);
    background: var(--panel);
    word-break: break-word;
  }
  pre {
    white-space: pre-wrap;
  }
  a {
    color: var(--link);
  }
</style>
