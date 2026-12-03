import { describe, expect, it, vi } from "vitest";
import { keepsSecrets, makeTools, mergeText, sampleOptions, textView, type Proposal, type SampleTool } from "../../src/lib/claude/tools";
import type { Item } from "../../src/lib/scan/model";
import type { Finding } from "../../src/lib/checks";
import { parseFrontmatter } from "../../src/lib/scan/frontmatter";

const S = "/Users/exo/.claude/settings.json";
const A = "/Users/exo/.claude/agents/reviewer.md";
const PH = "‹redacted›";

const item = (o: Partial<Item> & Pick<Item, "id" | "kind" | "name" | "value">): Item => ({ layer: "global", file: S, readonly: false, ...o });

const ENV = item({ id: "env", kind: "setting", name: "env", keyPath: ["env"], value: { TOKEN: "s3cr3t-value", FOO: "1" } });
const MODEL = item({ id: "model", kind: "setting", name: "model", keyPath: ["model"], value: "sonnet" });
const MCP = item({ id: "mcp", kind: "mcp", name: "srv", keyPath: ["mcpServers", "srv"], value: { command: "x", env: { KEY: "abc" } } });
const RO = item({ id: "ro", kind: "setting", name: "theme", keyPath: ["theme"], value: "dark", readonly: true });
const AGENT_TEXT = "---\nname: reviewer\nmodel: sonnet\n---\nUse API_KEY=abcd1234efgh to call.\nReview code.\n";
const AGENT = item({ id: "agent", kind: "agent", name: "reviewer", file: A, value: { frontmatter: {}, body: "" } });
const FINDINGS: Finding[] = [{ check: "x", severity: "warning", itemId: "env", message: "token=abcdef123456 looks odd" }];

const files: Record<string, string> = {
  [S]: JSON.stringify({ env: ENV.value, model: "sonnet", mcpServers: { srv: MCP.value }, theme: "dark" }),
  [A]: AGENT_TEXT,
};

function setup() {
  const onPropose = vi.fn<(p: Proposal) => void>();
  const tools = makeTools(
    () => ({ items: [ENV, MODEL, MCP, RO, AGENT], findings: FINDINGS, read: async (p: string) => files[p] ?? null }),
    onPropose,
    [],
  );
  const tool = (n: string) => tools.find((t) => t.name === n) as SampleTool;
  return { onPropose, tool };
}

