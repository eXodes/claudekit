import { describe, expect, it } from "vitest";
import { isSecretPath, mergeProposal, redactText, redactValue } from "../../src/lib/claude/redact";

const R = "‹redacted›";

describe("isSecretPath", () => {
  it("matches env/headers descendants and key-rule segments", () => {
    expect(isSecretPath(["mcpServers", "x", "env", "T"])).toBe(true);
    expect(isSecretPath(["mcpServers", "x", "headers", "X-Any"])).toBe(true);
    expect(isSecretPath(["a", "apiKey"])).toBe(true);
    expect(isSecretPath(["a", "PASSWORD", "nested"])).toBe(true);
    expect(isSecretPath(["a", "model"])).toBe(false);
    expect(isSecretPath(["env"])).toBe(false);
    expect(isSecretPath(["a", "custom"], ["^cust"])).toBe(true);
  });
});

describe("redactValue", () => {
  it("redacts env leaves and key-named strings", () => {
    expect(redactValue({ env: { API_KEY: "abc", N: "v" }, model: "opus", apiToken: "t" })).toEqual({
      env: { API_KEY: R, N: R },
      model: "opus",
      apiToken: R,
    });
  });
  it("redacts args and urls", () => {
    expect(redactValue({ args: ["--api-key=sk-abc", "-y"] })).toEqual({ args: [`--api-key=${R}`, "-y"] });
    expect(redactValue({ url: "https://u:p@h/x?token=t&a=1" })).toEqual({ url: `https://${R}@h/x?token=${R}&a=1` });
  });
  it("redacts value-rule prefixes under any key and leaves non-strings", () => {
    expect(redactValue({ note: "x sk-abcdefghij1 y", n: 5, b: true, z: null })).toEqual({
      note: `x ${R} y`,
      n: 5,
      b: true,
      z: null,
    });
  });
  it("applies extra patterns", () => {
    expect(redactValue({ cust: "v" }, [], ["^cust"])).toEqual({ cust: R });
  });
});

describe("redactText", () => {
  it("redacts known prefixes", () => {
    for (const t of ["ghp_" + "a1".repeat(10), "gho_abcdefgh12", "github_pat_11AAAA_bbbbbb", "xoxb-1234-abcdefgh", "AKIAABCDEFGH1234", "glpat-abcdefgh1234"])
      expect(redactText(`use ${t} now`)).toBe(`use ${R} now`);
  });
  it("keeps short or embedded lookalikes", () => {
    expect(redactText("task-abcdefghijkl sk-abc")).toBe("task-abcdefghijkl sk-abc");
  });
  it("redacts NAME=value and --name=value, keeping the rest", () => {
    expect(redactText("GITHUB_TOKEN=abc123 run --secret=zz --mode=fast")).toBe(`GITHUB_TOKEN=${R} run --secret=${R} --mode=fast`);
    expect(redactText('API_KEY="a b c" x')).toBe(`API_KEY=${R} x`);
  });
  it("redacts userinfo and query params", () => {
    expect(redactText("see https://u:p@h/x?token=t")).toBe(`see https://${R}@h/x?token=${R}`);
    expect(redactText("git@github.com:o/r ssh://git@h/x")).toBe("git@github.com:o/r ssh://git@h/x");
  });
  it("redacts bearer credentials", () => {
    expect(redactText("Authorization: Bearer abcdef123456")).toBe(`Authorization: Bearer ${R}`);
  });
  it("is idempotent", () => {
    const s = redactText("https://u:p@h/?token=t KEY=v ghp_abcdefghij");
    expect(redactText(s)).toBe(s);
  });
  it("redacts ghp in markdown", () => {
    expect(redactText("# Notes\n\nToken: ghp_" + "x".repeat(20) + "\n")).toBe(`# Notes\n\nToken: ${R}\n`);
  });
});

