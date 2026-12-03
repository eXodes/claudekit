import { describe, expect, it, vi } from "vitest";
import { keepsSecrets, makeTools, mergeText, sampleOptions, type Proposal, type SampleTool } from "../../src/lib/claude/tools";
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