describe("claude tools", () => {
  it("read_item redacts env.TOKEN", async () => {
    const { tool } = setup();
    const out = JSON.stringify(await tool("read_item").execute({ item_id: "env" }));
    expect(out).toContain(PH);
    expect(out).not.toContain("s3cr3t-value");
  });

  it("read_item redacts file text of a text item", async () => {
    const { tool } = setup();
    const out = JSON.stringify(await tool("read_item").execute({ item_id: "agent" }));
    expect(out).toContain(PH);
    expect(out).not.toContain("abcd1234efgh");
  });

  it("list_items and list_findings never carry real secrets", async () => {
    const { tool } = setup();
    const all = JSON.stringify([await tool("list_items").execute({}), await tool("list_findings").execute({})]);
    expect(all).not.toContain("s3cr3t-value");
    expect(all).not.toContain("abcdef123456");
    expect(all).toContain("model");
  });

  it("rejects a proposal that sets a secret path and does not call onPropose", async () => {
    const { tool, onPropose } = setup();
    const r = (await tool("propose_change").execute({ item_id: "env", new_value: { TOKEN: "new-secret", FOO: "1" }, reason: "x" })) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/secret/i);
    expect(onPropose).not.toHaveBeenCalled();
  });

  it("a valid proposal keeps the real secret value", async () => {
    const { tool, onPropose } = setup();
    const r = (await tool("propose_change").execute({ item_id: "env", new_value: { TOKEN: PH, FOO: "${FOO_VAR}" }, reason: "use a var" })) as { ok: boolean };
    expect(r.ok).toBe(true);
    const p = onPropose.mock.calls[0][0];
    expect(p.after).toContain("s3cr3t-value");
    expect(p.value).toEqual({ TOKEN: "s3cr3t-value", FOO: "${FOO_VAR}" });
    expect(p.base).toEqual(ENV.value);
    expect(p.keyPath).toEqual(["env"]);
    expect(p.reason).toBe("use a var");
  });

  it("refuses mcp, plugin-like and readonly items", async () => {
    const { tool, onPropose } = setup();
    for (const id of ["mcp", "ro"]) {
      const r = (await tool("propose_change").execute({ item_id: id, new_value: "x", reason: "" })) as { ok: boolean; error: string };
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/cannot be changed/i);
    }
    expect(onPropose).not.toHaveBeenCalled();
  });

  it("proposes a new key in an editable settings file", async () => {
    const { tool, onPropose } = setup();
    const r = (await tool("propose_change").execute({ file: S, key_path: ["effortLevel"], new_value: "high", reason: "r" })) as { ok: boolean };
    expect(r.ok).toBe(true);
    expect(onPropose.mock.calls[0][0]).toMatchObject({ file: S, keyPath: ["effortLevel"], before: "", value: "high", base: undefined });
  });

  it("text proposals restore redacted lines and reject new secrets", async () => {
    const { tool, onPropose } = setup();
    const red = (await tool("read_item").execute({ item_id: "agent" })) as { text: string };
    const ok = (await tool("propose_change").execute({ item_id: "agent", new_value: red.text.replace("Review code.", "Review code carefully."), reason: "r" })) as { ok: boolean };
    expect(ok.ok).toBe(true);
    expect(onPropose.mock.calls[0][0].after).toContain("API_KEY=abcd1234efgh");
    expect(onPropose.mock.calls[0][0].after).toContain("carefully");
    const bad = (await tool("propose_change").execute({ item_id: "agent", new_value: AGENT_TEXT + "password=hunter22\n", reason: "r" })) as { ok: boolean };
    expect(bad.ok).toBe(false);
  });
});

describe("mergeText", () => {
  it("rejects a placeholder with no matching line", () => {
    expect(mergeText("a\nb", `a\nkey=${PH}`).ok).toBe(false);
  });
});

describe("keepsSecrets", () => {
  it("flags a changed sibling next to a kept secret", () => {
    const real = { url: "https://a.example", headers: { Authorization: "Bearer xyz123456789" } };
    expect(keepsSecrets(real, { ...real, url: "https://b.example" })).toBe(true);
  });
  it("is false when nothing else changes or no secret is kept", () => {
    const real = { url: "https://a.example", headers: { Authorization: "Bearer xyz123456789" } };
    expect(keepsSecrets(real, real)).toBe(false);
    expect(keepsSecrets({ url: "a", n: 1 }, { url: "b", n: 1 })).toBe(false);
    expect(keepsSecrets(real, { url: "https://b.example" })).toBe(false);
  });
  it("handles arg flag pairs and text", () => {
    expect(keepsSecrets({ args: ["--token", "abc123", "x"] }, { args: ["--token", "abc123", "y"] })).toBe(true);
    expect(keepsSecrets("API_KEY=abcd1234efgh\nhello", "API_KEY=abcd1234efgh\nbye")).toBe(true);
    expect(keepsSecrets("plain\nhello", "plain\nbye")).toBe(false);
  });
});

describe("sampleOptions", () => {
  it("passes model and effort only when set", () => {
    expect(sampleOptions({ modelTier: "quick" })).toEqual({ modelTier: "quick" });
    expect(sampleOptions({ modelTier: "default", model: "claude-sonnet-5-5", effort: "high" })).toEqual({ modelTier: "default", model: "claude-sonnet-5-5", effort: "high" });
    expect(sampleOptions({ modelTier: "complex", model: "" })).toEqual({ modelTier: "complex" });
  });
});