describe("mergeProposal", () => {
  const real = { env: { API_KEY: "real-secret", MODE: "a" }, model: "opus", args: ["--api-key=real", "-y"] };
  it("restores real values where the placeholder came back", () => {
    const r = mergeProposal(real, redactValue(real));
    expect(r).toEqual({ ok: true, value: real });
  });
  it("restores when a non-secret sibling changes", () => {
    const p = { ...(redactValue(real) as object), model: "sonnet" };
    expect(mergeProposal(real, p)).toEqual({ ok: true, value: { ...real, model: "sonnet" } });
  });
  it("passes non-secret edits and additions", () => {
    const p = { ...(redactValue(real) as object), extra: { n: 1 }, args: [`--api-key=${R}`, "-y"] };
    const r = mergeProposal(real, p);
    expect(r).toEqual({ ok: true, value: { ...real, extra: { n: 1 } } });
  });
  it("rejects setting a secret path to a new value", () => {
    const p = { ...(redactValue(real) as any), env: { API_KEY: "new", MODE: "a" } };
    const r = mergeProposal(real, p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("env.API_KEY");
  });
  it("rejects adding a brand-new secret-path key", () => {
    const p = { ...(redactValue(real) as any), apiToken: "ghp_realLooking123456" };
    const r = mergeProposal(real, p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("apiToken");
    expect(mergeProposal(real, { ...(redactValue(real) as any), auth: { nested: "x" } }).ok).toBe(false);
  });
  it("rejects a placeholder with nothing to restore", () => {
    expect(mergeProposal(real, { env: { OTHER: R } }).ok).toBe(false);
  });
  it("rejects a changed string carrying a value-rule secret", () => {
    const r = mergeProposal({ note: "hi" }, { note: "sk-abcdefghij1" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("note");
  });
  it("rejects inline placeholder when the rest changed", () => {
    expect(mergeProposal(real, { args: [`--api-key=${R} more`, "-y"] }).ok).toBe(false);
    expect(mergeProposal({ cmd: "a --token=zz b" }, { cmd: `a --token=${R} c` }).ok).toBe(false);
  });
  it("allows deleting a secret key", () => {
    expect(mergeProposal(real, { model: "opus" })).toEqual({ ok: true, value: { model: "opus" } });
  });
  it("honours extra patterns", () => {
    expect(mergeProposal({ cust: "s" }, { cust: "t" }, [], ["^cust"]).ok).toBe(false);
    expect(mergeProposal({ cust: "s" }, { cust: R }, [], ["^cust"])).toEqual({ ok: true, value: { cust: "s" } });
  });
});

describe("flag-value pairs, case, numbers", () => {
  it("redacts separate-element flag values", () => {
    expect(redactValue({ args: ["--api-key", "abc123", "--port", "80", "--token", "--x"] })).toEqual({
      args: ["--api-key", R, "--port", "80", "--token", "--x"],
    });
  });
  it("redacts space-separated flags in text", () => {
    expect(redactText("run --password hunter2 --token 'a b' --port 80 -v")).toBe(`run --password ${R} --token ${R} --port 80 -v`);
    expect(redactText(redactText("--token abc"))).toBe(`--token ${R}`);
  });
  it("treats env/headers case-insensitively", () => {
    expect(isSecretPath(["a", "ENV", "X"])).toBe(true);
    expect(isSecretPath(["a", "Headers", "X"])).toBe(true);
  });
  it("redacts numbers under secret paths but not booleans", () => {
    expect(redactValue({ env: { PIN: 1234, ON: true }, apiKey: 99, port: 80 })).toEqual({ env: { PIN: R, ON: true }, apiKey: R, port: 80 });
  });
  it("merges args pairs by position", () => {
    const real = { args: ["--api-key", "abc123", "--port", "80"] };
    expect(mergeProposal(real, redactValue(real))).toEqual({ ok: true, value: real });
    const edited = { args: ["--api-key", R, "--port", "81"] };
    expect(mergeProposal(real, edited)).toEqual({ ok: true, value: { args: ["--api-key", "abc123", "--port", "81"] } });
    const r = mergeProposal(real, { args: ["--api-key", "new", "--port", "80"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("args.1");
    expect(mergeProposal(real, { args: ["--token", "newsecret"] }).ok).toBe(false);
  });
  it("merges numbers", () => {
    const real = { env: { PIN: 1234 } };
    expect(mergeProposal(real, redactValue(real))).toEqual({ ok: true, value: real });
    expect(mergeProposal(real, { env: { PIN: 5 } }).ok).toBe(false);
    expect(mergeProposal({}, { apiKey: 5 }).ok).toBe(false);
  });
});
