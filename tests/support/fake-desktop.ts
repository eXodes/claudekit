import type { MemoryHost } from "./memory-host";

const enoent = (p: string) => new Error(`ENOENT: ${p}`);

export type FakeOpts = { access?: ClaudeDesktop.PermissionState; failSetOptions?: number; failHomedir?: number };

export function fakeDesktop(host: MemoryHost, opts: FakeOpts = {}) {
  const calls = { setOptions: [] as unknown[], setIcon: 0, manage: 0 };
  const fs = {
    async readFile(p: string) {
      const t = await host.read(p);
      if (t === null) throw enoent(p);
      return t;
    },
    mkdir: async () => {},
    writeFile: (p: string, d: string) => host.write(p, d),
    appendFile: (p: string, d: string) => host.append(p, d),
    copyFile: (a: string, b: string) => host.copy(a, b),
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
    window: {
      async setOptions(o: unknown) {
        calls.setOptions.push(o);
        if (opts.failSetOptions && opts.failSetOptions-- > 0) throw new Error("ENOTSUP: hidden");
        return { applied: "now", reloading: false, options: o };
      },
    },
    app: { dock: { setIcon: async () => void calls.setIcon++ } },
    os: {
      async homedir() {
        if (opts.failHomedir && opts.failHomedir-- > 0) throw new Error("EPERM: not yet");
        return host.home;
      },
      platform: async () => "darwin",
    },
    fs,
    shell: { trashItem: (p: string) => host.trash(p) },
    childProcess: { exec: (cmd: string, o?: { cwd?: string }) => host.exec(cmd, o?.cwd) },
  };
  return { desktop: d as unknown as ClaudeDesktop, calls };
}
