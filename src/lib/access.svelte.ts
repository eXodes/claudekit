const ACCESS_POLL_MS = 2500;
const ACCESS_RETRY_MS = 120_000;

export interface AccessTarget {
  desktop?: ClaudeDesktop;
  phase: string;
  access: ClaudeDesktop.PermissionState;
  readonly bootPending: boolean;
  boot(d: ClaudeDesktop): Promise<void>;
  note(feature: string, e: unknown): void;
}

export class AccessWatcher {
  watching = $state(false);
  private watcher?: () => void;

  constructor(private app: AccessTarget) {}

  noAccess() {
    this.app.phase = "no-access";
    if (this.app.access !== "denied") this.watch();
  }

  // Access can read "unavailable" while Claude signs in, and fs can refuse briefly; re-check for a while.
  private watch() {
    if (this.watcher) return;
    const app = this.app;
    const started = Date.now();
    const check = async () => {
      if (Date.now() - started > ACCESS_RETRY_MS) return this.unwatch();
      if (app.bootPending || app.phase !== "no-access" || !app.desktop) return;
      const state = await app.desktop.permissions.state("full-access").catch(() => "unavailable" as const);
      if (state === "granted") await app.boot(app.desktop);
      else app.access = state;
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

  unwatch() {
    this.watcher?.();
    this.watcher = undefined;
    this.watching = false;
  }

  async grantAccess(): Promise<void> {
    const d = this.app.desktop;
    if (!d || this.app.bootPending) return;
    try {
      if (this.app.access === "prompt") await d.permissions.request(["full-access"]);
      else if (this.app.access === "denied") await d.permissions.manage();
    } catch (e) {
      this.app.note("Permissions dialog", e);
    }
    await this.app.boot(d);
  }
}
