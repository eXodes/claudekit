import { expandHome, type ExecResult, type Host } from "../../src/lib/platform/host";

export type MemoryHost = Host & { files: Map<string, string>; trashed: string[]; execs: string[] };

export function createMemoryHost(
  files: Record<string, string> = {},
  links: Record<string, string> = {},
  handlers: Record<string, ExecResult> = {},
  home = "/Users/exo",
): MemoryHost {
  const fs = new Map(Object.entries(files));
  const x = (p: string) => expandHome(home, p);
  const resolve = (p: string) => {
    const l = Object.keys(links).find((k) => p === k || p.startsWith(`${k}/`));
    return l ? links[l] + p.slice(l.length) : p;
  };
  const isDir = (p: string) => [...fs.keys(), ...Object.keys(links)].some((k) => k.startsWith(`${p}/`));
  const host: MemoryHost = {
    home,
    files: fs,
    trashed: [],
    execs: [],
    async read(p) {
      return fs.get(resolve(x(p))) ?? null;
    },
    async write(p, data) {
      fs.set(resolve(x(p)), data);
    },
    async append(p, data) {
      fs.set(resolve(x(p)), (fs.get(resolve(x(p))) ?? "") + data);
    },
    async copy(a, b) {
      const data = fs.get(resolve(x(a)));
      if (data === undefined) throw new Error(`ENOENT: ${a}`);
      fs.set(resolve(x(b)), data);
    },
    async rename(a, b) {
      const from = resolve(x(a));
      const data = fs.get(from);
      if (data === undefined) throw new Error(`ENOENT: ${a}`);
      fs.delete(from);
      fs.set(resolve(x(b)), data);
    },
    async realpath(p) {
      return resolve(x(p));
    },
    async stat(p) {
      const path = x(p);
      const real = resolve(path);
      const data = fs.get(real);
      const isLink = path in links;
      if (data !== undefined) return { size: data.length, mtimeMs: 0, isDir: false, isLink };
      if (isDir(real)) return { size: 0, mtimeMs: 0, isDir: true, isLink };
      return null;
    },
    async list(dir) {
      const prefix = `${resolve(x(dir))}/`;
      const out = new Map<string, boolean>();
      for (const k of [...fs.keys(), ...Object.keys(links)]) {
        if (!k.startsWith(prefix)) continue;
        const [name, ...rest] = k.slice(prefix.length).split("/");
        out.set(name, out.get(name) || rest.length > 0);
      }
      return [...out].map(([name, d]) => ({ name, isDir: d, isFile: !d }));
    },
    async trash(p) {
      const path = resolve(x(p));
      for (const k of [...fs.keys()]) if (k === path || k.startsWith(`${path}/`)) fs.delete(k);
      host.trashed.push(path);
    },
    async remove(p) {
      fs.delete(resolve(x(p)));
    },
    async exec(cmd) {
      host.execs.push(cmd);
      return handlers[cmd] ?? { stdout: "", stderr: "", code: 0 };
    },
    now: () => 0,
  };
  return host;
}
