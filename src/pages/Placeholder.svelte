<script lang="ts">
  let { title }: { title: string } = $props();
</script>

<section>
  <h1>{title}</h1>
  <p>Coming next.</p>
</section>

<style>
  section {
    padding: 0 1.5rem;
  }
  h1 {
    font-size: 1.25rem;
    margin: 0 0 0.5rem;
  }
  p {
    color: var(--muted);
  }
</style>
