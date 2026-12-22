import type { NodeModel, Orientation, OverrideBreakpoint, SplitNode } from "@/store/layoutSlice";
import {
  OVERRIDE_BREAKPOINTS,
  breakpointInfo,
  effectiveOrientation,
  effectiveSizes,
  isSubtreeVisible,
} from "./responsive";

/**
 * Pure code generators for the two layout export formats. Keeping them out of
 * React lets tests compare the exact markup, including breakpoint overrides.
 */

function fmt(value: number): string {
  return value.toFixed(3);
}

function directionClass(direction: Orientation): string {
  return direction === "row" ? "flex-row" : "flex-col";
}

function directionChanges(
  split: SplitNode
): { bp: OverrideBreakpoint; direction: Orientation }[] {
  const changes: { bp: OverrideBreakpoint; direction: Orientation }[] = [];
  let previous = effectiveOrientation(split, "base");
  for (const bp of OVERRIDE_BREAKPOINTS) {
    const direction = effectiveOrientation(split, bp);
    if (direction !== previous) changes.push({ bp, direction });
    previous = direction;
  }
  return changes;
}

/* ------------------------------------------------------------------ JSX */

function jsxSplitClasses(split: SplitNode): string {
  const classes = ["flex", directionClass(split.orientation)];
  for (const change of directionChanges(split)) {
    classes.push(`${change.bp}:${directionClass(change.direction)}`);
  }
  classes.push("w-full", "h-full");
  return classes.join(" ");
}

function jsxSlotClasses(split: SplitNode, index: 0 | 1, child: NodeModel): string {
  const classes: string[] = [];

  let visible = isSubtreeVisible(child, "base");
  classes.push(visible ? "flex" : "hidden");

  let sizes = effectiveSizes(split, "base");
  if (sizes[index] !== 1) classes.push(`flex-[${fmt(sizes[index])}]`);

  for (const bp of OVERRIDE_BREAKPOINTS) {
    const nextVisible = isSubtreeVisible(child, bp);
    if (nextVisible !== visible) {
      classes.push(`${bp}:${nextVisible ? "flex" : "hidden"}`);
      visible = nextVisible;
    }

    const nextSizes = effectiveSizes(split, bp);
    if (nextSizes[index] !== sizes[index]) {
      classes.push(
        nextSizes[index] === 1 ? `${bp}:flex-1` : `${bp}:flex-[${fmt(nextSizes[index])}]`
      );
    }
    sizes = nextSizes;
  }

  return classes.join(" ");
}

function jsxNode(node: NodeModel, depth: number): string {
  const indent = "  ".repeat(depth);

  if (node.type === "leaf") {
    return `${indent}{/* ${node.label} */}`;
  }

  const lines: string[] = [`${indent}<div className="${jsxSplitClasses(node)}">`];
  for (const index of [0, 1] as const) {
    const child = node.children[index];
    lines.push(`${indent}  <div className="${jsxSlotClasses(node, index, child)}">`);
    lines.push(jsxNode(child, depth + 2));
    lines.push(`${indent}  </div>`);
  }
  lines.push(`${indent}</div>`);
  return lines.join("\n");
}

export function generateJsx(root: NodeModel): string {
  return jsxNode(root, 0);
}

/* ------------------------------------------------------------- HTML + CSS */

export function generateHtml(root: NodeModel): string {
  if (root.type === "leaf") return `<!-- ${root.label} -->`;

  let classSeq = 0;
  const nextClass = () => `layout-${(classSeq += 1)}`;

  const baseRules: string[] = [];
  const mediaRules: Record<OverrideBreakpoint, string[]> = { sm: [], md: [], lg: [] };

  const htmlNode = (node: NodeModel, depth: number): string[] => {
    const indent = "  ".repeat(depth);
    if (node.type === "leaf") return [`${indent}<!-- ${node.label} -->`];

    const split = node;
    const containerClass = nextClass();
    const baseDirection = effectiveOrientation(split, "base");
    baseRules.push(
      `.${containerClass} { display: flex; flex-direction: ${baseDirection === "row" ? "row" : "column"}; width: 100%; height: 100%; }`
    );
    for (const change of directionChanges(split)) {
      mediaRules[change.bp].push(
        `.${containerClass} { flex-direction: ${change.direction === "row" ? "row" : "column"}; }`
      );
    }

    const lines: string[] = [`${indent}<div class="${containerClass}">`];
    for (const index of [0, 1] as const) {
      const child = split.children[index];
      const slotClass = nextClass();
      let visible = isSubtreeVisible(child, "base");
      let sizes = effectiveSizes(split, "base");
      baseRules.push(
        `.${slotClass} { display: ${visible ? "flex" : "none"}; flex: ${fmt(sizes[index])}; }`
      );

      for (const bp of OVERRIDE_BREAKPOINTS) {
        const declarations: string[] = [];
        const nextVisible = isSubtreeVisible(child, bp);
        if (nextVisible !== visible) {
          declarations.push(`display: ${nextVisible ? "flex" : "none"};`);
          visible = nextVisible;
        }
        const nextSizes = effectiveSizes(split, bp);
        if (nextSizes[index] !== sizes[index]) {
          declarations.push(`flex: ${fmt(nextSizes[index])};`);
        }
        sizes = nextSizes;
        if (declarations.length > 0) {
          mediaRules[bp].push(`.${slotClass} { ${declarations.join(" ")} }`);
        }
      }

      lines.push(`${indent}  <div class="${slotClass}">`);
      lines.push(...htmlNode(child, depth + 2));
      lines.push(`${indent}  </div>`);
    }
    lines.push(`${indent}</div>`);
    return lines;
  };

  const markup = htmlNode(root, 0);

  const styleLines: string[] = ["<style>", ...baseRules];
  for (const bp of OVERRIDE_BREAKPOINTS) {
    const rules = mediaRules[bp];
    if (rules.length === 0) continue;
    styleLines.push(`@media (min-width: ${breakpointInfo(bp).minWidth}px) {`);
    for (const rule of rules) styleLines.push(`  ${rule}`);
    styleLines.push("}");
  }
  styleLines.push("</style>");

  return [...styleLines, "", ...markup].join("\n");
}
