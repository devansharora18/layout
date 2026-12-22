import type {
  BreakpointId,
  LeafNode,
  NodeModel,
  Orientation,
  OverrideBreakpoint,
  SplitNode,
} from "@/store/layoutSlice";

/**
 * Responsive breakpoints are Tailwind's, mobile-first: base styles apply
 * everywhere, `sm` / `md` / `lg` override them from their min-width up, and a
 * larger breakpoint inherits anything it does not override itself.
 */

export interface BreakpointInfo {
  id: BreakpointId;
  label: string;
  minWidth: number;
  previewWidth: number;
}

export const BREAKPOINTS: readonly BreakpointInfo[] = [
  { id: "base", label: "Base", minWidth: 0, previewWidth: 390 },
  { id: "sm", label: "sm", minWidth: 640, previewWidth: 640 },
  { id: "md", label: "md", minWidth: 768, previewWidth: 768 },
  { id: "lg", label: "lg", minWidth: 1024, previewWidth: 1024 },
];

export const OVERRIDE_BREAKPOINTS: readonly OverrideBreakpoint[] = ["sm", "md", "lg"];

export function isOverrideBreakpoint(value: string): value is OverrideBreakpoint {
  return value === "sm" || value === "md" || value === "lg";
}

export function breakpointInfo(id: BreakpointId): BreakpointInfo {
  return BREAKPOINTS.find((breakpoint) => breakpoint.id === id) ?? BREAKPOINTS[0];
}

export function previousBreakpoint(id: BreakpointId): BreakpointId | null {
  switch (id) {
    case "base":
      return null;
    case "sm":
      return "base";
    case "md":
      return "sm";
    case "lg":
      return "md";
  }
}

/** [bp, previous, …, before base] — the cascade order for lookups. */
function cascadeFrom(bp: BreakpointId): BreakpointId[] {
  const order: BreakpointId[] = [bp];
  let current = previousBreakpoint(bp);
  while (current) {
    order.push(current);
    current = previousBreakpoint(current);
  }
  return order;
}

export function effectiveOrientation(split: SplitNode, bp: BreakpointId): Orientation {
  for (const candidate of cascadeFrom(bp)) {
    if (candidate === "base") break;
    const override = split.responsive?.[candidate]?.orientation;
    if (override !== undefined) return override;
  }
  return split.orientation;
}

export function effectiveSizes(split: SplitNode, bp: BreakpointId): [number, number] {
  for (const candidate of cascadeFrom(bp)) {
    if (candidate === "base") break;
    const override = split.responsive?.[candidate]?.sizes;
    if (override !== undefined) return override;
  }
  return split.sizes;
}

export function isLeafHidden(leaf: LeafNode, bp: BreakpointId): boolean {
  for (const candidate of cascadeFrom(bp)) {
    if (candidate === "base") break;
    const override = leaf.responsive?.[candidate]?.hidden;
    if (override !== undefined) return override;
  }
  return leaf.hidden === true;
}

/** A split with every leaf hidden is hidden as a whole. */
export function isSubtreeVisible(node: NodeModel, bp: BreakpointId): boolean {
  if (node.type === "leaf") return !isLeafHidden(node, bp);
  return isSubtreeVisible(node.children[0], bp) || isSubtreeVisible(node.children[1], bp);
}

export function leavesInOrder(node: NodeModel, out: LeafNode[] = []): LeafNode[] {
  if (node.type === "leaf") {
    out.push(node);
    return out;
  }
  leavesInOrder(node.children[0], out);
  leavesInOrder(node.children[1], out);
  return out;
}

export function countVisibleLeaves(root: NodeModel, bp: BreakpointId): number {
  return leavesInOrder(root).filter((leaf) => !isLeafHidden(leaf, bp)).length;
}

export function hasOverrideAt(node: NodeModel, bp: OverrideBreakpoint): boolean {
  if (node.type === "leaf") {
    return node.responsive?.[bp]?.hidden !== undefined;
  }
  const override = node.responsive?.[bp];
  return override?.orientation !== undefined || override?.sizes !== undefined;
}

export function treeHasOverridesAt(root: NodeModel, bp: OverrideBreakpoint): boolean {
  if (root.type === "leaf") return hasOverrideAt(root, bp);
  return (
    hasOverrideAt(root, bp) ||
    treeHasOverridesAt(root.children[0], bp) ||
    treeHasOverridesAt(root.children[1], bp)
  );
}

/** True when codegen/prompt need to explain breakpoint or hidden rules. */
export function treeHasResponsiveRules(root: NodeModel): boolean {
  if (root.type === "leaf") {
    return (
      root.hidden === true ||
      OVERRIDE_BREAKPOINTS.some((bp) => hasOverrideAt(root, bp))
    );
  }
  return (
    OVERRIDE_BREAKPOINTS.some((bp) => hasOverrideAt(root, bp)) ||
    treeHasResponsiveRules(root.children[0]) ||
    treeHasResponsiveRules(root.children[1])
  );
}
