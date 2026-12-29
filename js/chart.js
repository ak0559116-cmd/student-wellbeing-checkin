// A small SVG line chart. Null values break the line, so missing days appear as gaps.

const NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

export function renderLineChart(svg, values, { min, max, label }) {
  const W = 640;
  const H = 180;
  const P = { top: 12, right: 10, bottom: 12, left: 32 };
  const innerW = W - P.left - P.right;
  const innerH = H - P.top - P.bottom;
  const n = values.length;

  const x = (i) => P.left + (n <= 1 ? innerW / 2 : (i * innerW) / (n - 1));
  const y = (v) => P.top + (1 - (v - min) / (max - min)) * innerH;

  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.replaceChildren();

  const title = el("title");
  title.textContent = label;
  svg.append(title);

  for (const tick of [min, (min + max) / 2, max]) {
    svg.append(el("line", { x1: P.left, x2: W - P.right, y1: y(tick), y2: y(tick), class: "grid" }));
    const text = el("text", { x: P.left - 6, y: y(tick) + 4, class: "tick", "text-anchor": "end" });
    text.textContent = String(tick);
    svg.append(text);
  }

  let path = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null || v === undefined) {
      pen = false;
      return;
    }
    path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  if (path) svg.append(el("path", { d: path.trim(), class: "line" }));

  values.forEach((v, i) => {
    if (v === null || v === undefined) return;
    svg.append(el("circle", { cx: x(i).toFixed(1), cy: y(v).toFixed(1), r: 3.5, class: "dot" }));
  });
}
