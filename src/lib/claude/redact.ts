const PH = "‹redacted›";
const KEY_RE = /token|key|secret|password|auth/i;
const PREFIX_RE = /(?<![A-Za-z0-9])(?:sk-|ghp_|gho_|github_pat_|xox|AKIA|glpat-)[A-Za-z0-9_\-]{8,}/g;
const BEARER_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=\-]{8,}/g;
const USERINFO_RE = /\/\/[^\s\/?#]*:[^\s\/?#]*@/g;
const QUERY_RE = /([?&])([\w.\-%\[\]]+)=([^&\s#"'<>]+)/g;
const NAMED_RE = /(?<![\w.?&\-])((?:--?)?[A-Za-z_][\w.\-]*)=("[^"]*"|'[^']*'|\S+)/g;

const extraCache = new Map<string, RegExp>();
const extraRe = (p: string) => {
  let r = extraCache.get(p);
  if (!r) extraCache.set(p, (r = new RegExp(p, "i")));
  return r;
};
const isKeyName = (name: string, extra?: string[]) => KEY_RE.test(name) || !!extra?.some((p) => extraRe(p).test(name));

export function isSecretPath(keyPath: string[], extraPatterns?: string[]): boolean {
  return keyPath.some((s, i) => (i < keyPath.length - 1 && (s === "env" || s === "headers")) || isKeyName(s, extraPatterns));
}

const redactStr = (s: string, extra?: string[]) =>
  s
    .replace(USERINFO_RE, `//${PH}@`)
    .replace(PREFIX_RE, PH)
    .replace(BEARER_RE, `$1 ${PH}`)
    .replace(QUERY_RE, (m, sep, name, _v) => (isKeyName(name, extra) ? `${sep}${name}=${PH}` : m))
    .replace(NAMED_RE, (m, name) => (isKeyName(name, extra) ? `${name}=${PH}` : m));

export function redactText(s: string): string {
  return redactStr(s);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function redactValue(v: unknown, keyPath: string[] = [], extra?: string[]): unknown {
  if (typeof v === "string") return v !== "" && isSecretPath(keyPath, extra) ? PH : redactStr(v, extra);
  if (Array.isArray(v)) return v.map((x, i) => redactValue(x, [...keyPath, String(i)], extra));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactValue(x, [...keyPath, k], extra)]));
  return v;
}

type Merged = { ok: true; value: unknown } | { ok: false; message: string };
const fail = (path: string[], why: string): Merged => ({ ok: false, message: `${why} at "${path.join(".") || "(root)"}"` });

export function mergeProposal(real: unknown, proposed: unknown, keyPath: string[] = [], extra?: string[]): Merged {
  if (typeof proposed === "string") {
    if (proposed === real) return { ok: true, value: proposed };
    if (isSecretPath(keyPath, extra)) {
      if (proposed === PH && typeof real === "string") return { ok: true, value: real };
      return fail(keyPath, proposed === PH ? "Placeholder has no real secret to restore" : "Cannot set a secret value");
    }
    if (typeof real === "string" && proposed.includes(PH) && redactStr(real, extra) === proposed) return { ok: true, value: real };
    if (proposed.includes(PH)) return fail(keyPath, "Placeholder cannot be restored");
    if (redactStr(proposed, extra) !== proposed) return fail(keyPath, "Cannot set a secret value");
    return { ok: true, value: proposed };
  }
  if (Array.isArray(proposed)) {
    const out: unknown[] = [];
    for (let i = 0; i < proposed.length; i++) {
      const r = mergeProposal(Array.isArray(real) ? real[i] : undefined, proposed[i], [...keyPath, String(i)], extra);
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