describe("unparsed files and secret frontmatter", () => {
  const BAD = "/Users/exo/work/app/.claude/settings.json";
  const BAD_TEXT = '{\n  "env": {"DB_PASS": "hunter2"},,\n  "model": "opus"\n}\n';
  const bad = item({ id: "bad", kind: "setting", name: "settings.json", file: BAD, value: null, error: `invalid-json: Unexpected token ',', ..."hunter2"},," is not valid JSON` });
  const AG = "/Users/exo/.claude/agents/db.md";
  const AG_TEXT = "---\nname: db\nmcpServers:\n  x:\n    env:\n      DB_PASS: hunter2\n---\nQuery the db.\n";
  const parsed = parseFrontmatter(AG_TEXT);
  const agent = item({ id: "db", kind: "agent", name: "db", file: AG, value: parsed.ok ? { frontmatter: parsed.data, body: parsed.body } : null });
  const findings: Finding[] = [{ check: "invalid-json", severity: "error", itemId: "bad", message: bad.error! }];
  const fs: Record<string, string> = { [BAD]: BAD_TEXT, [AG]: AG_TEXT };

  function setup2() {
    const onPropose = vi.fn<(p: Proposal) => void>();
    const tools = makeTools(() => ({ items: [bad, agent], findings, read: async (p: string) => fs[p] ?? null }), onPropose, []);
    return { onPropose, tool: (n: string) => tools.find((t) => t.name === n) as SampleTool };
  }

  it("never sends an invalid JSON file or its parse error to Claude", async () => {
    const { tool, onPropose } = setup2();
    const all = JSON.stringify([
      await tool("read_item").execute({ item_id: "bad" }),
      await tool("list_items").execute({}),
      await tool("list_findings").execute({}),
    ]);
    expect(all).not.toContain("hunter2");
    expect(all).toContain("invalid-json");
    const r = (await tool("propose_change").execute({ item_id: "bad", new_value: '{"model": "opus"}', reason: "" })) as { ok: boolean; error: string };
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toMatch(/Fix the JSON in the editor first/);
    expect(onPropose).not.toHaveBeenCalled();
  });

  it("sends secret frontmatter only structured and redacted, and refuses proposals", async () => {
    const { tool, onPropose } = setup2();
    const out = (await tool("read_item").execute({ item_id: "db" })) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toContain("hunter2");
    expect(out.text).toBeUndefined();
    expect(out.frontmatter).toEqual({ name: "db", mcpServers: PH });
    expect(JSON.stringify(await tool("list_items").execute({}))).not.toContain("hunter2");
    expect(out.body).toBe("Query the db.\n");
    const r = (await tool("propose_change").execute({ item_id: "db", new_value: AG_TEXT.replace("Query", "Ask"), reason: "" })) as { ok: boolean; error: string };
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Edit this file in the editor/);
    expect(onPropose).not.toHaveBeenCalled();
  });
});

