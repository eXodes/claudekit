import { readFileSync, writeFileSync } from "node:fs";

const SRC = "schema/claude-code-settings.schema.json";
const OUT = "src/lib/schema/settings-meta.json";
const schema = JSON.parse(readFileSync(SRC, "utf8"));

const DEPRECATED = /^DEPRECATED\.?\s*/;

function short(text) {
  const t = (text ?? "").replace(DEPRECATED, "").replace(/\s+/g, " ").trim();
  const end = t.search(/[.!?](?=\s+["'`(A-Z]|$)/);
  const s = end < 0 ? t : t.slice(0, end + 1);
  return s.length > 160 ? `${s.slice(0, 159).trimEnd()}…` : s;
}

// anyOf/oneOf branches are flattened; an enum is kept only when every branch is one, so open-ended values stay valid
function meta(p) {
  const branches = p.anyOf ?? p.oneOf ?? [p];
  const types = [...new Set(branches.flatMap((b) => (b.type === undefined ? [] : [b.type].flat())))];
  const enums = branches.map((b) => b.enum);
  const out = {};
  if (types.length) out.type = types.length === 1 ? types[0] : types;
  if (enums.every(Boolean)) out.enum = [...new Set(enums.flat())];
  else if (enums.some(Boolean)) out.options = [...new Set(enums.filter(Boolean).flat())];
  if ("default" in p) out.default = p.default;
  for (const k of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"]) if (typeof p[k] === "number") out[k] = p[k];
  const d = short(p.description);
  if (d) out.description = d;
  if (DEPRECATED.test(p.description ?? "")) out.deprecated = true;
  if ((p.description ?? "").includes("global-config-settings")) out.globalConfig = true;
  if (/^\((Admin\/)?managed settings|^\(Windows managed settings/i.test(p.description ?? "")) out.managed = true;
  return out;
}

const settings = {};
for (const [k, p] of Object.entries(schema.properties)) {
  settings[k] = meta(p);
  if (k === "permissions") settings[k].properties = Object.fromEntries(Object.entries(p.properties).map(([n, q]) => [n, meta(q)]));
}
const env = Object.keys(schema.properties.env?.properties ?? {}).sort();

writeFileSync(OUT, JSON.stringify({ settings, env }, null, 2) + "\n");
console.log(`${OUT}: ${Object.keys(settings).length} settings, ${env.length} env vars`);
