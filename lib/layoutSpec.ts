import type {
  LeafNode,
  LeafResponsive,
  NodeModel,
  Orientation,
  OverrideBreakpoint,
  SplitNode,
  SplitOverride,
  SplitResponsive,
} from "@/store/layoutSlice";
import { OVERRIDE_BREAKPOINTS, isOverrideBreakpoint, treeHasResponsiveRules } from "./responsive";

/**
 * The landing page runs its own small layout tree so it can be a live demo without
 * touching the builder's Redux store. These helpers work on the builder's own node
 * model, so the code the landing page shows is the code the tool actually emits.
 */

export const MIN_SIZE = 0.1;
export const MAX_SIZE = 0.9;
export const MAX_DESCRIPTION_LENGTH = 200;

const MAX_DEPTH = 12;

/* ------------------------------------------------------------------ reading */

export function countPanes(node: NodeModel): number {
  return node.type === "leaf" ? 1 : countPanes(node.children[0]) + countPanes(node.children[1]);
}

export function treeDepth(node: NodeModel): number {
  return node.type === "leaf"
    ? 1
    : 1 + Math.max(treeDepth(node.children[0]), treeDepth(node.children[1]));
}

function round(n: number, places = 3) {
  const factor = 10 ** places;
  return Math.round(n * factor) / factor;
}

