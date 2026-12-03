export const getDesktop = (): Promise<ClaudeDesktop | null> =>
  claude.use("desktop").catch(() => null);

export const isInstalled = (d: ClaudeDesktop | null | undefined): boolean => !!d?.fs;
