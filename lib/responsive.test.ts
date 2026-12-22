import { describe, expect, it } from "vitest";
import type { LeafNode, NodeModel, Orientation, SplitNode } from "@/store/layoutSlice";
import {
  BREAKPOINTS,
  OVERRIDE_BREAKPOINTS,
  applyRecoveredBreakpoint,
  breakpointForWidth,
  breakpointInfo,
  countVisibleLeaves,
  effectiveOrientation,
  effectiveSizes,
  formatScreenshotMatch,
  hasOverrideAt,
  inferScreenshotBreakpoint,
  isBreakpointId,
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

describe("screenshot breakpoint inference", () => {
  it("validates breakpoint ids", () => {
    expect(isBreakpointId("base")).toBe(true);
    expect(isBreakpointId("sm")).toBe(true);
    expect(isBreakpointId("md")).toBe(true);
    expect(isBreakpointId("lg")).toBe(true);
    expect(isBreakpointId("xl")).toBe(false);
    expect(isBreakpointId(undefined)).toBe(false);
  });

  it("maps CSS widths to Tailwind breakpoints", () => {
    expect(breakpointForWidth(320)).toBe("base");
    expect(breakpointForWidth(639)).toBe("base");
    expect(breakpointForWidth(640)).toBe("sm");
    expect(breakpointForWidth(767)).toBe("sm");
    expect(breakpointForWidth(768)).toBe("md");
    expect(breakpointForWidth(1023)).toBe("md");
    expect(breakpointForWidth(1024)).toBe("lg");
    expect(breakpointForWidth(1920)).toBe("lg");
  });

  const cases: {
    width: number;
    height: number;
    breakpoint: "base" | "sm" | "md" | "lg";
    cssWidth: number;
    scale: number;
    formFactor: "phone" | "tablet" | "desktop";
    label: string;
  }[] = [
    { width: 390, height: 844, breakpoint: "base", cssWidth: 390, scale: 1, formFactor: "phone", label: "1x phone" },
    { width: 720, height: 1280, breakpoint: "base", cssWidth: 360, scale: 2, formFactor: "phone", label: "2x phone" },
    { width: 750, height: 1334, breakpoint: "base", cssWidth: 375, scale: 2, formFactor: "phone", label: "iPhone 8" },
    { width: 1170, height: 2532, breakpoint: "base", cssWidth: 390, scale: 3, formFactor: "phone", label: "3x iPhone" },
    { width: 1080, height: 2400, breakpoint: "base", cssWidth: 360, scale: 3, formFactor: "phone", label: "3x Android" },
    { width: 1440, height: 3200, breakpoint: "base", cssWidth: 480, scale: 3, formFactor: "phone", label: "tall 3x phone" },
    { width: 640, height: 1136, breakpoint: "base", cssWidth: 320, scale: 2, formFactor: "phone", label: "small 2x phone" },
    { width: 2532, height: 1170, breakpoint: "md", cssWidth: 844, scale: 3, formFactor: "phone", label: "phone landscape" },
    { width: 2400, height: 1080, breakpoint: "md", cssWidth: 800, scale: 3, formFactor: "phone", label: "Android landscape" },
    { width: 768, height: 1024, breakpoint: "md", cssWidth: 768, scale: 1, formFactor: "tablet", label: "1x iPad portrait" },
    { width: 820, height: 1180, breakpoint: "md", cssWidth: 820, scale: 1, formFactor: "tablet", label: "iPad Air portrait" },
    { width: 1536, height: 2048, breakpoint: "md", cssWidth: 768, scale: 2, formFactor: "tablet", label: "2x iPad portrait" },
    { width: 1668, height: 2388, breakpoint: "md", cssWidth: 834, scale: 2, formFactor: "tablet", label: "2x iPad Pro 11" },
    { width: 2048, height: 2732, breakpoint: "lg", cssWidth: 1024, scale: 2, formFactor: "tablet", label: "2x iPad Pro 12.9" },
    { width: 640, height: 960, breakpoint: "sm", cssWidth: 640, scale: 1, formFactor: "tablet", label: "narrow portrait" },
    { width: 1440, height: 900, breakpoint: "lg", cssWidth: 1440, scale: 1, formFactor: "desktop", label: "laptop screenshot" },
    { width: 1920, height: 1080, breakpoint: "lg", cssWidth: 1920, scale: 1, formFactor: "desktop", label: "full HD desktop" },
    { width: 1366, height: 768, breakpoint: "lg", cssWidth: 1366, scale: 1, formFactor: "desktop", label: "1366 laptop" },
    { width: 1024, height: 768, breakpoint: "lg", cssWidth: 1024, scale: 1, formFactor: "desktop", label: "1024 desktop" },
    { width: 3440, height: 1440, breakpoint: "lg", cssWidth: 3440, scale: 1, formFactor: "desktop", label: "ultrawide monitor" },
    { width: 800, height: 600, breakpoint: "md", cssWidth: 800, scale: 1, formFactor: "desktop", label: "small desktop window" },
    { width: 700, height: 500, breakpoint: "sm", cssWidth: 700, scale: 1, formFactor: "desktop", label: "narrow window" },
    { width: 500, height: 400, breakpoint: "base", cssWidth: 500, scale: 1, formFactor: "desktop", label: "tiny window" },
  ];

  it.each(cases)("infers $label ($width×$height) as $breakpoint", (item) => {
    expect(inferScreenshotBreakpoint(item.width, item.height)).toEqual({
      breakpoint: item.breakpoint,
      cssWidth: item.cssWidth,
      scale: item.scale,
      formFactor: item.formFactor,
    });
  });

  it("formats the detected viewport for the UI", () => {
    expect(
      formatScreenshotMatch({
        breakpoint: "md",
        cssWidth: 844,
        scale: 3,
        formFactor: "phone",
      })
    ).toBe("Phone capture · ~844px → md");
    expect(
      formatScreenshotMatch({
        breakpoint: "lg",
        cssWidth: 1440,
        scale: 1,
        formFactor: "desktop",
      })
    ).toBe("Desktop capture · ~1440px → lg");
  });
});

describe("applyRecoveredBreakpoint", () => {
  const captured: NodeModel = split("root", "row", [0.22, 0.78], [
    leaf("side", { label: "Sidebar" }),
    split("inner", "col", [0.5, 0.5], [
      leaf("h", { label: "Header" }),
      leaf("m", { label: "Main" }),
    ]),
  ]);

  it("leaves a base capture untouched", () => {
    expect(applyRecoveredBreakpoint(captured, "base")).toBe(captured);
  });

  it("keeps a captured row layout at lg and stacks Base as a fallback", () => {
    const adapted = applyRecoveredBreakpoint(captured, "lg");

    expect(adapted.type).toBe("split");
    if (adapted.type !== "split") return;
    expect(adapted.orientation).toBe("col");
    expect(adapted.sizes).toEqual([0.22, 0.78]);
    expect(adapted.responsive).toEqual({ lg: { orientation: "row" } });

    expect(effectiveOrientation(adapted, "base")).toBe("col");
    expect(effectiveOrientation(adapted, "md")).toBe("col");
    expect(effectiveOrientation(adapted, "lg")).toBe("row");
    expect(effectiveSizes(adapted, "base")).toEqual([0.22, 0.78]);
    expect(effectiveSizes(adapted, "lg")).toEqual([0.22, 0.78]);

    const inner = adapted.children[1];
    expect(inner.type).toBe("split");
    if (inner.type !== "split") return;
    expect(inner.orientation).toBe("col");
    expect(inner.responsive).toBeUndefined();
    expect(inner.children.map((child) => child.id)).toEqual(["h", "m"]);

    // Original remains untouched.
    expect(captured.type === "split" && captured.orientation).toBe("row");
    expect(adapted.children[0]).toMatchObject({ id: "side", type: "leaf" });
  });

  it("applies the captured layout at md and wider when md is detected", () => {
    const adapted = applyRecoveredBreakpoint(captured, "md");
    if (adapted.type !== "split") return;
    expect(effectiveOrientation(adapted, "base")).toBe("col");
    expect(effectiveOrientation(adapted, "sm")).toBe("col");
    expect(effectiveOrientation(adapted, "md")).toBe("row");
    expect(effectiveOrientation(adapted, "lg")).toBe("row");
  });

  it("sets row overrides on every nested row split", () => {
    const nested = split("r", "row", [0.5, 0.5], [
      split("r2", "row", [0.4, 0.6], [
        leaf("a", { label: "A" }),
        leaf("b", { label: "B" }),
      ]),
      leaf("c", { label: "C" }),
    ]);
    const adapted = applyRecoveredBreakpoint(nested, "lg");
    if (adapted.type !== "split") return;
    expect(effectiveOrientation(adapted, "lg")).toBe("row");
    const r2 = adapted.children[0];
    expect(r2.type).toBe("split");
    if (r2.type !== "split") return;
    expect(r2.responsive).toEqual({ lg: { orientation: "row" } });
    expect(effectiveOrientation(r2, "lg")).toBe("row");
    expect(effectiveOrientation(r2, "base")).toBe("col");
  });
});