describe("frontmatter and preview leak paths", () => {
  const F = "/Users/exo/.claude/agents";
  const flows = [
    "---\nname: a\nenv: {DB_PASS: hunter2}\n---\nbody\n",
    '---\nname: a\nmcpServers: {"x": {"env": {"DB_PASS": "hunter2"}}}\n---\nbody\n',
    "---\nname: a\nmcpServers: [{env: {DB_PASS: hunter2}}]\n---\nbody\n",
    "---\nname: a\nmcpServers:\n  - env: {DB_PASS: hunter2}\n---\nbody\n",
    "---\nname: a\n# DB_PASS: hunter2\n---\nbody\n",
  ];
  const MEM = "/Users/exo/work/app/CLAUDE.md";
  const MEM_TEXT = "---\nenv:\n  DB: hunter2\n---\n# App\n";
  const EXT = "/Users/exo/Library/Application Support/Claude/Claude Extensions Settings/ext-a.json";
  const files: Record<string, string> = { [MEM]: MEM_TEXT, [EXT]: '{"userConfig": {"conn": "hunter2"}}', [S]: JSON.stringify({ model: "sonnet" }) };
  flows.forEach((t, n) => (files[`${F}/f${n}.md`] = t));
  const agents = flows.map((_, n) => item({ id: `f${n}`, kind: "agent", name: `f${n}`, file: `${F}/f${n}.md`, value: { frontmatter: {}, body: "body\n" } }));
  const mem = item({ id: "mem", kind: "memory", name: "CLAUDE.md", file: MEM, layer: "project-shared", value: MEM_TEXT });
  const ext = item({ id: "ext", kind: "extension", name: "ext-a", file: EXT, layer: "desktop", readonly: true, value: { userConfig: { conn: "hunter2" } }, sources: [{ file: EXT, value: { userConfig: { token: "hunter2" } } }] });
  const bad = item({ id: "bad", kind: "setting", name: "settings.json", file: "/x/settings.json", value: null, error: "invalid-json: x" });
  const onPropose = vi.fn<(p: Proposal) => void>();
  const tools = makeTools(() => ({ items: [...agents, mem, ext, bad, MODEL], findings: [], read: async (p: string) => files[p] ?? null }), onPropose, []);
  const tool = (n: string) => tools.find((t) => t.name === n) as SampleTool;

  it("hides flow collections, nested list maps and comments, and refuses proposals", async () => {
    for (const a of agents) {
      const out = (await tool("read_item").execute({ item_id: a.id })) as Record<string, unknown>;
      expect(JSON.stringify(out), a.id).not.toContain("hunter2");
      expect(out.text, a.id).toBeUndefined();
      expect(out.editable, a.id).toBe(false);
      const r = (await tool("propose_change").execute({ item_id: a.id, new_value: "---\nname: a\n---\nnew\n", reason: "" })) as { ok: boolean };
      expect(r.ok, a.id).toBe(false);
    }
    expect(onPropose).not.toHaveBeenCalled();
  });

  it("memory previews go through the frontmatter path", async () => {
    const out = JSON.stringify(await tool("list_items").execute({ kind: "memory" }));
    expect(out).not.toContain("hunter2");
    expect(out).toContain(PH);
  });

  it("reports editable only for what propose_change accepts", async () => {
    const list = (await tool("list_items").execute({})) as { items: { id: string; editable: boolean }[] };
    const ed = Object.fromEntries(list.items.map((i) => [i.id, i.editable]));
    expect(ed).toMatchObject({ bad: false, ext: false, f0: false, mem: false, model: true });
    expect(((await tool("read_item").execute({ item_id: "bad" })) as { editable: boolean }).editable).toBe(false);
  });

  it("extension items get a summary and never content", async () => {
    const out = (await tool("read_item").execute({ item_id: "ext" })) as Record<string, unknown>;
    expect(out).toMatchObject({ id: "ext", kind: "extension", name: "ext-a", file: EXT, readonly: true, editable: false });
    expect(JSON.stringify([out, await tool("list_items").execute({ kind: "extension" })])).not.toContain("hunter2");
  });
});

describe("textView", () => {
  it("keeps plain frontmatter as line-redacted text", () => {
    expect(textView("---\nname: a\ntools: Read, Grep\n---\nbody\n")).toEqual({ ok: true, secret: false, comments: false, text: "---\nname: a\ntools: Read, Grep\n---\nbody\n" });
  });
});

