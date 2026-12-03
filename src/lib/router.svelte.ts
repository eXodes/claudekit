export const PAGES = ["home", "map", "effective", "timeline", "ask", "preferences"] as const;
export type Page = (typeof PAGES)[number];
export type Route = { page: Page; param?: string };

export function parse(hash: string): Route {
  const [p, ...rest] = hash.replace(/^#\/?/, "").split("/");
  const page = PAGES.find((x) => x === p) ?? "home";
  const raw = rest.join("/");
  let param: string | undefined;
  try {
    param = raw ? decodeURIComponent(raw) : undefined;
  } catch {
    param = raw;
  }
  return param === undefined ? { page } : { page, param };
}

export const href = (page: Page, param?: string) => `#/${page}${param ? `/${encodeURIComponent(param)}` : ""}`;

export const route = $state<Route>(parse(typeof location === "undefined" ? "" : location.hash));

if (typeof window !== "undefined")
  window.addEventListener("hashchange", () => {
    const r = parse(location.hash);
    route.page = r.page;
    route.param = r.param;
  });

export const go = (page: Page, param?: string) => {
  location.hash = href(page, param);
};
