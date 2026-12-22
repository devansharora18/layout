import type { LeafNode, NodeModel, Orientation, SplitNode } from "@/store/layoutSlice";

/**
 * Unlayout's core: recover a flex split tree from a screenshot.
 *
 * A page is treated as a guillotine partition: recursively cut a region along
 * a full-span background gutter. A column (or row) is clear only if every
 * pixel in it matches the page background, so the result is deterministic —
 * no model, no network, no guesswork.
 */

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8ClampedArray | Uint8Array;
}

export const ANALYSIS_MAX_SIDE = 480;
export const MIN_GUTTER = 2;
export const MIN_PANE_FRAC = 0.04;
export const MIN_PANE_ABS = 6;
export const MAX_PANES = 16;
export const MAX_DEPTH = 8;
export const BG_TOLERANCE = 8;
export const BG_BORDER_WIDTH = 2;
export const BG_TOP_COLORS = 2;
export const BG_MIN_BORDER_SHARE = 0.03;
export const ALPHA_BACKGROUND = 32;
export const MIN_IMAGE_SIDE = 16;
export const RATIO_MIN = 0.1;
export const RATIO_MAX = 0.9;

/** Mirrors the builder palette in `store/layoutSlice`; kept here so the core
 *  stays free of runtime store imports. */
export const PANE_COLORS = [
  "#fafafa",
  "#d4d4d4",
  "#a3a3a3",
  "#737373",
  "#525252",
  "#e5e5e5",
  "#404040",
] as const;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RecoveredPane {
  kind: "pane";
  rect: Rect;
}

export interface RecoveredSplit {
  kind: "split";
  orientation: Orientation;
  /** First child's share along the cut axis (exact, unclamped). */
  ratio: number;
  rect: Rect;
  first: RecoveredNode;
  second: RecoveredNode;
}

export type RecoveredNode = RecoveredPane | RecoveredSplit;

/** One cut, in analysis pixels. `row` = a vertical cut line; `col` = a horizontal one. */
export interface Gutter {
  orientation: Orientation;
  at: number;
  start: number;
  end: number;
}

export interface RecoveredLayout {
  root: RecoveredNode;
  width: number;
  height: number;
  panes: number;
  splits: number;
  depth: number;
  gutters: Gutter[];
  /** True when the screenshot had more regions than `MAX_PANES`. */
  hitPaneLimit: boolean;
}

export interface LayoutTree {
  root: NodeModel;
  leafCount: number;
  splitCount: number;
  idSeq: number;
  splitSeq: number;
}

type Rgb = { r: number; g: number; b: number };
type Bucket = { count: number; r: number; g: number; b: number };
type Run = { start: number; end: number; length: number };
type Cut = { orientation: Orientation; run: Run; cut: number; ratio: number };

/* --------------------------------------------------------- background */

function findBackgroundCandidates(image: RgbaImage): Rgb[] {
  const { width, height, data } = image;
  const buckets = new Map<number, Bucket>();
  let opaque = 0;

  const visit = (x: number, y: number) => {
    const p = (y * width + x) * 4;
    if (data[p + 3] < ALPHA_BACKGROUND) return;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    opaque += 1;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  };

  for (let y = 0; y < height; y += 1) {
    const inBorderRow = y < BG_BORDER_WIDTH || y >= height - BG_BORDER_WIDTH;
    for (let x = 0; x < width; x += 1) {
      if (!inBorderRow && x >= BG_BORDER_WIDTH && x < width - BG_BORDER_WIDTH) continue;
      visit(x, y);
    }
  }

  if (opaque === 0) return [];

  const ranked = [...buckets.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0] - b[0])
    .filter(([, bucket]) => bucket.count >= opaque * BG_MIN_BORDER_SHARE)
    .slice(0, BG_TOP_COLORS);

  return ranked.map(([, bucket]) => ({
    r: Math.round(bucket.r / bucket.count),
    g: Math.round(bucket.g / bucket.count),
    b: Math.round(bucket.b / bucket.count),
  }));
}

function buildClearMask(image: RgbaImage, candidates: Rgb[]): Uint8Array {
  const { width, height, data } = image;
  const mask = new Uint8Array(width * height);

  for (let i = 0, p = 0; i < mask.length; i += 1, p += 4) {
    if (data[p + 3] < ALPHA_BACKGROUND) {
      mask[i] = 1;
      continue;
    }
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    for (const candidate of candidates) {
      if (
        Math.abs(r - candidate.r) <= BG_TOLERANCE &&
        Math.abs(g - candidate.g) <= BG_TOLERANCE &&
        Math.abs(b - candidate.b) <= BG_TOLERANCE
      ) {
        mask[i] = 1;
        break;
      }
    }
  }

  return mask;
}

/* ------------------------------------------------------------- slicing */

