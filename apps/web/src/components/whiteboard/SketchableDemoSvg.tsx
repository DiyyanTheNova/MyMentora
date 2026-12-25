// ---- Path: apps/web/src/components/whiteboard/SketchableDemoSvg.tsx ----
"use client";

import { createElement, useEffect, useState, type ReactNode } from "react";

const LOCAL_DEMO_SVG_RE = /^\/demos\/[a-z0-9-]+\.svg$/;

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "line",
  "polyline",
  "polygon",
  "circle",
  "ellipse",
  "rect",
  "text",
  "tspan",
  "defs",
  "marker",
  "linearGradient",
  "stop",
  "clipPath",
]);

/** Lowercase SVG attribute name -> React JSX prop name. Strictly allowlisted; zero `on*`, `style`, or external URLs. */
const ATTR_MAP: Readonly<Record<string, string>> = {
  xmlns: "xmlns",
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  width: "width",
  height: "height",
  x: "x",
  y: "y",
  x1: "x1",
  y1: "y1",
  x2: "x2",
  y2: "y2",
  cx: "cx",
  cy: "cy",
  r: "r",
  rx: "rx",
  ry: "ry",
  d: "d",
  points: "points",
  transform: "transform",
  id: "id",
  fill: "fill",
  "fill-opacity": "fillOpacity",
  "fill-rule": "fillRule",
  stroke: "stroke",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "stroke-dasharray": "strokeDasharray",
  "stroke-dashoffset": "strokeDashoffset",
  "stroke-miterlimit": "strokeMiterlimit",
  "stroke-opacity": "strokeOpacity",
  opacity: "opacity",
  "clip-path": "clipPath",
  "clip-rule": "clipRule",
  "font-family": "fontFamily",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-style": "fontStyle",
  "text-anchor": "textAnchor",
  "dominant-baseline": "dominantBaseline",
  "letter-spacing": "letterSpacing",
  dx: "dx",
  dy: "dy",
  "marker-start": "markerStart",
  "marker-mid": "markerMid",
  "marker-end": "markerEnd",
  markerwidth: "markerWidth",
  markerheight: "markerHeight",
  refx: "refX",
  refy: "refY",
  orient: "orient",
  offset: "offset",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
};

const URL_ATTRS = new Set(["fill", "stroke", "clip-path", "marker-start", "marker-mid", "marker-end"]);

export type SafeSvgNode = {
  tag: string;
  props: Record<string, string>;
  children: Array<SafeSvgNode | string>;
};

const svgCache = new Map<string, SafeSvgNode | null>();
const pendingFetches = new Map<string, Promise<SafeSvgNode | null>>();

function isSafeAttrValue(lowerAttr: string, value: string): boolean {
  const trimmed = value.trim();
  if (/javascript:|data:|https?:|\/\//i.test(trimmed)) return false;
  if (URL_ATTRS.has(lowerAttr) && /url\s*\(/i.test(trimmed)) {
    return /^url\(\s*#[a-zA-Z0-9_-]+\s*\)$/.test(trimmed);
  }
  return true;
}

function canonicalTagName(rawTag: string): string | null {
  if (ALLOWED_SVG_TAGS.has(rawTag)) return rawTag;
  const lower = rawTag.toLowerCase();
  if (lower === "lineargradient") return "linearGradient";
  if (lower === "clippath") return "clipPath";
  return ALLOWED_SVG_TAGS.has(lower) ? lower : null;
}

function convertElement(el: Element): SafeSvgNode | null {
  const tag = canonicalTagName(el.tagName);
  if (!tag) return null;

  const props: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    const lower = attr.name.toLowerCase();
    if (lower.startsWith("on") || lower === "href" || lower === "xlink:href" || lower === "style") continue;
    const reactProp = ATTR_MAP[lower];
    if (!reactProp) continue;
    if (!isSafeAttrValue(lower, attr.value)) continue;
    props[reactProp] = attr.value;
  }

  const children: Array<SafeSvgNode | string> = [];
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 1) {
      const converted = convertElement(child as Element);
      if (converted) children.push(converted);
    } else if (child.nodeType === 3) {
      const text = child.textContent ?? "";
      if (text.trim().length > 0) children.push(text);
    }
  }
  return { tag, props, children };
}

/**
 * Parses an SVG string into a strictly allowlisted tree of native React-renderable nodes.
 * Strips `<script>`, `<foreignObject>`, `on*` handlers, `style`, `href`, and external URLs.
 * Zero raw-HTML injection — always renders native React SVG elements.
 */
export function parseSafeSvgTree(svgText: string): SafeSvgNode | null {
  if (typeof DOMParser === "undefined") return null;
  try {
    const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
    if (doc.querySelector("parsererror")) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== "svg") return null;
    return convertElement(root);
  } catch {
    return null;
  }
}

function renderSvgNode(node: SafeSvgNode, key: string): ReactNode {
  const kids = node.children.map((child, idx) =>
    typeof child === "string" ? child : renderSvgNode(child, `${key}-${idx}`),
  );
  return createElement(node.tag, { ...node.props, key }, ...kids);
}

function fetchDemoSvg(src: string): Promise<SafeSvgNode | null> {
  const cached = svgCache.get(src);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = pendingFetches.get(src);
  if (existing) return existing;

  const task = fetch(src, { credentials: "same-origin" })
    .then((res) => (res.ok ? res.text() : null))
    .then((text) => (text ? parseSafeSvgTree(text) : null))
    .catch(() => null)
    .then((tree) => {
      svgCache.set(src, tree);
      return tree;
    })
    .finally(() => {
      pendingFetches.delete(src);
    });

  pendingFetches.set(src, task);
  return task;
}

export function clearDemoSvgCacheForTests(): void {
  svgCache.clear();
  pendingFetches.clear();
}

export type SketchableDemoSvgProps = {
  src: string;
  alt: string;
  className?: string | undefined;
};

/**
 * Fetches same-origin `/demos/*.svg` assets and renders them as safe inline SVG DOM
 * so `PenChoreographer` can sketch every path stroke-by-stroke at 60fps.
 * Falls back to `<img>` if fetch fails or if a non-SVG raster image is supplied.
 */
export function SketchableDemoSvg({ src, alt, className = "mx-auto max-h-48 w-full object-contain" }: SketchableDemoSvgProps) {
  const isDemoSvg = LOCAL_DEMO_SVG_RE.test(src);
  const [tree, setTree] = useState<SafeSvgNode | null | undefined>(() => (isDemoSvg ? svgCache.get(src) : undefined));

  useEffect(() => {
    if (!isDemoSvg) return;
    const cached = svgCache.get(src);
    if (cached !== undefined) {
      setTree(cached);
      return;
    }
    let active = true;
    void fetchDemoSvg(src).then((parsed) => {
      if (active) setTree(parsed);
    });
    return () => {
      active = false;
    };
  }, [isDemoSvg, src]);

  if (!isDemoSvg || tree === null) {
    return <img src={src} alt={alt} className={className} loading="lazy" />;
  }

  if (tree === undefined) {
    return <div className="mx-auto h-40 w-full" aria-label={alt} role="img" />;
  }

  const rootProps: Record<string, string | undefined> = {
    ...tree.props,
    className,
    role: "img",
    "aria-label": alt,
    "data-demo-svg": "",
  };
  delete rootProps.class;

  const kids = tree.children.map((child, idx) =>
    typeof child === "string" ? child : renderSvgNode(child, `d-${idx}`),
  );
  return createElement("svg", rootProps, ...kids);
}
