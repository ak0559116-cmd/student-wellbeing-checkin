// Produces dist/index.html: one self-contained file with the CSS inlined and the
// ES modules bundled into a single classic script. No dependencies, no network.
//
// Each module becomes an IIFE that returns its exports; modules that import from
// others receive those names through a destructuring prelude. Modules are listed
// in dependency order.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const ORDER = [
  "js/logic.js",
  "js/storage.js",
  "js/chart.js",
  "js/reminders.js",
  "js/timer.js",
  "js/effects.js",
  "js/app.js",
];
const moduleVar = (file) => "m_" + file.split("/").pop().replace(/\.js$/, "");

let bundle = "";
for (const file of ORDER) {
  let src = readFileSync(file, "utf8");

  const exported = [...src.matchAll(/^export\s+(?:async\s+)?(?:const|let|function|class)\s+(\w+)/gm)]
    .map((m) => m[1]);

  const prelude = [...src.matchAll(/^import\s*\{([^}]+)\}\s*from\s*"\.\/([\w.-]+)\.js";?$/gm)]
    .map((m) => `const { ${m[1].trim()} } = ${"m_" + m[2]};`)
    .join("\n");

  src = src
    .replace(/^import\s.*$/gm, "")
    .replace(/^export\s+/gm, "");

  const isEntry = file === "js/app.js";
  const returns = isEntry ? "" : `\nreturn { ${exported.join(", ")} };`;
  const body = `${prelude}\n${src}${returns}`;

  bundle += isEntry
    ? `(() => {\n${body}\n})();\n`
    : `const ${moduleVar(file)} = (() => {\n${body}\n})();\n`;
}

if (/^\s*(import|export)\s/m.test(bundle)) {
  throw new Error("Bundle still contains import/export statements");
}

let html = readFileSync("index.html", "utf8");
const css = readFileSync("css/styles.css", "utf8");

const linkTag = '<link rel="stylesheet" href="css/styles.css">';
const scriptTag = '<script type="module" src="js/app.js"></script>';
if (!html.includes(linkTag) || !html.includes(scriptTag)) {
  throw new Error("index.html no longer contains the expected asset tags");
}

// Use replacer functions: in a plain string replacement, "$$" in the code
// would be rewritten to "$" and silently break the bundle.
html = html
  .replace(linkTag, () => `<style>\n${css}</style>`)
  .replace(scriptTag, () => `<script>\n${bundle}</script>`);

mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", html);
console.log(`Built dist/index.html (${(html.length / 1024).toFixed(1)} KB)`);
