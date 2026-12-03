import { runAction, disabledDesktopServers, type Action, type ActionResult } from "./actions";
import { runChecks, type Finding } from "./checks";
import { ensureBaseline, detectDrift, trackNewGroups } from "./history/drift";
import { applyRestore, currentContent, planRestore, planUndo, type RestoreChange, type RestorePlan, type Scope } from "./history/restore";
import { HistoryStore, type Source } from "./history/store";
import { drawIcon } from "./icon";
import { createDesktopHost } from "./platform/desktop-host";
import type { Host } from "./platform/host";
import { paths } from "./platform/paths";
import { DEFAULT_PREFS, loadPrefs, savePrefs, type Prefs } from "./prefs";
import { parseFrontmatter } from "./scan/frontmatter";
import { buildModel, type Item } from "./scan/model";
import { suggestProjects } from "./scan/projects";
import { listTracked, trackedScope, type Tracked } from "./scan/tracked";
import { writeJsonKey, writeText, type Ctx, type WriteResult } from "./write";

export const WINDOW_OPTIONS: ClaudeDesktop.WindowOptions = Object.freeze({
  titleBarStyle: "hiddenInset",
  dragHeight: 36,
  width: 1200,
  height: 780,
  minWidth: 900,
  minHeight: 600,
});

const ACCESS_POLL_MS = 2500;
const ACCESS_RETRY_MS = 120_000;

export type Phase = "loading" | "no-access" | "onboarding" | "ready" | "error";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const denied = (e: unknown) => /^(EPERM|ENOSYS)/.test(msg(e));
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

export function validateText(path: string, text: string): string | null {
  const b = base(path);
  if (b === "SKILL.md" || /\/(agents|commands)\/[^/]+\.md$/.test(path)) {
    const fm = parseFrontmatter(text);
    return fm.ok ? null : `Invalid frontmatter: ${fm.error}`;
  }
  return null;
}

export { canEdit } from "./editable";

export class App {
  desktop?: ClaudeDesktop;
  host!: Host;
  store!: HistoryStore;
  appData = "";

  phase = $state<Phase>("loading");
  error = $state("");
  access = $state<ClaudeDesktop.PermissionState>("unavailable");
  prefs = $state<Prefs>(structuredClone(DEFAULT_PREFS));
  tracked = $state.raw<Tracked[]>([]);
  items = $state.raw<Item[]>([]);
  findings = $state.raw<Finding[]>([]);
  missingProjects = $state.raw<string[]>([]);
  suggestions = $state.raw<{ path: string; exists: boolean }[]>([]);
  unavailable = $state<Record<string, string>>({});
  selected = $state<string | undefined>();
  notice = $state<{ ok: boolean; text: string } | null>(null);

  watching = $state(false);
  refused = $state(false);
  private bootingNow = $state(false);
  private booting: Promise<void> | null = null;
  private watcher?: () => void;
  private windowSet = false;
  private windowTries = 0;
  private timer?: ReturnType<typeof setInterval>;
  private busy: Promise<unknown> | null = null;
  private onboarded?: (projects: string[] | null) => void;

  readonly ctx: Ctx = {
    host: undefined as unknown as Host,
    store: undefined as unknown as HistoryStore,
    validate: validateText,
    keyedUnits: (p) => this.scope().keyedUnits(p),
    tracks: (p) => this.scope().tracks(p),
  };

  private scope() {
    return trackedScope(this.host.home, this.prefs.projects, this.prefs.includeDesktop);
  }

  private note(feature: string, e: unknown) {
    this.unavailable[feature] = msg(e);
  }

