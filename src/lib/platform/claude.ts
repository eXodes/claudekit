export const getDesktop = (): Promise<ClaudeDesktop | null> =>
  claude.use("desktop").catch(() => null);

export const isInstalled = (d: ClaudeDesktop | null | undefined): boolean => !!d?.fs;

export type SampleMessage = { role: "user" | "assistant"; content: string };
export type SampleOptions = {
  onText?: (u: { text: string; delta: string }) => void;
  signal?: AbortSignal;
  tools?: import("../claude/tools").SampleTool[];
  modelTier?: "quick" | "default" | "complex";
  model?: string;
  effort?: "low" | "medium" | "high";
  cache?: boolean;
};
export type SampleResult = { text: string; truncated: boolean; modelApplied?: string };
export type SampleError = { code?: string; message?: string; text?: string };
export type Sample = (input: string | SampleMessage[], opts?: SampleOptions) => Promise<SampleResult>;

export const getSample = (): Promise<Sample | null> => claude.use("sample").catch(() => null);
