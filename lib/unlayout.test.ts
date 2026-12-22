import { describe, expect, it } from "vitest";
import type { LeafNode, NodeModel } from "@/store/layoutSlice";
import { MAX_SIZE, MIN_SIZE, fromSpec, toJsonSpec, toPrompt } from "./layoutSpec";
import {
  ALPHA_BACKGROUND,
  ANALYSIS_MAX_SIDE,
  FLAT_TOLERANCE,
  MAX_DEPTH,
  MAX_PANES,
  MIN_GUTTER,
  MIN_IMAGE_SIDE,
  PANE_COLORS,
  RATIO_MAX,
  RATIO_MIN,
  normalizeSizes,
  recoverLayout,
  toLayoutTree,
  type RecoveredNode,
  type RecoveredPane,
  type RgbaImage,
} from "./unlayout";

type Rgb = readonly [number, number, number];

const BG: Rgb = [246, 245, 241];
const WHITE: Rgb = [255, 255, 255];
const DARK: Rgb = [32, 36, 48];
const MID: Rgb = [120, 132, 144];
const ACCENT: Rgb = [220, 96, 40];

function image(width: number, height: number, fill: Rgb = BG, alpha = 255): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const p = i * 4;
    data[p] = fill[0];
    data[p + 1] = fill[1];
    data[p + 2] = fill[2];
    data[p + 3] = alpha;
  }
  return { width, height, data };
}

function paint(
  img: RgbaImage,
  x: number,
  y: number,
  w: number,
  h: number,
  color: Rgb,
  alpha = 255
): void {
  for (let yy = Math.max(0, y); yy < Math.min(img.height, y + h); yy += 1) {
    for (let xx = Math.max(0, x); xx < Math.min(img.width, x + w); xx += 1) {
      const p = (yy * img.width + xx) * 4;
      img.data[p] = color[0];
      img.data[p + 1] = color[1];
      img.data[p + 2] = color[2];
      img.data[p + 3] = alpha;
    }
  }
}

function flatten(node: RecoveredNode, out: RecoveredPane[] = []): RecoveredPane[] {
  if (node.kind === "pane") {
    out.push(node);
    return out;
  }
  flatten(node.first, out);
  flatten(node.second, out);
  return out;
}

function leavesOf(node: NodeModel): LeafNode[] {
  if (node.type === "leaf") return [node];
  return [...leavesOf(node.children[0]), ...leavesOf(node.children[1])];
}

function splitNodesOf(node: NodeModel): string[] {
  if (node.type === "leaf") return [];
  return [node.id, ...splitNodesOf(node.children[0]), ...splitNodesOf(node.children[1])];
}

/** A nested dashboard: header, sidebar, hero, content. */
function dashboardFixture(): RgbaImage {
  const img = image(400, 300);
  paint(img, 12, 12, 376, 48, DARK); // header
  paint(img, 12, 76, 96, 212, MID); // sidebar
  paint(img, 124, 76, 264, 100, ACCENT); // hero
  paint(img, 124, 192, 264, 96, DARK); // content
  return img;
}