function pct(n: number) {
  const value = round(n * 100, 1);
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

/* ---------------------------------------------------------------- diagram */

export function toDiagram(root: NodeModel): string {
  const rows: { lead: string; name: string; ratio: number }[] = [];

  function visit(node: NodeModel, lead: string, isLast: boolean, isRoot: boolean, ratio: number) {
    const branch = isRoot ? "" : isLast ? "└─ " : "├─ ";
    const name =
      node.type === "leaf" ? `leaf "${node.label}"` : node.orientation === "row" ? "row" : "col";

    rows.push({ lead: lead + branch, name, ratio });

    if (node.type === "split") {
      const nextLead = isRoot ? "" : lead + (isLast ? "   " : "│  ");
      visit(node.children[0], nextLead, false, false, node.sizes[0]);
      visit(node.children[1], nextLead, true, false, node.sizes[1]);
    }
  }

  visit(root, "", true, true, 1);

  const width = rows.reduce((max, row) => Math.max(max, row.lead.length + row.name.length), 0);
  return rows
    .map((row) => `${`${row.lead}${row.name}`.padEnd(width)}  ${pct(row.ratio)}`)
    .join("\n");
}

/* ------------------------------------------------------------- json spec */

export type SpecResponsiveEntry = {
  direction?: Orientation;
  ratio?: number;
  hidden?: boolean;
};

export type SpecResponsive = Partial<Record<OverrideBreakpoint, SpecResponsiveEntry>>;

export type SpecLeafNode = {
  pane: string;
  description?: string;
  ratio?: number;
  hidden?: boolean;
  responsive?: SpecResponsive;
};

export type SpecSplitNode = {
  direction: Orientation;
  ratio?: number;
  responsive?: SpecResponsive;
  children: [SpecNode, SpecNode];
};

export type SpecNode = SpecLeafNode | SpecSplitNode;

function buildSpecResponsive(
  entries: Partial<Record<OverrideBreakpoint, SpecResponsiveEntry>>
): SpecResponsive | undefined {
  const responsive: SpecResponsive = {};
  for (const bp of OVERRIDE_BREAKPOINTS) {
    const entry = entries[bp];
    if (!entry) continue;
    const cleaned: SpecResponsiveEntry = {};
    if (entry.direction !== undefined) cleaned.direction = entry.direction;
    if (entry.ratio !== undefined) cleaned.ratio = round(entry.ratio);
    if (entry.hidden !== undefined) cleaned.hidden = entry.hidden;
    if (Object.keys(cleaned).length > 0) responsive[bp] = cleaned;
  }
  return Object.keys(responsive).length > 0 ? responsive : undefined;
}

export function toSpec(
  node: NodeModel,
  ratio?: number,
  ratioOverrides?: Partial<Record<OverrideBreakpoint, number>>
): SpecNode {
  const share = ratio === undefined ? {} : { ratio: round(ratio) };

  if (node.type === "leaf") {
    const description = node.description?.trim().slice(0, MAX_DESCRIPTION_LENGTH);
    const entries: Partial<Record<OverrideBreakpoint, SpecResponsiveEntry>> = {};
    for (const bp of OVERRIDE_BREAKPOINTS) {
      const ratioAtBreakpoint = ratioOverrides?.[bp];
      const hiddenAtBreakpoint = node.responsive?.[bp]?.hidden;
      if (ratioAtBreakpoint !== undefined || hiddenAtBreakpoint !== undefined) {
        entries[bp] = {
          ...(ratioAtBreakpoint !== undefined ? { ratio: ratioAtBreakpoint } : {}),
          ...(hiddenAtBreakpoint !== undefined ? { hidden: hiddenAtBreakpoint } : {}),
        };
      }
    }
    const responsive = buildSpecResponsive(entries);
    return {
      pane: node.label,
      ...(description ? { description } : {}),
      ...(node.hidden === true ? { hidden: true } : {}),
      ...share,
      ...(responsive ? { responsive } : {}),
    };
  }

  const childRatioOverrides: [
    Partial<Record<OverrideBreakpoint, number>>,
    Partial<Record<OverrideBreakpoint, number>>,
  ] = [{}, {}];
  const entries: Partial<Record<OverrideBreakpoint, SpecResponsiveEntry>> = {};
  for (const bp of OVERRIDE_BREAKPOINTS) {
    const splitOverride = node.responsive?.[bp];
    if (splitOverride?.sizes) {
      childRatioOverrides[0][bp] = splitOverride.sizes[0];
      childRatioOverrides[1][bp] = splitOverride.sizes[1];
    }
    const ratioAtBreakpoint = ratioOverrides?.[bp];
    if (splitOverride?.orientation !== undefined || ratioAtBreakpoint !== undefined) {
      entries[bp] = {
        ...(splitOverride?.orientation !== undefined
          ? { direction: splitOverride.orientation }
          : {}),
        ...(ratioAtBreakpoint !== undefined ? { ratio: ratioAtBreakpoint } : {}),
      };
    }
  }
  const responsive = buildSpecResponsive(entries);

  return {
    direction: node.orientation,
    ...share,
    ...(responsive ? { responsive } : {}),
    children: [
      toSpec(node.children[0], node.sizes[0], childRatioOverrides[0]),
      toSpec(node.children[1], node.sizes[1], childRatioOverrides[1]),
    ] as [SpecNode, SpecNode],
  };
}

export function toJsonSpec(root: NodeModel): string {
  return JSON.stringify(toSpec(root), null, 2);
}

/* ----------------------------------------------------------- ratio audit */

export function toRatioTable(root: NodeModel): string {
  const rows: { pane: string; ratio: number; depth: number; path: string }[] = [];

  function visit(node: NodeModel, ratio: number, depth: number, path: string) {
    if (node.type === "leaf") {
      rows.push({ pane: node.label, ratio, depth, path: path || "root" });
      return;
    }
    const next = path ? `${path} › ${node.orientation}` : node.orientation;
    visit(node.children[0], node.sizes[0], depth + 1, next);
    visit(node.children[1], node.sizes[1], depth + 1, next);
  }

  visit(root, 1, 0, "");

  const header = ["PANE", "RATIO", "DEPTH", "PATH", "STATE"];
  const body = rows.map((row) => [
    row.pane,
    round(row.ratio).toFixed(3),
    String(row.depth),
    row.path,
    row.ratio <= MIN_SIZE + 1e-9 || row.ratio >= MAX_SIZE - 1e-9 ? "at limit" : "ok",
  ]);

  const widths = header.map((cell, i) =>
    Math.max(cell.length, ...body.map((row) => row[i].length))
  );
  const line = (cells: string[]) =>
    cells.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd();

  return [
    line(header),
    widths.map((w) => "─".repeat(w)).join("  "),
    ...body.map(line),
  ].join("\n");
}

/* --------------------------------------------------------------- prompt */

function describeRegions(root: NodeModel): string[] {
  const rows: string[] = [];
  const visit = (node: NodeModel): void => {
    if (node.type === "leaf") {
      const description = node.description?.trim();
      if (description) rows.push(`- ${node.label} — ${description}`);
      return;
    }
    visit(node.children[0]);
    visit(node.children[1]);
  };
  visit(root);
  return rows;
}

export function toPrompt(root: NodeModel): string {
  const panes = countPanes(root);
  const depth = treeDepth(root);
  const regions = describeRegions(root);
  const responsive = treeHasResponsiveRules(root);

  return [
    "Implement this page layout as a single self-contained React component.",
    "",
    "STRUCTURE",
    "```",
    toDiagram(root),
    "```",
    ...(regions.length > 0 ? ["", "REGIONS (what each named pane is for)", ...regions] : []),
    "",
    "SPEC (the same tree, machine readable)",
    "```json",
    toJsonSpec(root),
    "```",
    "",
    "HOW TO READ IT",
    "- A split is a flex container: `row` → flex-direction row, `col` → column.",
    "- `ratio` is a child's share of its parent, always between 0.1 and 0.9. It is proportional,",
    "  never a pixel width, so the layout scales with the viewport.",
    `- ${panes} leaf panes at ${depth} levels. Every leaf must appear in the output.`,
    ...(regions.length > 0
      ? ["- Each pane's description says what that region is for; put that content in that pane."]
      : []),
    ...(responsive
      ? [
          "- `responsive.sm` / `md` / `lg` override the base from 640 / 768 / 1024 px up, and",
          "  cascade: a larger breakpoint inherits anything it does not override. `direction`",
          "  flips the split, `ratio` changes that child's share, `hidden` hides a pane.",
        ]
      : []),
    "",
    "RULES",
    "1. Keep the nesting order and every ratio exactly as given.",
    "2. Root container: `flex h-dvh w-full overflow-hidden`. Add `min-w-0 min-h-0` to any child",
    "   that must be allowed to shrink.",
    "3. Translate each ratio to Tailwind `flex-[<ratio>]` — 0.25 becomes `flex-[0.25]`. Do not",
    "   round ratios into a 12-column grid.",
    "4. Label every pane with a `/* comment */` and a 1px border so the split is visible.",
    ...(responsive
      ? [
          "5. Express overrides with Tailwind breakpoint prefixes (`sm:`, `md:`, `lg:`):",
          "   direction (`md:flex-col`), flex ratios (`md:flex-[0.300]`) and visibility",
          "   (`hidden md:flex`). If every leaf in a subtree is hidden at a breakpoint, hide its",
          "   slot too so the visible sibling fills the space. No absolute positioning or fixed heights.",
        ]
      : [
          "5. No absolute positioning, no fixed heights, no media queries — the ratios already describe",
          "   the responsive behaviour.",
        ]),
    "",
    "OUTPUT: one .tsx file exporting `PageLayout`.",
  ].join("\n");
}

export function toSchemaDoc(): string {
  return [
    "The Layout spec is a small JSON tree. A node is one of two shapes:",
    "",
    '  { "pane": "Sidebar", "description": "Primary navigation and account settings.", "ratio": 0.25 }',
    '  { "direction": "row", "ratio": 0.75, "children": [a, b] }',
    "",
    "`ratio` is the node's share of its parent, between 0.1 and 0.9, omitted on the root.",
    "A split always has exactly two children, so a three-column band is a row whose second",
    "child is another row. Each pair of ratios sums to 1.",
    "",
    "`description` is optional prose on a leaf: what that pane is for, at most",
    `${MAX_DESCRIPTION_LENGTH} characters. It is written for a designer or an agent reading the spec.`,
    "",
    "Breakpoints are mobile-first: `sm` = 640px, `md` = 768px, `lg` = 1024px, each inheriting",
    "from the previous width until overridden. `responsive.<bp>.hidden` (leaves only) hides a",
    "pane, `responsive.<bp>.direction` (splits only) flips the split, and `responsive.<bp>.ratio`",
    "on a child overrides its share of its parent (set both children or one; the sibling is",
    "inferred). A leaf's base `hidden: true` hides it from the smallest width up.",
    "",
    "Responsive example:",
    '  { "direction": "row", "responsive": { "md": { "direction": "col" } }, "children": [',
    '    { "pane": "Sidebar", "ratio": 0.25, "hidden": true,',
    '      "responsive": { "md": { "ratio": 0.3, "hidden": false } } },',
    '    { "pane": "Main", "ratio": 0.75, "responsive": { "md": { "ratio": 0.7 } } } ] }',
    "",
    "Example:",
    toJsonSpec(PRESETS[0].build()),
  ].join("\n");
}

/* ----------------------------------------------------------------- presets */

let seq = 0;

function leaf(label: string, description?: string): LeafNode {
  seq += 1;
  return {
    id: `wl-${seq}`,
    type: "leaf",
    label,
    color: "#85847e",
    ...(description ? { description } : {}),
  };
}

function split(
  orientation: Orientation,
  sizes: [number, number],
  children: [NodeModel, NodeModel]
): SplitNode {
  seq += 1;
  return { id: `ws-${seq}`, type: "split", orientation, sizes, children };
}

export interface Preset {
  id: string;
  name: string;
  note: string;
  build: () => NodeModel;
}

export const PRESETS: Preset[] = [
  {
    id: "holy-grail",
    name: "Holy grail",
    note: "sidebar · header · main",
    build: () =>
      split("row", [0.22, 0.78], [
        leaf("Sidebar", "Primary navigation: product areas, saved views and settings."),
        split("col", [0.14, 0.86], [
          leaf("Header", "Page title, search and account controls above the main content."),
          leaf("Main", "Primary working area for the current page's content."),
        ]),
      ]),
  },
  {
    id: "dashboard",
    name: "Dashboard",
    note: "topbar · content · rail",
    build: () =>
      split("col", [0.12, 0.88], [
        leaf("Topbar", "Global header with navigation, search and the account menu."),
        split("row", [0.68, 0.32], [
          leaf("Content", "Main dashboard area: KPI cards, charts and recent activity."),
          leaf("Rail", "Secondary column for filters, alerts or the activity feed."),
        ]),
      ]),
  },
  {
    id: "magazine",
    name: "Magazine",
    note: "hero · three columns",
    build: () =>
      split("col", [0.55, 0.45], [
        leaf("Hero", "Lead story with headline, image and summary."),
        split("row", [0.34, 0.66], [
          leaf("Col A", "First story column: feature articles."),
          split("row", [0.5, 0.5], [
            leaf("Col B", "Second story column: shorter news items."),
            leaf("Col C", "Third story column: opinion and latest posts."),
          ]),
        ]),
      ]),
  },
  {
    id: "split-view",
    name: "Split view",
    note: "editor · preview",
    build: () =>
      split("row", [0.5, 0.5], [
        leaf("Editor", "Source editor holding the document being edited."),
        leaf("Preview", "Live rendered output shown beside the editor."),
      ]),
  },
];

/* ---------------------------------------------------------------- parsing */

export type ParseResult = { ok: true; root: NodeModel } | { ok: false; error: string };

const clampRatio = (n: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, n));

