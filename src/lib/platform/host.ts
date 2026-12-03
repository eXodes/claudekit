export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut?: boolean;
}

export interface Host {
  home: string;
  read(path: string): Promise<string | null>;
  write(path: string, data: string): Promise<void>;
  append(path: string, data: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  realpath(path: string): Promise<string>;
  stat(path: string): Promise<{ size: number; mtimeMs: number; isDir: boolean; isLink: boolean } | null>;
  list(dir: string): Promise<{ name: string; isDir: boolean; isFile: boolean }[]>;
  trash(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  exec(cmd: string, cwd?: string, opts?: { timeout?: number }): Promise<ExecResult>;
  now(): number;
}

export const expandHome = (home: string, p: string): string =>
  p === "~" ? home : p.startsWith("~/") ? `${home}/${p.slice(2)}` : p;