describe("recoverLayout", () => {
  it("returns a single pane for a blank image", () => {
    const layout = recoverLayout(image(240, 160));

    expect(layout.panes).toBe(1);
    expect(layout.splits).toBe(0);
    expect(layout.depth).toBe(1);
    expect(layout.gutters).toEqual([]);
    expect(layout.hitPaneLimit).toBe(false);
    expect(layout.root).toEqual({ kind: "pane", rect: { x: 0, y: 0, w: 240, h: 160 } });
  });

  it("splits two columns at a vertical background gutter", () => {
    const img = image(320, 200);
    paint(img, 8, 8, 128, 184, DARK); // ends at x=135
    paint(img, 152, 8, 160, 184, MID); // starts at x=152

    const layout = recoverLayout(img);
    expect(layout.panes).toBe(2);
    expect(layout.splits).toBe(1);
    expect(layout.depth).toBe(2);
    expect(layout.root.kind).toBe("split");
    if (layout.root.kind !== "split") return;
    expect(layout.root.orientation).toBe("row");
    expect(layout.root.ratio).toBeCloseTo(0.45, 5);
    expect(layout.root.first.rect).toEqual({ x: 0, y: 0, w: 144, h: 200 });
    expect(layout.root.second.rect).toEqual({ x: 144, y: 0, w: 176, h: 200 });
    expect(layout.gutters).toEqual([
      { orientation: "row", at: 144, start: 0, end: 200 },
    ]);
  });

  it("splits stacked rows at a horizontal background gutter", () => {
    const img = image(320, 200);
    paint(img, 8, 8, 304, 72, DARK); // ends at y=79
    paint(img, 8, 96, 304, 96, MID); // starts at y=96

    const layout = recoverLayout(img);
    expect(layout.root.kind).toBe("split");
    if (layout.root.kind !== "split") return;
    expect(layout.root.orientation).toBe("col");
    expect(layout.root.ratio).toBeCloseTo(0.44, 5);
    expect(layout.panes).toBe(2);
    expect(layout.gutters).toEqual([
      { orientation: "col", at: 88, start: 0, end: 320 },
    ]);
  });

  it("recovers a nested dashboard in reading order", () => {
    const layout = recoverLayout(dashboardFixture());

    expect(layout.panes).toBe(4);
    expect(layout.splits).toBe(3);
    expect(layout.depth).toBe(4);
    expect(layout.hitPaneLimit).toBe(false);

    expect(layout.root.kind).toBe("split");
    if (layout.root.kind !== "split") return;

    // Root: header over the rest.
    expect(layout.root.orientation).toBe("col");
    expect(layout.root.ratio).toBeCloseTo(68 / 300, 6);
    expect(layout.root.first.rect).toEqual({ x: 0, y: 0, w: 400, h: 68 });

    // Body: sidebar beside main.
    const body = layout.root.second;
    expect(body.kind).toBe("split");
    if (body.kind !== "split") return;
    expect(body.orientation).toBe("row");
    expect(body.ratio).toBeCloseTo(116 / 400, 6);
    expect(body.first.kind).toBe("pane");
    expect(body.second.kind).toBe("split");

    // Main: hero over content.
    const main = body.second;
    if (main.kind !== "split") return;
    expect(main.orientation).toBe("col");
    expect(main.ratio).toBeCloseTo(0.5, 6);
    expect(main.first.kind).toBe("pane");
    expect(main.second.kind).toBe("pane");

    expect(layout.gutters).toEqual([
      { orientation: "col", at: 68, start: 0, end: 400 },
      { orientation: "row", at: 116, start: 68, end: 300 },
      { orientation: "col", at: 184, start: 116, end: 400 },
    ]);
  });

  it("ignores outer page padding instead of turning it into panes", () => {
    const img = image(240, 160);
    paint(img, 20, 20, 200, 120, DARK);

    const layout = recoverLayout(img);
    expect(layout.panes).toBe(1);
    expect(layout.splits).toBe(0);
  });

  it("ignores gaps narrower than MIN_GUTTER", () => {
    const narrow = image(320, 140);
    paint(narrow, 8, 8, 90, 124, DARK); // ends at x=97
    paint(narrow, 101, 8, 211, 124, MID); // 3 px gap: x=98..100
    expect(MIN_GUTTER).toBe(4);
    expect(recoverLayout(narrow).panes).toBe(1);

    const wide = image(320, 140);
    paint(wide, 8, 8, 90, 124, DARK); // ends at x=97
    paint(wide, 102, 8, 210, 124, MID); // 4 px gap: x=98..101
    const layout = recoverLayout(wide);
    expect(layout.panes).toBe(2);
    expect(layout.root.kind).toBe("split");
  });

  it("accepts noise within FLAT_TOLERANCE in a gutter", () => {
    const img = image(320, 200);
    paint(img, 8, 8, 128, 184, DARK);
    paint(img, 152, 8, 160, 184, MID);
    // Speckle the 16 px gutter: each channel varies inside tolerance.
    for (let y = 0; y < 200; y += 1) {
      for (let x = 136; x < 152; x += 1) {
        const delta = (y % 5) - 2; // -2..2
        const p = (y * img.width + x) * 4;
        img.data[p] = BG[0] + delta;
        img.data[p + 1] = BG[1] - delta;
        img.data[p + 2] = BG[2] + delta;
        img.data[p + 3] = 255;
      }
    }

    expect(FLAT_TOLERANCE).toBeGreaterThanOrEqual(4);
    const layout = recoverLayout(img);
    expect(layout.panes).toBe(2);
    expect(layout.root.kind).toBe("split");
    if (layout.root.kind === "split") {
      expect(layout.root.orientation).toBe("row");
    }
  });

  it("rejects a gutter that varies beyond FLAT_TOLERANCE", () => {
    const img = image(320, 200);
    paint(img, 8, 8, 128, 184, DARK);
    paint(img, 152, 8, 160, 184, MID);
    for (let y = 0; y < 200; y += 1) {
      for (let x = 136; x < 152; x += 1) {
        const p = (y * img.width + x) * 4;
        img.data[p] = y % 41 < 20 ? 210 : 40;
        img.data[p + 1] = 120;
        img.data[p + 2] = 120;
        img.data[p + 3] = 255;
      }
    }

    expect(recoverLayout(img).panes).toBe(1);
  });

  it("treats transparent bands as background even without a border colour", () => {
    const img = image(300, 180, BG, 0);
    paint(img, 10, 10, 120, 160, DARK);
    paint(img, 160, 10, 120, 160, DARK);
    // Columns 130..159 stay transparent.
    expect(recoverLayout(img).panes).toBe(2);
  });

  it("does not cut a light band that is close to, but not, the page background", () => {
    const img = image(320, 240);
    paint(img, 8, 8, 304, 40, DARK); // header, ends at y=47
    // Bottom region starts at y=56 after the root cut. A near-background white
    // strip spans that region but is 9 levels away from BG (> BG_TOLERANCE).
    paint(img, 100, 56, 24, 184, WHITE);

    const layout = recoverLayout(img);
    // Only the header cut: 2 panes. The white strip must not become a gutter,
    // even though it is flat, narrow and spans the bottom region.
    expect(layout.panes).toBe(2);
    expect(layout.splits).toBe(1);
    expect(layout.root.kind).toBe("split");
    if (layout.root.kind === "split") {
      expect(layout.root.orientation).toBe("col");
      expect(layout.root.second.kind).toBe("pane");
    }
  });

  it("caps recovery at MAX_PANES and keeps the structure", () => {
    const panelWidth = 28;
    const gap = 6;
    const count = 20;
    const width = 8 * 2 + count * panelWidth + (count - 1) * gap; // 690
    const img = image(width, 100);
    for (let i = 0; i < count; i += 1) {
      paint(img, 8 + i * (panelWidth + gap), 8, panelWidth, 84, DARK);
    }

    const layout = recoverLayout(img);
    expect(layout.hitPaneLimit).toBe(true);
    expect(layout.panes).toBe(MAX_PANES);
    expect(layout.splits).toBe(MAX_PANES - 1);

    const panes = flatten(layout.root);
    expect(panes).toHaveLength(MAX_PANES);
    const area = panes.reduce((sum, pane) => sum + pane.rect.w * pane.rect.h, 0);
    expect(area).toBe(width * 100);

    // Every split partitions its own rect exactly between its children.
    const check = (node: RecoveredNode): void => {
      if (node.kind === "pane") return;
      const { rect, first, second } = node;
      expect(first.rect.x).toBeGreaterThanOrEqual(rect.x);
      expect(first.rect.y).toBeGreaterThanOrEqual(rect.y);
      if (node.orientation === "row") {
        expect(first.rect.x + first.rect.w).toBe(second.rect.x);
        expect(first.rect.w + second.rect.w).toBe(rect.w);
        expect(first.rect.h).toBe(rect.h);
        expect(second.rect.h).toBe(rect.h);
      } else {
        expect(first.rect.y + first.rect.h).toBe(second.rect.y);
        expect(first.rect.h + second.rect.h).toBe(rect.h);
        expect(first.rect.w).toBe(rect.w);
        expect(second.rect.w).toBe(rect.w);
      }
      check(first);
      check(second);
    };
    check(layout.root);
  });

  it("is deterministic and does not mutate the input", () => {
    const img = dashboardFixture();
    const snapshot = Uint8ClampedArray.from(img.data);

    const first = recoverLayout(img);
    const second = recoverLayout(img);

    expect(second).toEqual(first);
    expect(Array.from(img.data)).toEqual(Array.from(snapshot));
  });

  it("rejects malformed image data", () => {
    expect(() => recoverLayout({ width: 0, height: 10, data: new Uint8ClampedArray(0) })).toThrow(
      RangeError
    );
    expect(() =>
      recoverLayout({ width: 10, height: 10, data: new Uint8ClampedArray(16) })
    ).toThrow(RangeError);
  });

  it("keeps exported constants aligned with the builder", () => {
    expect(RATIO_MIN).toBe(MIN_SIZE);
    expect(RATIO_MAX).toBe(MAX_SIZE);
    expect(ANALYSIS_MAX_SIDE).toBe(640);
    expect(ALPHA_BACKGROUND).toBe(32);
    expect(MAX_DEPTH).toBe(8);
    expect(MIN_IMAGE_SIDE).toBe(16);
    expect(PANE_COLORS).toHaveLength(7);
  });
});

