const SVG = "http://www.w3.org/2000/svg";
const SURFACE = "[data-terminal-card-surface], [data-float-panel]";

function svg<K extends keyof SVGElementTagNameMap>(
  document: Document,
  name: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  return node;
}

/** Replace the card's RGB wherever a terminal paints, keeping the card's alpha. */
export function attachCardCellPaint(host: HTMLElement) {
  const surface = host.closest<HTMLElement>(SURFACE);
  if (surface === null) return null;
  const document = surface.ownerDocument;
  let defs = surface.querySelector<SVGDefsElement>(
    ":scope > svg[data-terminal-card-filter] > defs",
  );
  if (defs === null) {
    const id = `terminal-card-${crypto.randomUUID()}`;
    const tree = svg(document, "svg", {
      width: "0",
      height: "0",
      "aria-hidden": "true",
      "data-terminal-card-filter": "",
    });
    tree.style.position = "absolute";
    defs = svg(document, "defs", {});
    const filter = svg(document, "filter", {
      id,
      x: "0",
      y: "0",
      width: "100%",
      height: "100%",
      "color-interpolation-filters": "sRGB",
    });
    filter.append(
      svg(document, "feImage", { href: `#${id}-cells` }),
      svg(document, "feComposite", { in2: "SourceGraphic", operator: "atop" }),
    );
    defs.append(filter, svg(document, "svg", { id: `${id}-cells` }));
    tree.append(defs);
    const paint = document.createElement("div");
    paint.setAttribute("data-terminal-card-paint", "");
    paint.setAttribute("aria-hidden", "true");
    paint.style.filter = `url("#${id}")`;
    surface.prepend(tree, paint);
    surface.setAttribute("data-terminal-card-composited", "");
  }
  const image = defs.querySelector("svg")!;
  const group = svg(document, "g", { "shape-rendering": "crispEdges" });
  image.append(group);

  let previous = new Map<string, SVGPathElement>();
  return {
    surface,
    paint(box: DOMRect, paths: ReadonlyMap<string, string>) {
      image.setAttribute("width", String(box.width));
      image.setAttribute("height", String(box.height));
      const next = new Map<string, SVGPathElement>();
      for (const [color, data] of paths) {
        const path =
          previous.get(color) ?? svg(document, "path", { fill: color });
        if (path.getAttribute("d") !== data) path.setAttribute("d", data);
        if (path.parentNode === null) group.append(path);
        next.set(color, path);
      }
      for (const [color, path] of previous) {
        if (!next.has(color)) path.remove();
      }
      previous = next;
    },
    detach() {
      group.remove();
      if (image.childElementCount === 0) {
        defs.parentElement?.remove();
        surface.removeAttribute("data-terminal-card-composited");
        surface.querySelector(":scope > [data-terminal-card-paint]")?.remove();
      }
    },
  };
}
