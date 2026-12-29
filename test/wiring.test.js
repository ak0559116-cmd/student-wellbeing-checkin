// Regression guard for the wiring between index.html and js/app.js.
// These checks would have caught the nested-form bug that broke the page.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ROUTES } from "../js/logic.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");

const htmlIds = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const usedIds = new Set([
  ...[...app.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]),
  ...[...app.matchAll(/(?<![\w.])on\("([^"]+)"/g)].map((m) => m[1]),
  ...[...app.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]),
  ...[...app.matchAll(/\["([^"]+)",\s*"([^"]+)"\]\.forEach/g)].flatMap((m) => [m[1], m[2]]),
]);
// ids the script reads by value rather than by a literal string
const dynamic = new Set(["journal-q", "journal-from", "journal-to"]);

describe("HTML structure", () => {
  test("forms are never nested, because the browser would drop the inner form", () => {
    let depth = 0;
    let deepest = 0;
    for (const m of html.matchAll(/<(\/?)form\b/g)) {
      depth += m[1] ? -1 : 1;
      deepest = Math.max(deepest, depth);
    }
    assert.equal(deepest, 1, "a form is nested inside another form");
    assert.equal(depth, 0, "a form tag is unclosed");
  });

  test("every id is unique", () => {
    const all = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), []);
  });

  test("every route has a navigation link and a matching section", () => {
    for (const r of ROUTES) {
      assert.ok(html.includes(`data-route="${r}"`), `missing nav link for ${r}`);
      assert.ok(htmlIds.has(`view-${r}`), `missing section view-${r}`);
    }
  });

  test("every nav link points at a real route", () => {
    const links = [...html.matchAll(/data-route="([^"]+)"/g)].map((m) => m[1]);
    for (const l of links) assert.ok(ROUTES.includes(l), `unknown route ${l}`);
  });
});

describe("JavaScript wiring", () => {
  test("every element the script uses exists in the HTML", () => {
    // Only plain ids count. CSS selectors such as ".nav a" are not element ids.
    const plainIds = [...usedIds].filter((id) => /^[a-z][a-z0-9-]*$/.test(id));
    const missing = plainIds.filter((id) => !htmlIds.has(id) && !dynamic.has(id));
    assert.deepEqual(missing, []);
  });

  test("the save button starts disabled until storage is ready", () => {
    assert.match(html, /id="save"[^>]*disabled/);
  });

  test("no direct addEventListener on a lookup that could be null", () => {
    assert.doesNotMatch(app, /\$\("[^"]+"\)\.addEventListener/);
  });

  test("every heading the router focuses exists", () => {
    for (const id of ["hello", "h-habits", "h-journal", "h-trends", "h-focus", "h-breathe", "h-remind", "h-settings", "h-help"]) {
      assert.ok(htmlIds.has(id), `missing heading ${id}`);
    }
  });
});
