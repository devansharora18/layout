import { describe, expect, it } from "vitest";
import type { LeafNode, NodeModel, Orientation, SplitNode } from "@/store/layoutSlice";
import {
  BREAKPOINTS,
  OVERRIDE_BREAKPOINTS,
  breakpointInfo,
  countVisibleLeaves,
  effectiveOrientation,
  effectiveSizes,
  hasOverrideAt,
  isLeafHidden,
  isOverrideBreakpoint,
  isSubtreeVisible,
  leavesInOrder,
  previousBreakpoint,
  treeHasOverridesAt,
  treeHasResponsiveRules,
} from "./responsive";

function leaf(id: string, extra: Partial<LeafNode> = {}): LeafNode {
  return { id, type: "leaf", label: id, color: "#ffffff", ...extra };
}

function split(
  id: string,
  orientation: Orientation,
  sizes: [number, number],
  children: [NodeModel, NodeModel],
  responsive?: SplitNode["responsive"]
): SplitNode {
  return { id, type: "split", orientation, sizes, children, ...(responsive ? { responsive } : {}) };
}

describe("breakpoint metadata", () => {
  it("matches Tailwind's mobile-first breakpoints and preview widths", () => {
    expect(BREAKPOINTS).toEqual([
      { id: "base", label: "Base", minWidth: 0, previewWidth: 390 },
      { id: "sm", label: "sm", minWidth: 640, previewWidth: 640 },
      { id: "md", label: "md", minWidth: 768, previewWidth: 768 },
      { id: "lg", label: "lg", minWidth: 1024, previewWidth: 1024 },
    ]);
    expect(OVERRIDE_BREAKPOINTS).toEqual(["sm", "md", "lg"]);
    expect(breakpointInfo("md").previewWidth).toBe(768);
    expect(isOverrideBreakpoint("sm")).toBe(true);
    expect(isOverrideBreakpoint("base")).toBe(false);
    expect(isOverrideBreakpoint("xl")).toBe(false);
  });

  it("walks the cascade in order", () => {
    expect(previousBreakpoint("base")).toBeNull();
    expect(previousBreakpoint("sm")).toBe("base");
    expect(previousBreakpoint("md")).toBe("sm");
    expect(previousBreakpoint("lg")).toBe("md");
  });
});

describe("effective values", () => {
  const node = split(
    "s1",
    "row",
    [0.5, 0.5],
    [leaf("a"), leaf("b")],
    {
      sm: { sizes: [0.3, 0.7] },
      md: { orientation: "col" },
      lg: { sizes: [0.2, 0.8] },
    }
  );

  it("inherits sizes upward until overridden", () => {
    expect(effectiveSizes(node, "base")).toEqual([0.5, 0.5]);
    expect(effectiveSizes(node, "sm")).toEqual([0.3, 0.7]);
    expect(effectiveSizes(node, "md")).toEqual([0.3, 0.7]);
    expect(effectiveSizes(node, "lg")).toEqual([0.2, 0.8]);
  });

  it("inherits orientation upward until overridden", () => {
    expect(effectiveOrientation(node, "base")).toBe("row");
    expect(effectiveOrientation(node, "sm")).toBe("row");
    expect(effectiveOrientation(node, "md")).toBe("col");
    expect(effectiveOrientation(node, "lg")).toBe("col");
  });

  it("cascades leaf visibility, including base hidden and explicit re-show", () => {
    const leafWithCascade = leaf("x", {
      hidden: false,
      responsive: {
        sm: { hidden: true },
        md: { hidden: false },
        lg: { hidden: true },
      },
    });
    expect(isLeafHidden(leafWithCascade, "base")).toBe(false);
    expect(isLeafHidden(leafWithCascade, "sm")).toBe(true);
    expect(isLeafHidden(leafWithCascade, "md")).toBe(false);
    expect(isLeafHidden(leafWithCascade, "lg")).toBe(true);

    const baseHidden = leaf("y", { hidden: true, responsive: { md: { hidden: false } } });
    expect(isLeafHidden(baseHidden, "base")).toBe(true);
    expect(isLeafHidden(baseHidden, "sm")).toBe(true);
    expect(isLeafHidden(baseHidden, "md")).toBe(false);
    expect(isLeafHidden(baseHidden, "lg")).toBe(false);
  });
});

describe("subtree visibility and counts", () => {
  const hidden = leaf("hidden", { hidden: true });
  const shown = leaf("shown");
  const bothHidden = split("s-hidden", "row", [0.5, 0.5], [hidden, leaf("also-hidden", { hidden: true })]);
  const mixed = split("s-mixed", "row", [0.5, 0.5], [bothHidden, shown]);

  it("collapses a subtree only when every leaf in it is hidden", () => {
    expect(isSubtreeVisible(bothHidden, "base")).toBe(false);
    expect(isSubtreeVisible(mixed, "base")).toBe(true);
    expect(isSubtreeVisible(hidden, "base")).toBe(false);
    expect(isSubtreeVisible(shown, "base")).toBe(true);
  });

  it("lists leaves in reading order and counts visible ones", () => {
    expect(leavesInOrder(mixed).map((item) => item.id)).toEqual([
      "hidden",
      "also-hidden",
      "shown",
    ]);
    expect(countVisibleLeaves(mixed, "base")).toBe(1);
  });
});

describe("override detection", () => {
  it("detects overrides per node and per breakpoint", () => {
    const withSizes = split("s", "row", [0.5, 0.5], [leaf("a"), leaf("b")], {
      sm: { sizes: [0.4, 0.6] },
    });
    expect(hasOverrideAt(withSizes, "sm")).toBe(true);
    expect(hasOverrideAt(withSizes, "md")).toBe(false);
    expect(treeHasOverridesAt(withSizes, "sm")).toBe(true);
    expect(treeHasOverridesAt(withSizes, "md")).toBe(false);

    const nested = split("root", "row", [0.5, 0.5], [
      leaf("a", { responsive: { md: { hidden: true } } }),
      leaf("b"),
    ]);
    expect(treeHasOverridesAt(nested, "md")).toBe(true);
    expect(hasOverrideAt(nested, "md")).toBe(false);
    expect(treeHasOverridesAt(nested, "sm")).toBe(false);
  });

  it("flags trees that need breakpoint or visibility rules in docs/code", () => {
    const base = split("s", "row", [0.5, 0.5], [leaf("a"), leaf("b")]);
    expect(treeHasResponsiveRules(base)).toBe(false);
    expect(treeHasResponsiveRules(leaf("only"))).toBe(false);
    expect(treeHasResponsiveRules(leaf("only", { hidden: true }))).toBe(true);
    expect(
      treeHasResponsiveRules(
        split("s", "row", [0.5, 0.5], [leaf("a"), leaf("b", { responsive: { lg: { hidden: true } } })])
      )
    ).toBe(true);
    expect(
      treeHasResponsiveRules(
        split("s", "row", [0.5, 0.5], [leaf("a"), leaf("b")], { md: { orientation: "col" } })
      )
    ).toBe(true);
    // Empty override containers do not count as overrides.
    expect(hasOverrideAt(leaf("empty", { responsive: { md: {} } }), "md")).toBe(false);
    expect(treeHasResponsiveRules(leaf("empty", { responsive: { md: {} } }))).toBe(false);
  });
});
