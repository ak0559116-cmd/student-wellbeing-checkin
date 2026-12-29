// Builds the single-file page and checks that the bundled script parses and is intact.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("single-file build", () => {
  execFileSync(process.execPath, ["build.mjs"], { cwd: root, stdio: "pipe" });
  const html = readFileSync(`${root}dist/index.html`, "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";

  test("the built page has its stylesheet and script inlined", () => {
    assert.ok(html.includes("<style>"));
    assert.equal(html.includes('href="css/styles.css"'), false);
    assert.ok(script.length > 1000);
  });

  test("the bundled script parses without running", () => {
    assert.doesNotThrow(() => new Function(script));
  });

  test("code containing $$ is not rewritten during the build", () => {
    assert.ok(script.includes("const $$ = "));
  });

  test("no ES module import or export statements survive in the bundle", () => {
    assert.doesNotMatch(script, /^\s*(import|export)\s/m);
  });

  test("no form is nested in the built page", () => {
    let depth = 0;
    let deepest = 0;
    for (const m of html.matchAll(/<(\/?)form\b/g)) {
      depth += m[1] ? -1 : 1;
      deepest = Math.max(deepest, depth);
    }
    assert.equal(deepest, 1);
  });
});