export function fromSpec(input: string, preset: Preset = PRESETS[0]): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    return {
      ok: false,
      error: "That isn't valid JSON — look for a trailing comma or an unclosed brace.",
    };
  }

  const built = buildNode(data, true, 0, preset);
  return typeof built === "string" ? { ok: false, error: built } : { ok: true, root: built.node };
}

interface BuiltNode {
  node: NodeModel;
  /** Spec-level ratio overrides for this node's share of its parent. */
  ratios: Partial<Record<OverrideBreakpoint, number>>;
}

interface ParsedResponsive {
  directions: Partial<Record<OverrideBreakpoint, Orientation>>;
  hidden: Partial<Record<OverrideBreakpoint, boolean>>;
  ratios: Partial<Record<OverrideBreakpoint, number>>;
}

function parseResponsive(value: unknown, kind: "leaf" | "split"): ParsedResponsive | string {
  const result: ParsedResponsive = { directions: {}, hidden: {}, ratios: {} };
  if (value === undefined) return result;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "`responsive` must be an object keyed by `sm`, `md` or `lg`.";
  }

  for (const [bp, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isOverrideBreakpoint(bp)) {
      return `Unknown breakpoint \`${bp}\` — use \`sm\`, \`md\` or \`lg\`.`;
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return `\`responsive.${bp}\` must be an object.`;
    }
    const entry = raw as Record<string, unknown>;

    if (entry.ratio !== undefined) {
      const ratio = entry.ratio;
      if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
        return `\`ratio\` at \`${bp}\` must be a number above 0 and at most 1.`;
      }
      result.ratios[bp] = ratio;
    }

    if (entry.direction !== undefined) {
      if (kind !== "split") return "Only splits can have a `direction`.";
      if (entry.direction !== "row" && entry.direction !== "col") {
        return `\`direction\` at \`${bp}\` must be "row" or "col".`;
      }
      result.directions[bp] = entry.direction;
    }

    if (entry.hidden !== undefined) {
      if (kind !== "leaf") return "Only panes can be `hidden`.";
      if (typeof entry.hidden !== "boolean") {
        return `\`hidden\` at \`${bp}\` must be true or false.`;
      }
      result.hidden[bp] = entry.hidden;
    }
  }

  return result;
}

