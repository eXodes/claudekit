import { expect, test } from "vitest";
import { createMemoryHost } from "../support/memory-host";

test("write/read round-trip, ~ expands to home, parents implied", async () => {
  const h = createMemoryHost();
  await h.write("~/a/b.txt", "hi");
  expect(await h.read("/Users/exo/a/b.txt")).toBe("hi");
  expect(h.files.get("/Users/exo/a/b.txt")).toBe("hi");
});

test("read missing is null", async () => {
  expect(await createMemoryHost().read("~/nope")).toBeNull();
});

test("realpath follows links", async () => {
  const h = createMemoryHost({ "/t/x": "1" }, { "/l": "/t" });
  expect(await h.realpath("/l/x")).toBe("/t/x");
  expect(await h.realpath("/other")).toBe("/other");
});

test("stat and list", async () => {
  const h = createMemoryHost({ "/d/a": "xyz", "/d/s/b": "1" }, { "/d/ln": "/d/a" });
  expect(await h.stat("/d/a")).toMatchObject({ size: 3, isDir: false, isLink: false });
  expect(await h.stat("/d/s")).toMatchObject({ isDir: true });
  expect(await h.stat("/d/ln")).toMatchObject({ isLink: true });
  expect(await h.stat("/zz")).toBeNull();
  const names = (await h.list("/d")).map((e) => [e.name, e.isDir]).sort();
  expect(names).toEqual([["a", false], ["ln", false], ["s", true]]);
  expect(await h.list("/missing")).toEqual([]);
});

test("rename moves file", async () => {
  const h = createMemoryHost({ "/a": "1" });
  await h.rename("/a", "/b");
  expect(await h.read("/a")).toBeNull();
  expect(await h.read("/b")).toBe("1");
});

test("trash removes (recursively) and records", async () => {
  const h = createMemoryHost({ "/d/a": "1", "/d/b": "2", "/e": "3" });
  await h.trash("/d");
  expect([...h.files.keys()]).toEqual(["/e"]);
  expect(h.trashed).toEqual(["/d"]);
});

test("exec records calls and uses handlers", async () => {
  const h = createMemoryHost();
  expect(await h.exec("ls", "/x")).toEqual({ stdout: "", stderr: "", code: 0 });
  expect(h.execs).toEqual(["ls"]);
  const h2 = createMemoryHost({}, {}, { "echo": { stdout: "o", stderr: "", code: 0 } });
  expect((await h2.exec("echo")).stdout).toBe("o");
});
