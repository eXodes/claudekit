import { expandHome, type Host } from "./host";

const missing = (e: unknown) => e instanceof Error && e.message.startsWith("ENOENT");
const orNull = async <T>(p: Promise<T>): Promise<T | null> => p.catch((e) => (missing(e) ? null : Promise.reject(e)));

export async function createDesktopHost(d: ClaudeDesktop): Promise<Host> {
  const home = await d.os.homedir();
  const x = (p: string) => expandHome(home, p);
  return {
    home,
    read: (p) => orNull(d.fs.readFile(x(p), "utf8")),
    async write(p, data) {
      const path = x(p);
      await d.fs.mkdir(path.slice(0, path.lastIndexOf("/")) || "/", { recursive: true });
      await d.fs.writeFile(path, data, "utf8");
    },
    rename: (a, b) => d.fs.rename(x(a), x(b)),
    realpath: (p) => d.fs.realpath(x(p)),
    async stat(p) {
      const s = await orNull(d.fs.lstat(x(p)));
      return s && { size: s.size, mtimeMs: s.mtimeMs, isDir: s.isDirectory, isLink: s.isSymbolicLink };
    },
    async list(dir) {
      const es = (await orNull(d.fs.readdir(x(dir)))) ?? [];
      return es.map((e) => ({ name: e.name, isDir: e.isDirectory, isFile: e.isFile }));
    },
    trash: (p) => d.shell.trashItem(x(p)),
    remove: (p) => d.fs.rm(x(p), { force: true }),
    async exec(cmd, cwd, opts) {
      const o = { ...(cwd ? { cwd: x(cwd) } : {}), ...(opts?.timeout ? { timeout: opts.timeout } : {}) };
      try {
        const r = await d.childProcess.exec(cmd, o);
        return { stdout: r.stdout, stderr: r.stderr, code: r.code, ...(opts?.timeout && r.code === null && r.signal ? { timedOut: true } : {}) };
      } catch (e) {
        if (opts?.timeout && e instanceof Error && /ETIMEDOUT|timed? ?out/i.test(e.message)) return { stdout: "", stderr: e.message, code: null, timedOut: true };
        throw e;
      }
    },
    now: () => Date.now(),
  };
}