function scanRuns(
  mask: Uint8Array,
  imageWidth: number,
  rect: Rect,
  orientation: Orientation
): Run[] {
  const verticalCut = orientation === "row";
  const axisStart = verticalCut ? rect.x : rect.y;
  const axisEnd = verticalCut ? rect.x + rect.w : rect.y + rect.h;
  const crossStart = verticalCut ? rect.y : rect.x;
  const crossEnd = verticalCut ? rect.y + rect.h : rect.x + rect.w;

  const runs: Run[] = [];
  let runStart = -1;

  for (let axis = axisStart; axis < axisEnd; axis += 1) {
    let clear = true;
    for (let cross = crossStart; cross < crossEnd; cross += 1) {
      const x = verticalCut ? axis : cross;
      const y = verticalCut ? cross : axis;
      if (!mask[y * imageWidth + x]) {
        clear = false;
        break;
      }
    }
    if (clear) {
      if (runStart < 0) runStart = axis;
    } else if (runStart >= 0) {
      runs.push({ start: runStart, end: axis, length: axis - runStart });
      runStart = -1;
    }
  }

  if (runStart >= 0) {
    runs.push({ start: runStart, end: axisEnd, length: axisEnd - runStart });
  }

  return runs;
}

function betterRun(candidate: Run, current: Run, axisStart: number, axisEnd: number): boolean {
  if (candidate.length !== current.length) return candidate.length > current.length;
  const centre = (axisStart + axisEnd) / 2;
  const candidateDistance = Math.abs((candidate.start + candidate.end) / 2 - centre);
  const currentDistance = Math.abs((current.start + current.end) / 2 - centre);
  if (candidateDistance !== currentDistance) return candidateDistance < currentDistance;
  return candidate.start < current.start;
}

function findBestCut(
  mask: Uint8Array,
  imageWidth: number,
  rect: Rect,
  orientation: Orientation
): Cut | null {
  const verticalCut = orientation === "row";
  const axisStart = verticalCut ? rect.x : rect.y;
  const axisEnd = verticalCut ? rect.x + rect.w : rect.y + rect.h;
  const axisLength = axisEnd - axisStart;
  const minPane = Math.max(MIN_PANE_ABS, Math.round(axisLength * MIN_PANE_FRAC));

  let best: Run | null = null;
  for (const run of scanRuns(mask, imageWidth, rect, orientation)) {
    if (run.length < MIN_GUTTER) continue;
    const before = run.start - axisStart;
    const after = axisEnd - run.end;
    if (before < minPane || after < minPane) continue;
    if (!best || betterRun(run, best, axisStart, axisEnd)) best = run;
  }

  if (!best) return null;

  const cut = Math.round((best.start + best.end) / 2);
  return { orientation, run: best, cut, ratio: (cut - axisStart) / axisLength };
}

function pickCut(vertical: Cut | null, horizontal: Cut | null): Cut | null {
  if (!vertical) return horizontal;
  if (!horizontal) return vertical;
  if (vertical.run.length !== horizontal.run.length) {
    return vertical.run.length > horizontal.run.length ? vertical : horizontal;
  }
  const verticalBalance = Math.abs(vertical.ratio - 0.5);
  const horizontalBalance = Math.abs(horizontal.ratio - 0.5);
  if (verticalBalance !== horizontalBalance) {
    return verticalBalance < horizontalBalance ? vertical : horizontal;
  }
  return vertical;
}

function buildNode(
  mask: Uint8Array,
  imageWidth: number,
  rect: Rect,
  level: number
): RecoveredNode {
  if (level < MAX_DEPTH) {
    const vertical = findBestCut(mask, imageWidth, rect, "row");
    const horizontal = findBestCut(mask, imageWidth, rect, "col");
    const chosen = pickCut(vertical, horizontal);

    if (chosen) {
      const cut = chosen.cut;
      let firstRect: Rect;
      let secondRect: Rect;

      if (chosen.orientation === "row") {
        firstRect = { x: rect.x, y: rect.y, w: cut - rect.x, h: rect.h };
        secondRect = { x: cut, y: rect.y, w: rect.x + rect.w - cut, h: rect.h };
      } else {
        firstRect = { x: rect.x, y: rect.y, w: rect.w, h: cut - rect.y };
        secondRect = { x: rect.x, y: cut, w: rect.w, h: rect.y + rect.h - cut };
      }

      return {
        kind: "split",
        orientation: chosen.orientation,
        ratio: chosen.ratio,
        rect,
        first: buildNode(mask, imageWidth, firstRect, level + 1),
        second: buildNode(mask, imageWidth, secondRect, level + 1),
      };
    }
  }

  return { kind: "pane", rect };
}

/* ------------------------------------------------------------ pane cap */

function countLeaves(node: RecoveredNode): number {
  return node.kind === "pane" ? 1 : countLeaves(node.first) + countLeaves(node.second);
}

interface DeepestSplit {
  level: number;
  path: number[];
}

