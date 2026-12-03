<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href } from "../lib/router.svelte";
  import { graph, type Node } from "../lib/views/graph";
  import { layout } from "../lib/views/layout";
  import { representative } from "../lib/views/nodeItem";
  import { truncate } from "../lib/views/format";

  const ROWS = 4;
  const ROW_H = 120;
  const MIN_W = 320;
  const base = (p: string) => p.slice(p.lastIndexOf("/") + 1) || p;

  // null = follow the default (first tracked project); "" = all projects
  let choice = $state<string | null>(null);
  let width = $state(800);
  let box: HTMLDivElement;

  const project = $derived(choice !== null && (choice === "" || app.prefs.projects.includes(choice)) ? choice : (app.prefs.projects[0] ?? ""));
  const filter = $derived(project ? { project } : {});
  const g = $derived(graph(app.items, filter));
  const pos = $derived(layout(g, width));
  const edgeKinds = $derived(new Set(g.edges.map((e) => e.kind)));

  $effect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.max(MIN_W, Math.floor(entry.contentRect.width));
      if (w !== width) width = w;
    });
    ro.observe(box);
    return () => ro.disconnect();
  });

  function slotWidth(n: Node) {
    const same = g.nodes.filter((x) => x.group === n.group).length;
    return width / same;
  }
  const label = (n: Node) => truncate(n.label, Math.max(4, Math.floor(slotWidth(n) / 7)));
  const target = (n: Node) => representative(app.items, n.id, project || undefined)?.id;
</script>

<div class="page">
  <header>
    <h1>Map</h1>
    <label>
      Project
      <select value={project} onchange={(e) => (choice = e.currentTarget.value)}>
        <option value="">All projects</option>
        {#each app.prefs.projects as p}<option value={p}>{base(p)}</option>{/each}
      </select>
    </label>
  </header>

  <div class="box" bind:this={box}>
    <svg {width} height={ROWS * ROW_H} role="img" aria-label="Connections between layers, projects, plugins and MCP servers">
      {#each g.edges as e}
        {@const a = pos[e.from]}
        {@const b = pos[e.to]}
        {#if a && b}<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class={e.kind} />{/if}
      {/each}
      {#each g.nodes as n (n.id)}
        {@const p = pos[n.id]}
        {@const id = target(n)}
        <g transform="translate({p.x} {p.y})" class="node {n.group}">
          {#if id}
            <a href={href("home", id)} aria-label="{n.label}, open on Home">
              <title>{n.label}</title>
              <circle r="9" />
              <text y="26" text-anchor="middle">{label(n)}</text>
            </a>
          {:else}
            <title>{n.label}</title>
            <circle r="9" class="dim" />
            <text y="26" text-anchor="middle">{label(n)}</text>
          {/if}
        </g>
      {/each}
    </svg>
  </div>

  {#if !g.nodes.length}<p class="muted">Nothing to show for this selection.</p>{/if}
  <ul class="legend">
    <li><span class="sw provides"></span> provides</li>
    {#if edgeKinds.has("overrides")}<li><span class="sw overrides"></span> overrides</li>{/if}
    {#if edgeKinds.has("duplicates")}<li><span class="sw duplicates"></span> duplicates</li>{/if}
  </ul>
</div>

<style>
  .page {
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    padding: 0 1.5rem 2rem;
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 1rem;
    margin-bottom: 0.5rem;
  }
  h1 {
    font-size: 1.25rem;
    margin: 0;
  }
  select {
    font: inherit;
    margin-left: 0.4rem;
    padding: 0.2rem 0.4rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--panel);
    color: var(--text);
  }
  .box {
    overflow-x: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
  }
  svg {
    display: block;
  }
  line {
    stroke: var(--muted);
    stroke-width: 1.5;
  }
  line.overrides {
    stroke: var(--accent);
    stroke-dasharray: 6 3;
  }
  line.duplicates {
    stroke: var(--warn);
    stroke-dasharray: 2 3;
  }
  circle {
    fill: var(--side);
    stroke: var(--muted);
    stroke-width: 2;
  }
  .layer circle {
    stroke: var(--accent);
  }
  .project circle {
    stroke: var(--text);
  }
  .plugin circle {
    stroke: var(--warn);
  }
  circle.dim {
    opacity: 0.6;
  }
  a:hover circle,
  a:focus-visible circle {
    fill: var(--sel);
  }
  a {
    outline: none;
  }
  text {
    font-size: 11px;
    fill: var(--text);
  }
  .muted {
    color: var(--muted);
  }
  .legend {
    display: flex;
    gap: 1rem;
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    color: var(--muted);
  }
  .sw {
    display: inline-block;
    width: 1.5rem;
    border-top: 2px solid var(--muted);
    vertical-align: middle;
  }
  .sw.overrides {
    border-top: 2px dashed var(--accent);
  }
  .sw.duplicates {
    border-top: 2px dotted var(--warn);
  }
</style>
