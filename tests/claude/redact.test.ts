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
    expect(redactText("GITHUB_TOKEN=abc123 run --secret=zz --mode=fast")).toBe(`GITHUB_TOKEN=${R}`);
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
    expect(redactText("run --password hunter2 --token 'a b' --port 80 -v")).toBe(`run --password ${R}`);
    expect(redactText("run --port 80 --token 'a b' -v")).toBe(`run --port 80 --token ${R} -v`);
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

describe("fix round 1", () => {
  it("redacts colon-delimited assignments", () => {
    expect(redactValue({ args: ["mcp-remote", "https://h", "--header", "X-API-Key: abc123secret"] })).toEqual({
      args: ["mcp-remote", "https://h", "--header", `X-API-Key: ${R}`],
    });
    expect(redactText("---\napi_key: abc123secret\npassword: hunter2\nname: x\n---")).toBe(`---\napi_key: ${R}\npassword: ${R}\nname: x\n---`);
    expect(redactText('{"apiKey": "abc123secret", "n": "v"}')).toBe(`{"apiKey": ${R} "n": "v"}`);
    expect(redactText("Authorization: xyz")).toBe(`Authorization: ${R}`);
    expect(redactText("see https://h/x and note: hi")).toBe("see https://h/x and note: hi");
  });
  it("merge guards colon assignments", () => {
    expect(mergeProposal({ a: "x" }, { a: "X-API-Key: abc" }).ok).toBe(false);
    const real = { a: "X-API-Key: abc" };
    expect(mergeProposal(real, redactValue(real))).toEqual({ ok: true, value: real });
  });
  it("userinfo regex is linear", () => {
    const t = Date.now();
    redactText("//" + ":".repeat(100000));
    redactText("//a:" + "/".repeat(50000) + "//".repeat(20000));
    expect(Date.now() - t).toBeLessThan(50);
  });
  it("handles escaped quotes", () => {
    expect(redactText('TOKEN="ab\\" cd ef" x')).toBe(`TOKEN=${R} x`);
    expect(redactText(`--token 'a\\' b' z`)).toBe(`--token ${R} z`);
    expect(redactText('{"apiKey": "a\\"b c"}')).toBe(`{"apiKey": ${R}`);
  });
  it("rejects type changes at a secret leaf but allows deletion", () => {
    const real = { env: { K: "s" } };
    for (const bad of [null, true, {}, ["x"]]) expect(mergeProposal(real, { env: { K: bad } }).ok).toBe(false);
    expect(mergeProposal(real, { env: {} })).toEqual({ ok: true, value: { env: {} } });
  });
  it("never exempts $ values on the redaction side", () => {
    expect(redactValue({ env: { PW: "$Passw0rd", T: "${abcSECRET}" }, args: ["--token", "$hunter2"] })).toEqual({ env: { PW: R, T: R }, args: ["--token", R] });
    expect(redactText("API_KEY=$a1b2c3d4e5f6 --token $x1")).toBe(`API_KEY=${R}`);
    expect(redactText("--token $x1")).toBe(`--token ${R}`);
  });
  it("accepts only upper-case env refs at secret paths", () => {
    expect(mergeProposal({ env: { A: "real" } }, { env: { A: "${MY_TOKEN}" } })).toEqual({ ok: true, value: { env: { A: "${MY_TOKEN}" } } });
    expect(mergeProposal({ args: ["--token", "abc"] }, { args: ["--token", "$MY_TOKEN"] }).ok).toBe(true);
    expect(mergeProposal({ env: { A: "real" } }, { env: { A: "$hunter2" } }).ok).toBe(false);
  });
  it("covers extra prefixes and raw-token userinfo", () => {
    for (const t of ["sk_live_abcdefgh1234", "rk_live_abcdefgh1234", "AIzaSyABCDEFGH12345"]) expect(redactText(`k ${t}`)).toBe(`k ${R}`);
    expect(redactText("https://abcdefghij0123456789@h/x")).toBe(`https://${R}@h/x`);
    expect(redactText("ssh://git@h/x https://short@h")).toBe("ssh://git@h/x https://short@h");
  });
});

describe("fix round 2", () => {
  it("redacts full credentials after a scheme", () => {
    expect(redactText("Authorization: Token abc123SECRET")).toBe(`Authorization: Token ${R}`);
    expect(redactText("Authorization: bearer abc")).toBe(`Authorization: bearer ${R}`);
    expect(redactText("curl -H 'authorization: bearer abcdefghijkl'")).toBe(`curl -H 'authorization: bearer ${R}`);
    expect(redactText("password: my secret phrase\nnext: ok")).toBe(`password: ${R}\nnext: ok`);
    expect(redactText("password: a b, other: 1")).toBe(`password: ${R}`);
  });
  it("handles unterminated quotes", () => {
    expect(redactText('TOKEN="ab cd\nx=1')).toBe(`TOKEN=${R}\nx=1`);
    expect(redactText("--token 'ab cd")).toBe(`--token ${R}`);
    expect(redactText('{"apiKey": "ab cd')).toBe(`{"apiKey": ${R}`);
  });
  it("colon rule is linear", () => {
    const t = Date.now();
    redactText("a:".repeat(50000));
    redactText('k:"'.repeat(30000));
    redactText("key:" + " ".repeat(100000) + "x");
    redactText('TOKEN="'.repeat(15000));
    expect(Date.now() - t).toBeLessThan(200);
  });
});

