<script module lang="ts">
  export type IconName = "home" | "map" | "table" | "clock" | "sparkle" | "gear" | "chevron" | "check" | "search" | "history";
</script>

<script lang="ts">
  let { name, size = 16 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if name === "home"}
    <path d="M2.5 7 8 2.5 13.5 7v6.5h-4v-4h-3v4h-4z" />
  {:else if name === "map"}
    <path d="M1.5 3.5 5.5 2l5 1.5 4-1.5v10.5l-4 1.5-5-1.5-4 1.5zM5.5 2v10.5M10.5 3.5V14" />
  {:else if name === "table"}
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M2 6h12M2 9.5h12M6.5 6v7.5" />
  {:else if name === "clock"}
    <circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" />
  {:else if name === "sparkle"}
    <path d="M8 1.5c.5 3.5 2 5 5.5 6.5-3.5 1.5-5 3-5.5 6.5-.5-3.5-2-5-5.5-6.5 3.5-1.5 5-3 5.5-6.5z" />
  {:else if name === "gear"}
    <circle cx="8" cy="8" r="2" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" />
  {:else if name === "chevron"}
    <path d="m6 3.5 4.5 4.5L6 12.5" />
  {:else if name === "check"}
    <path d="m3 8.5 3 3 7-7" />
  {:else if name === "search"}
    <circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" />
  {:else if name === "history"}
    <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2v2.5H5M8 5v3l2 1.5" />
  {/if}
</svg>

<style>
  svg {
    flex: none;
  }
</style>