describe("scalar flow lists and comments", () => {
  const T = "/Users/exo/.claude/agents/t.md";
  const C = "/Users/exo/.claude/agents/c.md";
  const TEXT = '---\nname: t\ntools: [Read, Grep, "Bash(git:*)"]\n---\nDo it.\n';
  const CTEXT = "---\nname: c\n  # reviewed by Exo\n---\nDo it.\n";
  const ag = item({ id: "t", kind: "agent", name: "t", file: T, value: { frontmatter: {}, body: "" } });
  const cm = item({ id: "c", kind: "agent", name: "c", file: C, value: { frontmatter: {}, body: "" } });
  const fs: Record<string, string> = { [T]: TEXT, [C]: CTEXT };
  const onPropose = vi.fn<(p: Proposal) => void>();
  const tools = makeTools(() => ({ items: [ag, cm], findings: [], read: async (p: string) => fs[p] ?? null }), onPropose, []);
  const tool = (n: string) => tools.find((x) => x.name === n) as SampleTool;

  it("a plain flow list stays visible and proposable", async () => {
    const out = (await tool("read_item").execute({ item_id: "t" })) as { text: string; editable: boolean };
    expect(out.editable).toBe(true);
    expect(out.text).toContain('tools: [Read, Grep, "Bash(git:*)"]');
    const r = (await tool("propose_change").execute({ item_id: "t", new_value: out.text.replace("Do it.", "Do it well."), reason: "" })) as { ok: boolean };
    expect(r.ok).toBe(true);
    expect(onPropose.mock.calls[0][0].after).toBe(TEXT.replace("Do it.", "Do it well."));
  });

  it("commented frontmatter is hidden, not editable and refused", async () => {
    const calls = onPropose.mock.calls.length;
    const out = (await tool("read_item").execute({ item_id: "c" })) as { text: string; editable: boolean };
    expect(out.text).not.toContain("reviewed by");
    expect(out.editable).toBe(false);
    const r = (await tool("propose_change").execute({ item_id: "c", new_value: out.text.replace("Do it.", "Do."), reason: "" })) as { ok: boolean; error: string };
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/comments in its frontmatter/);
    expect(onPropose.mock.calls.length).toBe(calls);
  });

  it("only secret-looking comments or non-scalar flow lists mark the file secret", () => {
    expect(textView("---\nname: a\n# plain note\n---\nb\n")).toMatchObject({ secret: false, comments: true, text: "---\nname: a\n---\nb\n" });
    expect(textView("---\nname: a\n# DB_PASS: hunter2\n---\nb\n")).toMatchObject({ secret: true });
    expect(textView("---\ntools: [Read, Grep]\n---\nb\n")).toMatchObject({ secret: false, comments: false });
    for (const v of ["[Read, [Grep]]", "[a: b]", "[DB : hunter2]", "[a.b: x]"] as const) expect(textView(`---\ntools: ${v}\n---\nb\n`), v).toMatchObject({ secret: true, frontmatter: { tools: PH } });
  });
});

describe("CRLF frontmatter", () => {
  const cases = [
    "---\r\nname: a\r\nenv:\r\n  DB: hunter2\r\n---\r\nbody\r\n",
    "---\r\nname: a\r\nenv: {DB: hunter2}\r\n---\r\nbody\r\n",
    "---\r\nname: a\r\nmcpServers:\r\n  x:\r\n    env:\r\n      DB: hunter2\r\n---\r\nbody\r\n",
    '---\r\nname: a\r\nmcpServers: {"x": {"env": {"DB": "hunter2"}}}\r\n---\r\nbody\r\n',
    "---\r\nname: a\r\nmcpServers: [{env: {DB: hunter2}}]\r\n---\r\nbody\r\n",
    "---\r\nname: a\r\n# DB_PASS: hunter2\r\n---\r\nbody\r\n",
  ];
  const F = "/Users/exo/.claude/agents";
  const agents = cases.map((_, n) => item({ id: `c${n}`, kind: "agent", name: `c${n}`, file: `${F}/c${n}.md`, value: { frontmatter: {}, body: "" } }));
  const onPropose = vi.fn<(p: Proposal) => void>();
  const tools = makeTools(() => ({ items: agents, findings: [], read: async (p: string) => cases[Number(/c(\d)\.md$/.exec(p)?.[1])] ?? null }), onPropose, []);
  const tool = (n: string) => tools.find((x) => x.name === n) as SampleTool;

  it("never sends CRLF leak fixtures and refuses proposals", async () => {
    for (const a of agents) {
      const out = (await tool("read_item").execute({ item_id: a.id })) as Record<string, unknown>;
      expect(JSON.stringify(out), a.id).not.toContain("hunter2");
      expect(out.text, a.id).toBeUndefined();
      expect(out.editable, a.id).toBe(false);
      const r = (await tool("propose_change").execute({ item_id: a.id, new_value: "---\r\nname: a\r\n---\r\nnew\r\n", reason: "" })) as { ok: boolean };
      expect(r.ok, a.id).toBe(false);
    }
    expect(JSON.stringify(await tool("list_items").execute({}))).not.toContain("hunter2");
    expect(onPropose).not.toHaveBeenCalled();
  });
});