  private async guard<T>(feature: string, fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      const r = await fn();
      delete this.unavailable[feature];
      return r;
    } catch (e) {
      this.note(feature, e);
      return fallback;
    }
  }

  // Serializes drift ticks, refreshes and user writes so drift never records a user write as drift.
  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    while (this.busy) await this.busy.catch(() => {});
    const p = fn();
    this.busy = p;
    try {
      return await p;
    } finally {
      if (this.busy === p) this.busy = null;
    }
  }

  boot(d: ClaudeDesktop): Promise<void> {
    this.booting ??= this.run(d).finally(() => (this.booting = null));
    return this.booting;
  }

  get busyBooting() {
    return this.bootingNow;
  }

  private async run(d: ClaudeDesktop): Promise<void> {
    this.desktop = d;
    this.bootingNow = true;
    this.phase = "loading";
    try {
      await this.boot1(d);
    } finally {
      this.bootingNow = false;
    }
  }

  private async boot1(d: ClaudeDesktop): Promise<void> {
    if (!this.windowSet && this.windowTries < 2) {
      this.windowTries++;
      if (this.windowTries === 1) await this.guard("App icon", async () => d.app.dock.setIcon(drawIcon(256)), undefined);
      this.windowSet = await this.guard("Window style", async () => (await d.window.setOptions(WINDOW_OPTIONS), true), false);
    }
    this.access = await d.permissions.state("full-access").catch(() => "unavailable" as const);
    this.refused = false;
    if (this.access !== "granted" || !d.fs) return this.noAccess();
    try {
      if (!this.store) {
        this.host = await createDesktopHost(d);
        this.appData = paths(this.host.home).appData;
        this.store = await HistoryStore.open(this.host, `${this.appData}/history`);
        this.ctx.host = this.host;
        this.ctx.store = this.store;
      }
      this.prefs = await loadPrefs(this.host, this.appData);
      if (!this.prefs.projects.length) await this.onboard();
      const tracked = await listTracked(this.host, this.prefs.projects, this.prefs.includeDesktop);
      const based = await this.guard(
        "History baseline",
        async () => (await ensureBaseline(this.host, this.store, tracked), await trackNewGroups(this.host, this.store, tracked), true),
        false,
      );
      const { maxAgeDays, maxEntries } = this.prefs.retention;
      if (maxAgeDays || maxEntries) await this.guard("History pruning", () => this.store.prune(this.prefs.retention), 0);
      if (based) await this.guard("Change tracking", () => detectDrift(this.host, this.store, tracked), null);
      await this.refresh();
      this.unwatch();
      this.phase = "ready";
      this.start();
    } catch (e) {
      if (denied(e)) {
        this.refused = true;
        this.noAccess();
      } else {
        this.error = msg(e);
        this.phase = "error";
      }
    }
  }

  private noAccess() {
    this.phase = "no-access";
    if (this.access !== "denied") this.watch();
  }

  // Access can read "unavailable" while Claude signs in, and fs can refuse briefly; re-check for a while.
  private watch() {
    if (this.watcher) return;
    const started = Date.now();
    const check = async () => {
      if (Date.now() - started > ACCESS_RETRY_MS) return this.unwatch();
      if (this.booting || this.phase !== "no-access" || !this.desktop) return;
      const state = await this.desktop.permissions.state("full-access").catch(() => "unavailable" as const);
      if (state === "granted") await this.boot(this.desktop);
      else this.access = state;
    };
    const timer = setInterval(check, ACCESS_POLL_MS);
    const onFocus = () => void check();
    if (typeof window !== "undefined") {
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onFocus);
    }
    this.watching = true;
    this.watcher = () => {
      clearInterval(timer);
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onFocus);
      }
    };
  }

  private unwatch() {
    this.watcher?.();
    this.watcher = undefined;
    this.watching = false;
  }

  private async onboard() {
    this.suggestions = await this.guard("Project suggestions", () => suggestProjects(this.host), []);
    this.phase = "onboarding";
    const chosen = await new Promise<string[] | null>((r) => (this.onboarded = r));
    this.onboarded = undefined;
    this.phase = "loading";
    if (chosen?.length) {
      this.prefs.projects = chosen;
      await this.guard("Saving preferences", () => savePrefs(this.host, this.appData, $state.snapshot(this.prefs)), undefined);
    }
  }

  async finishOnboarding(projects: string[] | null): Promise<void> {
    this.onboarded?.(projects);
  }

  async grantAccess(): Promise<void> {
    const d = this.desktop;
    if (!d || this.booting) return;
    try {
      if (this.access === "prompt") await d.permissions.request(["full-access"]);
      else if (this.access === "denied") await d.permissions.manage();
    } catch (e) {
      this.note("Permissions dialog", e);
    }
    await this.boot(d);
  }

  // Changes what is tracked; anything newly tracked is baselined before drift detection can see it.
  setTracking(projects: string[], includeDesktop: boolean): Promise<void> {
    return this.exclusive(async () => {
      this.prefs.projects = projects;
      this.prefs.includeDesktop = includeDesktop;
      await this.guard("Saving preferences", () => savePrefs(this.host, this.appData, $state.snapshot(this.prefs)), undefined);
      const now = await listTracked(this.host, projects, includeDesktop);
      const based = await this.guard("History baseline", async () => (await trackNewGroups(this.host, this.store, now), true), false);
      if (based) await this.guard("Change tracking", () => detectDrift(this.host, this.store, now), null);
      await this.load();
    });
  }

  private start() {
    this.stop();
    this.timer = setInterval(() => void this.tick(), this.prefs.driftMs);
  }

  stop() {
    this.unwatch();
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.busy || this.phase !== "ready") return;
    await this.exclusive(async () => {
      await this.guard("Change tracking", () => detectDrift(this.host, this.store, this.tracked), null);
      await this.load();
    });
  }

  refresh(): Promise<void> {
    return this.exclusive(() => this.load());
  }

  private async load() {
    const { projects, includeDesktop, disabledChecks } = this.prefs;
    const tracked = await this.guard("Config scan", () => listTracked(this.host, projects, includeDesktop), this.tracked);
    const model = await this.guard("Config scan", () => buildModel(this.host, tracked), { items: this.items, missingProjects: this.missingProjects });
    const disabled = includeDesktop ? await this.guard("Disabled Desktop servers", () => disabledDesktopServers(this.host), []) : [];
    const items = [...model.items, ...disabled];
    this.findings = await this.guard("Checks", () => runChecks(items, this.host, disabledChecks), []);
    if (this.selected && !items.some((i) => i.id === this.selected)) {
      const prev = this.items.find((i) => i.id === this.selected);
      this.selected = prev && items.find((i) => i.file === prev.file && i.kind === prev.kind && i.name === prev.name && i.layer === prev.layer)?.id;
    }
    this.tracked = tracked;
    this.items = items;
    this.missingProjects = model.missingProjects;
  }

  private write<T extends WriteResult | ActionResult>(fn: () => Promise<T>): Promise<T> {
    return this.exclusive(async () => {
      const r = await fn();
      if (r.ok) await this.load();
      return r;
    });
  }

  saveText(path: string, text: string, baseHash: string | null): Promise<WriteResult> {
    return this.writeFile(path, text, baseHash, "editor");
  }

  saveKey(item: Item, value: unknown, baseValue: unknown): Promise<WriteResult> {
    if (!item.keyPath) return Promise.resolve({ ok: false, reason: "invalid", message: "Item has no key path" });
    return this.writeKey(item.file, item.keyPath, value, baseValue, "editor");
  }

  writeKey(file: string, keyPath: string[], value: unknown, baseValue: unknown, source: Source, prompt?: string): Promise<WriteResult> {
    return this.write(() => writeJsonKey(this.ctx, file, keyPath, value, baseValue, source, prompt === undefined ? undefined : { prompt }));
  }

  writeFile(path: string, text: string, baseHash: string | null, source: Source, prompt?: string): Promise<WriteResult> {
    return this.write(() => writeText(this.ctx, path, text, baseHash, source, prompt === undefined ? undefined : { prompt }));
  }

  // Tracked projects and Desktop change only through setTracking, which baselines them first.
  updatePrefs(next: Omit<Prefs, "projects" | "includeDesktop">): Promise<void> {
    return this.exclusive(async () => {
      const cur = $state.snapshot(this.prefs);
      const merged: Prefs = { ...cur, ...$state.snapshot(next), projects: cur.projects, includeDesktop: cur.includeDesktop };
      await savePrefs(this.host, this.appData, merged);
      this.prefs = merged;
      if (this.phase === "ready") this.start();
      await this.load();
    });
  }

  planRestore(entryId: string, scope: Scope): Promise<RestorePlan> {
    return planRestore(this.ctx, entryId, scope);
  }

  planUndo(entryId: string): Promise<RestorePlan> {
    return planUndo(this.ctx, entryId);
  }

  currentText(c: RestoreChange): Promise<string | null> {
    return currentContent(this.ctx, c);
  }

  // Reloads even on failure: a restore can write some files before it stops.
  restore(plan: RestorePlan): Promise<WriteResult> {
    return this.exclusive(async () => {
      try {
        return await applyRestore(this.ctx, plan);
      } finally {
        await this.load();
      }
    });
  }

  act(item: Item, action: Action, input?: Record<string, string>): Promise<ActionResult> {
    return this.write(() => runAction(this.ctx, item, action, input, this.tracked));
  }
}

export const createApp = () => new App();
export const app = createApp();
export const boot = (d: ClaudeDesktop) => app.boot(d);
