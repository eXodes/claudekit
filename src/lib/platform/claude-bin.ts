import { expandHome, type Host } from "./host";

export const CLAUDE_PROBE = "/bin/zsh -lc 'command -v claude'";
export const CLAUDE_MISSING = "Couldn't find the claude command. Install Claude Code or add it to your PATH.";
const CANDIDATES = ["~/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "~/.claude/local/claude"];
const found = new WeakMap<Host, string>();

// A Dock-launched app has a minimal PATH, so ask a login shell first, then try the usual install locations.
export async function claudeBin(host: Host): Promise<string | null> {
  const hit = found.get(host);
  if (hit) return hit;
  let bin: string | null = null;
  try {
    const r = await host.exec(CLAUDE_PROBE, undefined, { timeout: 10_000 });
    const line = r.code === 0 ? r.stdout.trim().split("\n").at(-1)?.trim() : undefined;
    if (line?.startsWith("/")) bin = line;
  } catch {}
  for (const c of CANDIDATES) {
    if (bin) break;
    const s = await host.stat(c).catch(() => null);
    if (s && !s.isDir) bin = expandHome(host.home, c);
  }
  if (bin) found.set(host, bin);
  return bin;
}

export const forgetClaudeBin = (host: Host) => void found.delete(host);
