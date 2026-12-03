export const PH = "‹redacted›";
const KEY_RE = /token|key|secret|(?<!by|com)pass(?!ive|through|thru)|pwd|credential|auth/i;
const PREFIX_RE = /(?<![A-Za-z0-9])(?:sk-|sk_live_|rk_live_|ghp_|gho_|github_pat_|xox|AKIA|AIza|glpat-)[A-Za-z0-9_\-]{8,}/g;
const BEARER_RE = /\bBearer[ \t]+[^\n]+|\bBasic[ \t]+[A-Za-z0-9+\/=]{8,}[^\n]*/gi;
const USERINFO_RE = /\/\/[^\s\/?#:@]*:[^\s\/?#]*@/g;
const RAW_USERINFO_RE = /\/\/[A-Za-z0-9_\-]{16,}@/g;
const QUERY_RE = /([?&])([\w.\-%\[\]]+)=([^&\s#"'<>]+)/g;
const VALUE_RE = /"(?:\\.|[^"\\\n])*"\S*|'(?:\\.|[^'\\\n])*'\S*|[^\n]+/y;
const NAMED_HEAD = /(?<![\w.?&\-])(["']?)(?<name>(?:--?)?[A-Za-z_][\w.\-]*)\1[ \t]*=[ \t]*/g;
const SPACED_HEAD = /(?<![\w.\-])(?<name>--?[A-Za-z][\w.\-]*)[ \t]+(?=[^-\s])/g;
const COLON_HEAD = /(?<![\w.\-])(["']?)(?<name>[A-Za-z_][\w.\-]*)\1[ \t]*:[ \t]*/g;
const USER_FLAG_RE = /(?<![\w\-])(--user|-u)([ \t]+|=)(?:(["'])([^"'\n:]*):[^"'\n]*\3|([^\s"':]*):\S+)/g;
const SCHEME_RE = /^(Bearer|Basic|Token|Digest|Negotiate|NTLM|AWS4-HMAC-SHA256)[ \t]+\S/i;
const FLAG_RE = /^--?[A-Za-z][\w.\-]*$/;
const ENVREF_RE = /^\$\{?[A-Z_][A-Z0-9_]*\}?$/;

const extraCache = new Map<string, RegExp>();
const extraRe = (p: string) => {
  let r = extraCache.get(p);
  if (!r) extraCache.set(p, (r = new RegExp(p, "i")));
  return r;
};
const isKeyName = (name: string, extra?: string[]) => KEY_RE.test(name) || !!extra?.some((p) => extraRe(p).test(name));

export function isSecretPath(keyPath: string[], extraPatterns?: string[]): boolean {
  // the segment after "projects" is a directory path, not a key name: /Users/x/auth-api is not a secret
  return keyPath.some(
    (s, i) =>
      (i < keyPath.length - 1 && (s.toLowerCase() === "env" || s.toLowerCase() === "headers")) ||
      (keyPath[i - 1] !== "projects" && isKeyName(s, extraPatterns)),
  );
}

const assign = (s: string, head: RegExp, extra: string[] | undefined, out: (name: string, v: string) => string) => {
  let r = "";
  let last = 0;
  head.lastIndex = 0;
  for (let m; (m = head.exec(s)); ) {
    if (!isKeyName(m.groups!.name, extra)) continue;
    VALUE_RE.lastIndex = head.lastIndex;
    const v = VALUE_RE.exec(s);
    if (!v) continue;
    r += s.slice(last, head.lastIndex) + out(m.groups!.name, v[0]);
    last = head.lastIndex = VALUE_RE.lastIndex;
  }
  return r + s.slice(last);
};

const redactStr = (s: string, extra?: string[]) => {
  s = s
    .replace(USERINFO_RE, `//${PH}@`)
    .replace(RAW_USERINFO_RE, `//${PH}@`)
    .replace(PREFIX_RE, PH)
    .replace(BEARER_RE, (m) => `${m.slice(0, m.search(/[ \t]/))} ${PH}`)
    .replace(USER_FLAG_RE, (_m, flag, sep, q, qUser, user) => (q ? `${flag}${sep}${q}${qUser}:${PH}${q}` : `${flag}${sep}${user}:${PH}`))
    .replace(QUERY_RE, (m, sep, name) => (isKeyName(name, extra) ? `${sep}${name}=${PH}` : m));
  s = assign(s, NAMED_HEAD, extra, () => PH);
  s = assign(s, SPACED_HEAD, extra, () => PH);
  return assign(s, COLON_HEAD, extra, (name, v) => {
    const scheme = /^(proxy-)?authorization$/i.test(name) && SCHEME_RE.exec(v);
    return scheme ? `${scheme[1]} ${PH}` : PH;
  });
};

const isKeyFlag = (v: unknown, extra?: string[]) => typeof v === "string" && FLAG_RE.test(v) && isKeyName(v, extra);
const isUserFlag = (v: unknown) => v === "-u" || v === "--user";
// an args element after -u/--user is redacted as if it followed the flag in one string
const redactArg = (s: string, extra: string[] | undefined, userPair: boolean) => (userPair ? redactStr(`-u ${s}`, extra).slice(3) : redactStr(s, extra));
const isSecretLeaf = (v: unknown) => typeof v === "string" ? v !== "" : typeof v === "number" || typeof v === "bigint";

export function redactText(s: string): string {
  return redactStr(s);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function redactValue(v: unknown, keyPath: string[] = [], extra?: string[], force = false): unknown {
  if (isSecretLeaf(v) && (force || isSecretPath(keyPath, extra))) return PH;
  if (typeof v === "string") return redactStr(v, extra);
  if (Array.isArray(v))
    return v.map((x, i) =>
      typeof x === "string" && isUserFlag(v[i - 1]) && !isSecretPath([...keyPath, String(i)], extra)
        ? redactArg(x, extra, true)
        : redactValue(x, [...keyPath, String(i)], extra, typeof x === "string" && isKeyFlag(v[i - 1], extra) && !x.startsWith("-")),
    );
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactValue(x, [...keyPath, k], extra)]));
  return v;
}

type Merged = { ok: true; value: unknown } | { ok: false; message: string };
const fail = (path: string[], why: string): Merged => ({ ok: false, message: `${why} at "${path.join(".") || "(root)"}"` });

export function mergeProposal(real: unknown, proposed: unknown, keyPath: string[] = [], extra?: string[], force = false, userPair = false): Merged {
  const secret = force || isSecretPath(keyPath, extra);
  if (secret && isSecretLeaf(real) && !["string", "number", "bigint"].includes(typeof proposed)) return fail(keyPath, "Cannot replace a secret with a non-string value");
  if (typeof proposed === "number" || typeof proposed === "bigint") {
    if (secret && proposed !== real) return fail(keyPath, "Cannot set a secret value");
    return { ok: true, value: proposed };
  }
  if (typeof proposed === "string") {
    if (proposed === real) return { ok: true, value: proposed };
    if (secret && !ENVREF_RE.test(proposed)) {
      if (proposed === PH && (typeof real === "string" || typeof real === "number")) return { ok: true, value: real };
      return fail(keyPath, proposed === PH ? "Placeholder has no real secret to restore" : "Cannot set a secret value");
    }
    if (typeof real === "string" && proposed.includes(PH) && redactArg(real, extra, userPair) === proposed) return { ok: true, value: real };
    if (proposed.includes(PH)) return fail(keyPath, "Placeholder cannot be restored");
    if (redactArg(proposed, extra, userPair) !== proposed) return fail(keyPath, "Cannot set a secret value");
    return { ok: true, value: proposed };
  }
  if (Array.isArray(proposed)) {
    const out: unknown[] = [];
    for (let i = 0; i < proposed.length; i++) {
      const x = proposed[i];
      const pair = typeof x === "string" && isKeyFlag(proposed[i - 1], extra) && !x.startsWith("-");
      const r = mergeProposal(Array.isArray(real) ? real[i] : undefined, x, [...keyPath, String(i)], extra, pair, isUserFlag(proposed[i - 1]));
      if (!r.ok) return r;
      out.push(r.value);
    }
    return { ok: true, value: out };
  }
  if (isObj(proposed)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(proposed)) {
      const r = mergeProposal(isObj(real) ? real[k] : undefined, x, [...keyPath, k], extra);
      if (!r.ok) return r;
      out[k] = r.value;
    }
    return { ok: true, value: out };
  }
  return { ok: true, value: proposed };
}
