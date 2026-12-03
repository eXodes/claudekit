<script module lang="ts">
  import type { Proposal } from "../lib/claude/tools";

  type Turn = {
    id: number;
    prompt: string;
    text: string;
    status: "running" | "done" | "stopped" | "error";
    error?: string;
    model?: string;
    truncated?: boolean;
    proposals: Proposal[];
    rejected: string[];
  };

  // Kept at module level so the conversation, Stop and a refusal survive a trip to another page.
  let turns = $state<Turn[]>([]);
  let nextId = 0;
  let blocked = $state(false);
  let controller: AbortController | null = null;
</script>

<script lang="ts">
  import { app } from "../lib/state.svelte";
  import { href, route } from "../lib/router.svelte";
  import { getSample, type Sample, type SampleError, type SampleMessage } from "../lib/platform/claude";
  import { makeTools, sampleOptions } from "../lib/claude/tools";
  import ProposalCard from "../components/ProposalCard.svelte";

  const INSTRUCTIONS = `You are the assistant inside ClaudeKit, a Mac app for viewing and editing Claude Code and Claude Desktop configuration.
Use the tools to look at the user's config: list_items, read_item and list_findings. Secrets are replaced by ‹redacted›. Never ask for them.
To suggest an edit, call propose_change. The user sees each proposal as a diff card and decides whether to apply it. You cannot write files yourself. Keep ‹redacted› exactly where it appears so the real value is kept.
Plugins, skills, MCP servers and extensions cannot be edited here. For those, tell the user which action to use on the item (add, remove, enable, disable).
Answer in plain text with short paragraphs or simple lists. Refer to items by name and file.`;

  let sample = $state<Sample | null | undefined>(undefined);
  getSample().then((s) => (sample = s));

  let input = $state("");
  const running = $derived(turns.some((t) => t.status === "running"));
  const scoped = $derived(route.param ? app.items.find((i) => i.id === route.param) : undefined);

  function messages(prompt: string): SampleMessage[] {
    const out: SampleMessage[] = [];
    for (const t of turns.slice(0, -1))
      if (t.text) out.push({ role: "user", content: t.prompt }, { role: "assistant", content: t.text });
    const scope = scoped ? `\n\nThe user opened this from the item "${scoped.name}" (${scoped.kind}, id ${scoped.id}, file ${scoped.file}). Start there.` : "";
    out.push({ role: "user", content: `${INSTRUCTIONS}${scope}\n\nUser request:\n${prompt}` });
    return out;
  }

  async function send() {
    const prompt = input.trim();
    if (!prompt || running || !sample || blocked) return;
    input = "";
    turns.push({ id: nextId++, prompt, text: "", status: "running", proposals: [], rejected: [] });
    const t = turns[turns.length - 1];
    const ctl = (controller = new AbortController());
    const tools = makeTools(() => ({ items: app.items, findings: app.findings, read: (p) => app.host.read(p) }), (p) => t.proposals.push(p), app.prefs.redactPatterns).map((tool) =>
      tool.name !== "propose_change"
        ? tool
        : {
            ...tool,
            async execute(i: unknown) {
              const r = (await tool.execute(i)) as { ok: boolean; error?: string };
              if (!r.ok && r.error) t.rejected.push(r.error);
              return r;
            },
          },
    );
    try {
      const r = await sample(messages(prompt), { ...sampleOptions(app.prefs.claude), tools, signal: ctl.signal, cache: false, onText: (u) => (t.text = u.text) });
      Object.assign(t, { text: r.text, truncated: r.truncated, model: r.modelApplied, status: "done" });
    } catch (e) {
      const err = (e ?? {}) as SampleError;
      if (typeof err.text === "string" && err.text) t.text = err.text;
      if (ctl.signal.aborted) t.status = "stopped";
      else {
        t.status = "error";
        if (err.code === "not_granted") blocked = true;
        t.error =
          err.code === "not_granted" ? "Claude is not allowed for this app." : err.code === "rate_limited" ? "Claude is busy. Try again in a minute." : (err.message ?? String(e));
      }
    } finally {
      if (controller === ctl) controller = null;
    }
  }

  function onkey(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send();
    }
  }
</script>

<div class="page">
  <header>
    <h1>Ask Claude</h1>
    {#if turns.length}<button onclick={() => (turns = [])} disabled={running}>New conversation</button>{/if}
  </header>

  {#if sample === null}
    <p class="muted">Claude is not available here, so Ask Claude is off. Local checks still run.</p>
  {:else}
    {#if scoped}
      <p class="scope">About <strong>{scoped.name}</strong> <code>{scoped.file}</code> <a href={href("ask")}>Clear</a></p>
    {/if}
    {#if !turns.length}
      <p class="muted">Ask for a review of your config, or describe a change. Claude proposes changes as cards. Nothing is written until you apply one.</p>
    {/if}

    <div class="log">
      {#each turns as t (t.id)}
        <div class="you">{t.prompt}</div>
        <div class="answer">
          {#if t.text}<p class="text">{t.text}</p>{:else if t.status === "running"}<p class="muted">Thinking…</p>{/if}
          {#each t.rejected as r}<p class="warn">A proposed change was refused: {r}</p>{/each}
          {#each t.proposals as p}<ProposalCard proposal={p} prompt={t.prompt} />{/each}
          {#if t.status === "stopped"}<p class="muted">Stopped.</p>{/if}
          {#if t.truncated}<p class="muted">The answer was cut short.</p>{/if}
          {#if t.error}<p class="bad">{t.error}</p>{/if}
          {#if t.model}<small class="muted">{t.model}</small>{/if}
        </div>
      {/each}
    </div>

    {#if blocked}
      <p class="muted">Claude is not allowed for this app, so Ask Claude is off.</p>
    {:else}
      <div class="compose">
        <textarea bind:value={input} onkeydown={onkey} rows="3" placeholder="Ask about your config or describe a change" disabled={sample === undefined}></textarea>
        {#if running}
          <button onclick={() => controller?.abort()}>Stop</button>
        {:else}
          <button class="primary" onclick={send} disabled={!input.trim() || !sample}>Send</button>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .page {
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    padding: 0 1.5rem 2rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    max-width: 52rem;
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  h1 {
    font-size: 1.25rem;
    margin: 0;
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
  }
  .warn {
    color: var(--warn);
  }
  .bad {
    color: var(--err);
  }
  .scope code {
    color: var(--muted);
    font-size: 12px;
  }
  .scope a {
    color: var(--accent);
    margin-left: 0.4rem;
  }
  .log {
    display: grid;
    gap: 0.75rem;
  }
  .you {
    justify-self: end;
    max-width: 80%;
    padding: 0.4rem 0.75rem;
    border-radius: 8px;
    background: var(--sel);
    white-space: pre-wrap;
  }
  .answer {
    display: grid;
    gap: 0.5rem;
  }
  .text {
    white-space: pre-wrap;
  }
  .compose {
    display: flex;
    gap: 0.5rem;
    align-items: flex-end;
    position: sticky;
    bottom: 0;
    padding-top: 0.5rem;
    background: var(--bg);
  }
  textarea {
    flex: 1;
    resize: vertical;
  }
</style>