describe("fix round 3", () => {
  it("redacts to end of line, no comma/brace terminators", () => {
    const cases: [string, string][] = [
      ["x-auth-token: abc123SECRET extra", `x-auth-token: ${R}`],
      ["password: pa,ss word", `password: ${R}`],
      ["password: abc,def", `password: ${R}`],
      ["Bearer abc.def,ghi", `Bearer ${R}`],
      ['password: "unterminated abc,def}', `password: ${R}`],
      ['TOKEN=a"b c', `TOKEN=${R}`],
      ["PASSWORD=abc\\ def", `PASSWORD=${R}`],
      ["secret = abc", `secret = ${R}`],
      ['Authorization: Digest username="u", response="deadbeef"', `Authorization: Digest ${R}`],
      ["proxy-authorization: basic dXNlcjpwYXNz", `proxy-authorization: basic ${R}`],
      ["x-api-key: Bearer abcd", `x-api-key: ${R}`],
      ["Authorization: foo secretword", `Authorization: ${R}`],
      ["mode=fast --token=abc tail\nnext=1", `mode=fast --token=${R}\nnext=1`],
      ['a: b, "token": "x"y z', `a: b, "token": ${R} z`],
    ];
    for (const [i, o] of cases) expect(redactText(i)).toBe(o);
  });
  it("keeps closed quoted value plus glued text only", () => {
    expect(redactText('API_KEY="a b" rest')).toBe(`API_KEY=${R} rest`);
    expect(redactText('API_KEY="a b"xyz rest')).toBe(`API_KEY=${R} rest`);
  });
  it("is idempotent and linear on long lines", () => {
    const s = redactText("k=v token=abc --secret x");
    expect(redactText(s)).toBe(s);
    const t = Date.now();
    redactText("a=b ".repeat(50000) + "token=" + "x ".repeat(50000));
    redactText("token: ".repeat(30000));
    redactText("--key ".repeat(30000));
    expect(Date.now() - t).toBeLessThan(300);
  });
});

describe("pass, pwd and credential key names", () => {
  it("redacts DB_PASS, DB_PWD and AWS_CREDENTIALS", () => {
    expect(redactValue({ DB_PASS: "hunter2", DB_PWD: "hunter2", AWS_CREDENTIALS: "hunter2" })).toEqual({ DB_PASS: R, DB_PWD: R, AWS_CREDENTIALS: R });
    expect(redactText("DB_PASS=hunter2\nrun --db-pwd hunter2")).toBe(`DB_PASS=${R}\nrun --db-pwd ${R}`);
    expect(isSecretPath(["AWS_CREDENTIALS"])).toBe(true);
  });
  it("leaves passive alone and still redacts password", () => {
    expect(redactValue({ passive: "yes", password: "hunter2" })).toEqual({ passive: "yes", password: R });
    expect(isSecretPath(["passiveMode"])).toBe(false);
  });
  it("common pass words are not secret", () => {
    for (const k of ["bypassPermissions", "disableBypassPermissionsMode", "compass", "passthrough", "passthru"]) expect(isSecretPath([k]), k).toBe(false);
    expect(redactValue({ compass: "north", passthrough: "x" })).toEqual({ compass: "north", passthrough: "x" });
    for (const k of ["DB_PASS", "password", "passphrase"]) expect(isSecretPath([k]), k).toBe(true);
  });
});

describe("final review", () => {
  it("colon rule stays linear on dotted runs and still redacts dotted keys", () => {
    const t = Date.now();
    redactText("a.".repeat(40000));
    expect(Date.now() - t).toBeLessThan(50);
    expect(redactText("db.password: hunter2")).toBe(`db.password: ${R}`);
    expect(redactText("api.token: abc123")).toBe(`api.token: ${R}`);
  });
  it("redacts quoted keys with = or spaced colons", () => {
    expect(redactText('"password" = "hunter2"')).toBe(`"password" = ${R}`);
    expect(redactText("'api_key'='abc123'")).toBe(`'api_key'=${R}`);
    expect(redactText('"password" : "hunter2"')).toBe(`"password" : ${R}`);
  });
  it("redacts the password part of curl -u / --user", () => {
    expect(redactText("curl -u user:pass https://h")).toBe(`curl -u user:${R} https://h`);
    expect(redactText("curl --user user:pass https://h")).toBe(`curl --user user:${R} https://h`);
    expect(redactText("curl --user=user:pass")).toBe(`curl --user=user:${R}`);
    expect(redactText("curl -u 'user:pa ss' https://h")).toBe(`curl -u 'user:${R}' https://h`);
    expect(redactText(redactText("curl -u user:pass"))).toBe(`curl -u user:${R}`);
    const real = { args: ["-u", "me:s3cret"] };
    expect(redactValue(real)).toEqual({ args: ["-u", `me:${R}`] });
    expect(mergeProposal(real, redactValue(real))).toEqual({ ok: true, value: real });
    expect(mergeProposal(real, { args: ["-u", "me:other"] }).ok).toBe(false);
    expect(redactText("python -u script.py")).toBe("python -u script.py");
  });
});

describe("project path segments", () => {
  it("does not treat a project directory name as a secret key", () => {
    expect(isSecretPath(["projects", "/Users/x/auth-service", "mcpServers", "s", "command"])).toBe(false);
    expect(isSecretPath(["projects", "/Users/keyser/app", "mcpServers"])).toBe(false);
    expect(isSecretPath(["projects", "/Users/x/auth-service", "mcpServers", "s", "env", "X"])).toBe(true);
    expect(isSecretPath(["projects", "/p", "mcpServers", "s", "apiKey"])).toBe(true);
  });
});
