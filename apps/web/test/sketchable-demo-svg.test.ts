// @vitest-environment jsdom
// ---- Path: apps/web/test/sketchable-demo-svg.test.ts ----
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSafeSvgTree, type SafeSvgNode } from "../src/components/whiteboard/SketchableDemoSvg";

function collectTags(node: SafeSvgNode, out = new Set<string>()): Set<string> {
  out.add(node.tag);
  for (const c of node.children) {
    if (typeof c !== "string") collectTags(c, out);
  }
  return out;
}

function collectPropKeys(node: SafeSvgNode, out = new Set<string>()): Set<string> {
  for (const k of Object.keys(node.props)) out.add(k);
  for (const c of node.children) {
    if (typeof c !== "string") collectPropKeys(c, out);
  }
  return out;
}

describe("SketchableDemoSvg sanitizer & zero dangerouslySetInnerHTML", () => {
  it("strips <script>, <foreignObject>, on* handlers, style, href, and external URLs", () => {
    const dirty = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
        <script>alert('xss')</script>
        <foreignObject><div>evil</div></foreignObject>
        <path d="M0 0 L10 10" stroke="#141722" onclick="steal()" style="fill:red" fill="url(https://evil.example/x)" />
        <image href="https://evil.example/p.png" />
        <circle cx="50" cy="50" r="10" fill="url(#localGrad)" />
      </svg>
    `;

    const tree = parseSafeSvgTree(dirty);
    expect(tree).not.toBeNull();
    const tags = collectTags(tree!);
    const props = collectPropKeys(tree!);

    expect(tags.has("script")).toBe(false);
    expect(tags.has("foreignObject")).toBe(false);
    expect(tags.has("image")).toBe(false);
    expect(tags.has("path")).toBe(true);
    expect(tags.has("circle")).toBe(true);

    expect(props.has("onload")).toBe(false);
    expect(props.has("onclick")).toBe(false);
    expect(props.has("style")).toBe(false);
    expect(props.has("href")).toBe(false);

    const pathNode = tree!.children.find((c): c is SafeSvgNode => typeof c !== "string" && c.tag === "path");
    expect(pathNode?.props.fill).toBeUndefined();

    const circleNode = tree!.children.find((c): c is SafeSvgNode => typeof c !== "string" && c.tag === "circle");
    expect(circleNode?.props.fill).toBe("url(#localGrad)");
  });

  it("never uses dangerouslySetInnerHTML in SketchableDemoSvg.tsx or IllustrationSlot.tsx", () => {
    const sketchSrc = readFileSync(resolve(process.cwd(), "src/components/whiteboard/SketchableDemoSvg.tsx"), "utf8");
    const slotSrc = readFileSync(resolve(process.cwd(), "src/components/whiteboard/slots/IllustrationSlot.tsx"), "utf8");
    expect(sketchSrc).not.toContain("dangerouslySetInnerHTML");
    expect(slotSrc).not.toContain("dangerouslySetInnerHTML");
  });
});
