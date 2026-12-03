import { describe, expect, it } from "vitest";
import { HistoryStore } from "../../src/lib/history/store";
import { createMemoryHost } from "../support/memory-host";

const dir = "/data";
const setup = async () => {
  const host = createMemoryHost();
  return { host, store: await HistoryStore.open(host, dir) };
};
const blobs = (host: ReturnType<typeof createMemoryHost>) => [...host.files.keys()].filter((k) => k.startsWith(`${dir}/blobs/`));

describe("HistoryStore", () => {
  it("put is idempotent and get round-trips", async () => {
    const { host, store } = await setup();
    const a = await store.put("hello");
    const b = await store.put("hello");
    expect(a).toBe(b);
    expect(blobs(host)).toHaveLength(1);
    expect(await store.get(a)).toBe("hello");
  });

  it("append then entries returns it with id and ts", async () => {
    const { store } = await setup();
    const h = await store.put("x");
    const e = await store.append({ source: "editor", files: [{ path: "/a", before: null, after: h }], note: "n" });
    expect(e.id).toBeTruthy();
    expect(e.ts).toBe(0);
    expect(await store.entries()).toEqual([e]);
  });

  it("entries are newest first and skip malformed lines", async () => {
    const { host, store } = await setup();
    const e1 = await store.append({ source: "baseline", files: [] });
    host.files.set(`${dir}/log.jsonl`, `${host.files.get(`${dir}/log.jsonl`)}not json\n`);
    const e2 = await store.append({ source: "editor", files: [] });
    expect((await store.entries()).map((e) => e.id)).toEqual([e2.id, e1.id]);
  });

  it("known reflects latest after, with keyPath keys", async () => {
    const { store } = await setup();
    await store.append({ source: "editor", files: [{ path: "/a", before: null, after: "h1" }] });
    await store.append({ source: "editor", files: [{ path: "/a", before: "h1", after: "h2" }, { path: "/b", keyPath: ["x", "y"], before: null, after: "k1" }] });
    expect(store.known("/a")).toBe("h2");
    expect(store.known("/b", ["x", "y"])).toBe("k1");
    expect(store.known("/b")).toBeNull();
    await store.append({ source: "drift", files: [{ path: "/a", before: "h2", after: null }] });
    expect(store.known("/a")).toBeNull();
  });

  it("re-opened store sees entries and state", async () => {
    const { host, store } = await setup();
    const h = await store.put("x");
    const e = await store.append({ source: "editor", files: [{ path: "/a", before: null, after: h }] });
    const again = await HistoryStore.open(host, dir);
    expect(await again.entries()).toEqual([e]);
    expect(again.known("/a")).toBe(h);
  });

  it("prune maxEntries keeps newest and drops unreferenced blobs", async () => {
    const { host, store } = await setup();
    const [h1, h2, h3] = [await store.put("1"), await store.put("2"), await store.put("3")];
    await store.append({ source: "editor", files: [{ path: "/a", before: null, after: h1 }] });
    await store.append({ source: "editor", files: [{ path: "/a", before: h1, after: h2 }] });
    const e3 = await store.append({ source: "editor", files: [{ path: "/a", before: h2, after: h3 }] });
    expect(await store.prune({ maxEntries: 1 })).toBe(1);
    expect((await store.entries()).map((e) => e.id)).toEqual([e3.id]);
    expect(blobs(host).sort()).toEqual([`${dir}/blobs/${h2}`, `${dir}/blobs/${h3}`].sort());
    expect(host.files.has(`${dir}/blobs/${h1}`)).toBe(false);
    expect(host.trashed).toEqual([]);
  });

  it("prune keeps blobs referenced by state.json", async () => {
    const { host, store } = await setup();
    const h1 = await store.put("1");
    const h2 = await store.put("2");
    await store.append({ source: "editor", files: [{ path: "/a", before: null, after: h1 }] });
    await store.append({ source: "editor", files: [{ path: "/b", before: null, after: h2 }] });
    await store.append({ source: "editor", files: [{ path: "/c", before: null, after: null }] });
    await store.prune({ maxEntries: 1 });
    expect(blobs(host)).toHaveLength(2);
  });

  it("prune maxAgeDays removes old entries", async () => {
    const { host, store } = await setup();
    let t = 0;
    host.now = () => t;
    await store.append({ source: "baseline", files: [] });
    t = 10 * 86_400_000;
    const e2 = await store.append({ source: "editor", files: [] });
    await store.prune({ maxAgeDays: 5 });
    expect((await store.entries()).map((e) => e.id)).toEqual([e2.id]);
  });

  it("serializes concurrent appends", async () => {
    const { store } = await setup();
    await Promise.all([
      store.append({ source: "editor", files: [{ path: "/a", before: null, after: "h1" }] }),
      store.append({ source: "editor", files: [{ path: "/b", before: null, after: "h2" }] }),
    ]);
    expect(await store.entries()).toHaveLength(2);
    expect(store.known("/a")).toBe("h1");
    expect(store.known("/b")).toBe("h2");
  });

  it("a failed append does not poison later ones", async () => {
    const { host, store } = await setup();
    const write = host.write;
    host.write = async () => {
      throw new Error("disk");
    };
    await expect(store.append({ source: "editor", files: [] })).rejects.toThrow("disk");
    host.write = write;
    await store.append({ source: "editor", files: [] });
    expect(await store.entries()).toHaveLength(1);
  });
});
