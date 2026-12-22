import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { relatedDocs } from "../src/lib/related-docs.js";

test("new references connect related public guides without draft, self or unrelated links", () => {
  const menu = ["---Learn---", "index", "one", "two", "three", "four", "changelog"];
  const graph = relatedDocs(menu, {
    "/docs/one": ["/docs/two", "/docs/one"],
    "/docs/draft": ["/docs/two"],
    "/docs/changelog": ["/docs/two"],
  });
  assert.deepEqual(graph.get("/docs/two"), ["/docs/one"]);
  assert.deepEqual(graph.get("/docs/three"), []);
  assert.ok(!graph.has("/docs/changelog"));
});

test("date evidence requires matching content, a known parent and a real commit date", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-dates-"));
  try {
    mkdirSync(join(root, "content/docs"), { recursive: true });
    mkdirSync(join(root, ".source"));
    const body = "guide\n";
    writeFileSync(join(root, "content/docs/a.mdx"), body);
    const id = execFileSync("git", ["hash-object", "--stdin"], { input: body, encoding: "utf8" }).trim();
    const log = join(root, "history.log");
    function build(stamp, parent) {
      writeFileSync(log, stamp + " " + parent + "\n\n:100644 100644 " + "1".repeat(40) + " " + id + " M\tcontent/docs/a.mdx\n");
      execFileSync(process.execPath, [resolve("scripts/content-dates.mjs")], {
        cwd: root, env: { ...process.env, DOCS_HISTORY_LOG: log },
      });
      return JSON.parse(readFileSync(join(root, ".source/content-dates.json"), "utf8"));
    }
    const parent = "2".repeat(40);
    assert.deepEqual(build(1704067200, parent), { "/docs/a": "2024-01-01" });
    assert.deepEqual(build(1704067200, ""), {});
    assert.deepEqual(build(32472144000, parent), {});
    writeFileSync(join(root, "content/docs/a.mdx"), "updated");
    assert.deepEqual(build(1704067200, parent), {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
