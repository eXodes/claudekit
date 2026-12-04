<script lang="ts">
  import { lineDiff } from "../lib/history/diff";

  let { before, after }: { before: string; after: string } = $props();
  const lines = $derived(lineDiff(before, after));
</script>

<pre class="diff">{#each lines as l}<span class={l.op === "+" ? "add" : l.op === "-" ? "del" : ""}>{l.op === "=" ? " " : l.op} {l.line}
</span>{/each}</pre>

<style>
  .diff {
    padding: var(--s2) 0;
    font: var(--t-sm)/1.5 var(--mono);
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    max-height: 20rem;
  }
  span {
    display: block;
    padding: 0 var(--s3);
    white-space: pre;
  }
  .add {
    background: var(--add);
  }
  .del {
    background: var(--del);
  }
</style>
