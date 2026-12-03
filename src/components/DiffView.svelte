<script lang="ts">
  import { lineDiff } from "../lib/history/diff";

  let { before, after }: { before: string; after: string } = $props();
  const lines = $derived(lineDiff(before, after));
</script>

<pre class="diff">{#each lines as l}<span class={l.op === "+" ? "add" : l.op === "-" ? "del" : ""}>{l.op === "=" ? " " : l.op} {l.line}
</span>{/each}</pre>

<style>
  .diff {
    margin: 0;
    padding: 0.5rem 0;
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: auto;
    max-height: 20rem;
  }
  span {
    display: block;
    padding: 0 0.75rem;
    white-space: pre;
  }
  .add {
    background: var(--add);
  }
  .del {
    background: var(--del);
  }
</style>