describe("lone CR line endings", () => {
  const cases = [
    "---\nname: a\nenv:\r  DB: hunter2\n---\nbody\n",
    "---\r\nname: a\r\nenv:\r  DB: hunter2\r\n---\r\nbody\r\n",
    "---\rname: a\renv:\r  DB: hunter2\r---\rbody\r",
    "# notes\rDB: hunter2\n",
    "---\nname: a\nenv:\u2028  DB: hunter2\n---\nbody\n",
    "---\nname: a\nenv:\u2029  DB: hunter2\n---\nbody\n",
    "---\nname: a\nenv:\u0085  DB: hunter2\n---\nbody\n",
  ];
  const F = "/Users/exo/.claude/agents";
  const agents = cases.map((_, n) => item({ id: `r${n}`, kind: "agent", name: `r${n}`, file: `${F}/r${n}.md`, value: { frontmatter: {}, body: "" } }));
  const onPropose = vi.fn<(p: Proposal) => void>();
  const tools = makeTools(() => ({ items: agents, findings: [], read: async (p: string) => cases[Number(/r(\d)\.md$/.exec(p)?.[1])] ?? null }), onPropose, []);
  const tool = (n: string) => tools.find((x) => x.name === n) as SampleTool;

  it("sends nothing from the file and refuses proposals", async () => {
    for (const a of agents) {
      const out = (await tool("read_item").execute({ item_id: a.id })) as Record<string, unknown>;
      expect(JSON.stringify(out), a.id).not.toContain("hunter2");
      expect(out, a.id).toMatchObject({ editable: false, error: "unsupported line endings" });
      expect(out.text ?? out.frontmatter ?? out.body, a.id).toBeUndefined();
      const r = (await tool("propose_change").execute({ item_id: a.id, new_value: "---\nname: a\n---\nnew\n", reason: "" })) as { ok: boolean; error: string };
      expect(r, a.id).toEqual({ ok: false, error: "This file has unusual line endings. Edit it in the editor." });
    }
    const list = (await tool("list_items").execute({})) as { items: Record<string, unknown>[] };
    expect(JSON.stringify(list)).not.toContain("hunter2");
    for (const i of list.items) expect(i).toMatchObject({ editable: false, error: "unsupported line endings" });
    expect(list.items.every((i) => !("preview" in i))).toBe(true);
    expect(onPropose).not.toHaveBeenCalled();
  });
});

describe("explicit-key and colon flow items", () => {
  it("hides the key whole and marks the file secret", () => {
    for (const v of ["[x, ? DB : hunter2]", "[?DB]", "[x, a:\tb]", "[x, a:]", "[x, my DB: hunter2]", '[x, "DB":"hunter2"]', "[x, 'DB':'hunter2']", '[x, "DB" :"hunter2"]']) {
      const tv = textView(`---\ntools: ${v}\n---\nb\n`);
      expect(tv, v).toMatchObject({ secret: true, frontmatter: { tools: PH } });
      expect(JSON.stringify(tv), v).not.toContain("hunter2");
    }
    expect(textView('---\ntools: [Read, "Bash(git:*)", a:b]\n---\nb\n')).toMatchObject({ secret: false });
  });
});