describe("toLayoutTree", () => {
  it("labels panes in reading order and clamps split ratios", () => {
    const layout = recoverLayout(dashboardFixture());
    const tree = toLayoutTree(layout);

    expect(tree.leafCount).toBe(4);
    expect(tree.splitCount).toBe(3);
    expect(tree.idSeq).toBe(5);
    expect(tree.splitSeq).toBe(4);

    const leaves = leavesOf(tree.root);
    expect(leaves.map((leaf) => leaf.label)).toEqual(["Pane 1", "Pane 2", "Pane 3", "Pane 4"]);
    expect(leaves.map((leaf) => leaf.id)).toEqual(["leaf-1", "leaf-2", "leaf-3", "leaf-4"]);
    expect(leaves.map((leaf) => leaf.color)).toEqual(PANE_COLORS.slice(0, 4));

    const splitIds = splitNodesOf(tree.root);
    expect(splitIds).toEqual(["split-1", "split-2", "split-3"]);
    expect(new Set(splitIds).size).toBe(3);

    // Every pair of sibling ratios sums to 1 and stays inside 0.1–0.9.
    const checkSizes = (node: NodeModel): void => {
      if (node.type === "leaf") return;
      const [a, b] = node.sizes;
      expect(a).toBeGreaterThanOrEqual(RATIO_MIN);
      expect(a).toBeLessThanOrEqual(RATIO_MAX);
      expect(b).toBeGreaterThanOrEqual(RATIO_MIN);
      expect(b).toBeLessThanOrEqual(RATIO_MAX);
      expect(a + b).toBeCloseTo(1, 6);
      checkSizes(node.children[0]);
      checkSizes(node.children[1]);
    };
    checkSizes(tree.root);
  });

  it("round-trips through the layout spec parser and prompt", () => {
    const tree = toLayoutTree(recoverLayout(dashboardFixture()));
    const spec = toJsonSpec(tree.root);
    const parsed = fromSpec(spec);

    expect(parsed.ok).toBe(true);
    const prompt = toPrompt(tree.root);
    expect(prompt).toContain("Pane 1");
    expect(prompt).toContain("Pane 4");
  });

  it("normalizes ratios into the builder invariant", () => {
    expect(normalizeSizes(0.02)).toEqual([0.1, 0.9]);
    expect(normalizeSizes(0.98)).toEqual([0.9, 0.1]);
    expect(normalizeSizes(0.33333)).toEqual([0.333, 0.667]);
    expect(normalizeSizes(Number.NaN)).toEqual([0.5, 0.5]);
    const [a, b] = normalizeSizes(0.4567);
    expect(a + b).toBeCloseTo(1, 9);
  });

  it("keeps unique ids when the builder splits a recovered leaf next", () => {
    const tree = toLayoutTree(recoverLayout(dashboardFixture()));
    expect(tree.idSeq).toBe(5);
    expect(`leaf-${tree.idSeq}`).toBe("leaf-5");
    expect(`split-${tree.splitSeq}`).toBe("split-4");
    expect(leavesOf(tree.root).map((leaf) => leaf.id)).not.toContain(`leaf-${tree.idSeq}`);
    expect(splitNodesOf(tree.root)).not.toContain(`split-${tree.splitSeq}`);
  });
});