function findDeepestSplit(
  node: RecoveredNode,
  level: number,
  path: number[],
  best: DeepestSplit
): void {
  if (node.kind === "pane") return;
  if (level >= best.level) {
    best.level = level;
    best.path = path;
  }
  findDeepestSplit(node.first, level + 1, [...path, 0], best);
  findDeepestSplit(node.second, level + 1, [...path, 1], best);
}

function nodeAtPath(node: RecoveredNode, path: number[], index = 0): RecoveredNode | null {
  if (index === path.length) return node;
  if (node.kind !== "split") return null;
  return nodeAtPath(path[index] === 0 ? node.first : node.second, path, index + 1);
}

function replaceAtPath(
  node: RecoveredNode,
  path: number[],
  replacement: RecoveredNode,
  index = 0
): RecoveredNode {
  if (index === path.length) return replacement;
  if (node.kind !== "split") return node;
  return path[index] === 0
    ? { ...node, first: replaceAtPath(node.first, path, replacement, index + 1) }
    : { ...node, second: replaceAtPath(node.second, path, replacement, index + 1) };
}

/** Collapse the deepest splits until the tree fits the pane budget. Big
 *  structural cuts survive; only the finest detail is dropped. */
function collapseToPaneLimit(root: RecoveredNode): { root: RecoveredNode; hit: boolean } {
  let current = root;
  let hit = false;

  while (countLeaves(current) > MAX_PANES) {
    const best: DeepestSplit = { level: -1, path: [] };
    findDeepestSplit(current, 0, [], best);
    if (best.level < 0) break;
    const target = nodeAtPath(current, best.path);
    if (!target || target.kind !== "split") break;
    current = replaceAtPath(current, best.path, { kind: "pane", rect: target.rect });
    hit = true;
  }

  return { root: current, hit };
}

/* ------------------------------------------------------------- assemble */

function finalize(
  root: RecoveredNode,
  width: number,
  height: number,
  hitPaneLimit: boolean
): RecoveredLayout {
  const gutters: Gutter[] = [];
  let panes = 0;
  let splits = 0;
  let depth = 1;

  const walk = (node: RecoveredNode, level: number): void => {
    depth = Math.max(depth, level);
    if (node.kind === "pane") {
      panes += 1;
      return;
    }
    splits += 1;
    const { rect } = node;
    if (node.orientation === "row") {
      gutters.push({
        orientation: "row",
        at: node.first.rect.x + node.first.rect.w,
        start: rect.y,
        end: rect.y + rect.h,
      });
    } else {
      gutters.push({
        orientation: "col",
        at: node.first.rect.y + node.first.rect.h,
        start: rect.x,
        end: rect.x + rect.w,
      });
    }
    walk(node.first, level + 1);
    walk(node.second, level + 1);
  };

  walk(root, 1);

  return { root, width, height, panes, splits, depth, gutters, hitPaneLimit };
}

/**
 * Recover the layout tree of a screenshot.
 * @throws RangeError when the pixel buffer does not match the dimensions.
 */
export function recoverLayout(image: RgbaImage): RecoveredLayout {
  const { width, height, data } = image;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError("Image dimensions must be positive integers.");
  }
  if (data.length < width * height * 4) {
    throw new RangeError("Image data is shorter than width × height × 4 bytes.");
  }

  const candidates = findBackgroundCandidates(image);
  const mask = buildClearMask(image, candidates);
  const root = buildNode(mask, width, { x: 0, y: 0, w: width, h: height }, 0);
  const collapsed = collapseToPaneLimit(root);
  return finalize(collapsed.root, width, height, collapsed.hit);
}

/* ------------------------------------------------------ builder tree */

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Clamp a recovered ratio to the builder's 0.1–0.9 invariant. */
export function normalizeSizes(ratio: number): [number, number] {
  const safe = Number.isFinite(ratio) ? ratio : 0.5;
  const first = round3(Math.min(RATIO_MAX, Math.max(RATIO_MIN, safe)));
  return [first, round3(1 - first)];
}

/** Convert a recovered layout into the builder's `NodeModel` shape. */
export function toLayoutTree(layout: RecoveredLayout): LayoutTree {
  let leaves = 0;
  let splits = 0;

  const convert = (node: RecoveredNode): NodeModel => {
    if (node.kind === "pane") {
      leaves += 1;
      const leaf: LeafNode = {
        id: `leaf-${leaves}`,
        type: "leaf",
        label: `Pane ${leaves}`,
        color: PANE_COLORS[(leaves - 1) % PANE_COLORS.length],
      };
      return leaf;
    }

    splits += 1;
    const split: SplitNode = {
      id: `split-${splits}`,
      type: "split",
      orientation: node.orientation,
      sizes: normalizeSizes(node.ratio),
      children: [convert(node.first), convert(node.second)],
    };
    return split;
  };

  const root = convert(layout.root);
  return {
    root,
    leafCount: leaves,
    splitCount: splits,
    idSeq: leaves + 1,
    splitSeq: splits + 1,
  };
}