function buildNode(value: unknown, isRoot: boolean, depth: number, preset: Preset): BuiltNode | string {
  if (depth > MAX_DEPTH) return `Layouts nested deeper than ${MAX_DEPTH} levels aren't supported.`;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "Every node must be an object with either a `pane` or a `direction`.";
  }

  const node = value as Record<string, unknown>;
  const ratio = node.ratio;

  if (ratio !== undefined && (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1)) {
    return "`ratio` must be a number above 0 and at most 1.";
  }
  if (!isRoot && typeof ratio !== "number") {
    return "Every child needs a `ratio` — only the root may omit it.";
  }

  if (typeof node.pane === "string" && node.pane.trim()) {
    const parsedResponsive = parseResponsive(node.responsive, "leaf");
    if (typeof parsedResponsive === "string") return parsedResponsive;

    const built = leaf(node.pane.trim().slice(0, 24));
    if (node.description !== undefined) {
      if (typeof node.description !== "string") return "`description` must be text.";
      const description = node.description.trim().slice(0, MAX_DESCRIPTION_LENGTH);
      if (description) built.description = description;
    }
    if (node.hidden !== undefined) {
      if (typeof node.hidden !== "boolean") return "`hidden` must be true or false.";
      if (node.hidden) built.hidden = true;
    }
    const responsive: LeafResponsive = {};
    for (const bp of OVERRIDE_BREAKPOINTS) {
      const hidden = parsedResponsive.hidden[bp];
      if (hidden !== undefined) responsive[bp] = { hidden };
    }
    if (Object.keys(responsive).length > 0) built.responsive = responsive;

    return { node: { ...built, id: `${preset.id}-${seq}` }, ratios: parsedResponsive.ratios };
  }

  if (node.direction === "row" || node.direction === "col") {
    if (node.hidden !== undefined) return "Only panes can be `hidden`.";

    const children = node.children;
    if (!Array.isArray(children) || children.length !== 2) {
      return "A split needs exactly two children.";
    }

    const parsedResponsive = parseResponsive(node.responsive, "split");
    if (typeof parsedResponsive === "string") return parsedResponsive;

    const left = buildNode(children[0], false, depth + 1, preset);
    if (typeof left === "string") return left;
    const right = buildNode(children[1], false, depth + 1, preset);
    if (typeof right === "string") return right;

    const a = clampRatio((children[0] as { ratio: number }).ratio);
    const b = clampRatio((children[1] as { ratio: number }).ratio);
    const total = a + b;

    const builtSplit = split(
      node.direction,
      [round(a / total), round(b / total)],
      [left.node, right.node]
    );

    const responsive: SplitResponsive = {};
    for (const bp of OVERRIDE_BREAKPOINTS) {
      const override: SplitOverride = {};
      const direction = parsedResponsive.directions[bp];
      if (direction !== undefined) override.orientation = direction;

      let childA = left.ratios[bp];
      let childB = right.ratios[bp];
      if (childA !== undefined || childB !== undefined) {
        if (childA === undefined) childA = 1 - (childB as number);
        if (childB === undefined) childB = 1 - childA;
        const clampedA = clampRatio(childA);
        const clampedB = clampRatio(childB);
        const overrideTotal = clampedA + clampedB;
        override.sizes = [round(clampedA / overrideTotal), round(clampedB / overrideTotal)];
      }
      if (override.orientation !== undefined || override.sizes !== undefined) {
        responsive[bp] = override;
      }
    }
    if (Object.keys(responsive).length > 0) builtSplit.responsive = responsive;

    return { node: builtSplit, ratios: parsedResponsive.ratios };
  }

  return "Each node needs a `pane` label or a `direction` of `row` / `col`.";
}
