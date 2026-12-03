import type { MemoryHost } from "./memory-host";

const enoent = (p: string) => new Error(`ENOENT: ${p}`);

export function fakeDesktop(host: MemoryHost, opts: { access?: ClaudeDesktop.PermissionState } = {}) {
  const calls = { setOptions: [] as unknown[], setIcon: 0, manage: 0 };
  const fs = {
    async readFile(p: string) {
      const t = await host.read(p);
      if (t === null) throw enoent(p);
      return t;
    },
    mkdir: async () => {},
    writeFile: (p: string, d: string) => host.write(p, d),
    rename: (a: string, b: string) => host.rename(a, b),
    realpath: (p: string) => host.realpath(p),
    async lstat(p: string) {
      const s = await host.stat(p);
      if (!s) throw enoent(p);
      return { size: s.size, mtimeMs: s.mtimeMs, isDirectory: s.isDir, isSymbolicLink: s.isLink, isFile: !s.isDir };
    },
    async readdir(p: string) {
      if (!(await host.stat(p))) throw enoent(p);
      return (await host.list(p)).map((e) => ({ name: e.name, isDirectory: e.isDir, isFile: e.isFile }));
    },
    rm: (p: string) => host.remove(p),
  };
  const d = {
    install: { state: async () => "installed" },
    permissions: {
      state: async () => opts.access ?? "granted",
      request: async () => ({}),
      manage: async () => void calls.manage++,
    },
    window: { setOptions: async (o: unknown) => (calls.setOptions.push(o), { applied: "now", reloading: false, options: o }) },
    app: { dock: { setIcon: async () => void calls.setIcon++ } },
    os: { homedir: async () => host.home, platform: async () => "darwin" },
    fs,
    shell: { trashItem: (p: string) => host.trash(p) },
    childProcess: { exec: (cmd: string, o?: { cwd?: string }) => host.exec(cmd, o?.cwd) },
  };
  return { desktop: d as unknown as ClaudeDesktop, calls };
}
