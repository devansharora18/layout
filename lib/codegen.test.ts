import { describe, expect, it } from "vitest";
import type { LeafNode, NodeModel, Orientation, SplitNode } from "@/store/layoutSlice";
import { generateHtml, generateJsx } from "./codegen";

function leaf(id: string, label: string, extra: Partial<LeafNode> = {}): LeafNode {
  return { id, type: "leaf", label, color: "#85847e", ...extra };
}

function split(
  id: string,
  orientation: Orientation,
  sizes: [number, number],
  children: [NodeModel, NodeModel],
  extra: Partial<SplitNode> = {}
): SplitNode {
  return { id, type: "split", orientation, sizes, children, ...extra };
}

const BASE: NodeModel = split("s1", "row", [0.25, 0.75], [
  leaf("l1", "Sidebar"),
  split("s2", "col", [0.5, 0.5], [leaf("l2", "Header"), leaf("l3", "Main")]),
]);

const RESPONSIVE: NodeModel = split(
  "r",
  "row",
  [0.25, 0.75],
  [
    leaf("side", "Sidebar", {
      hidden: true,
      responsive: { md: { hidden: false } },
    }),
    split(
      "m",
      "row",
      [0.5, 0.5],
      [
        leaf("h", "Header"),
        leaf("main", "Main", { responsive: { lg: { hidden: true } } }),
      ],
      { responsive: { sm: { orientation: "col" } } }
    ),
  ],
  {
    responsive: {
      md: { orientation: "col", sizes: [0.4, 0.6] },
      lg: { orientation: "row" },
    },
  }
);

describe("generateJsx", () => {
  it("emits the base tree without breakpoint classes when nothing is overridden", () => {
    expect(generateJsx(BASE)).toBe(
      [
        '<div className="flex flex-row w-full h-full">',
        '  <div className="flex flex-[0.250]">',
        "    {/* Sidebar */}",
        "  </div>",
        '  <div className="flex flex-[0.750]">',
        '    <div className="flex flex-col w-full h-full">',
        '      <div className="flex flex-[0.500]">',
        "        {/* Header */}",
        "      </div>",
        '      <div className="flex flex-[0.500]">',
        "        {/* Main */}",
        "      </div>",
        "    </div>",
        "  </div>",
        "</div>",
      ].join("\n")
    );
  });

  it("keeps a single-pane tree as a comment", () => {
    expect(generateJsx(leaf("only", "Only"))).toBe("{/* Only */}");
  });

  it("emits direction, ratio and visibility prefixes for overrides", () => {
    const jsx = generateJsx(RESPONSIVE);

    expect(jsx).toContain('className="flex flex-row md:flex-col lg:flex-row w-full h-full"');
    expect(jsx).toContain('className="hidden flex-[0.250] md:flex md:flex-[0.400]"');
    expect(jsx).toContain('className="flex flex-[0.750] md:flex-[0.600]"');
    expect(jsx).toContain('className="flex flex-row sm:flex-col w-full h-full"');
    expect(jsx).toContain('className="flex flex-[0.500]"');
    expect(jsx).toContain('className="flex flex-[0.500] lg:hidden"');

    // Order inside each wrapper: base display, base size, breakpoint transitions.
    expect(jsx.indexOf("md:flex ")).toBeLessThan(jsx.indexOf("md:flex-[0.400]"));
  });

  it("follows a pane's visibility across every breakpoint transition", () => {
    const node = split("s", "row", [0.5, 0.5], [
      leaf("a", "A", {
        hidden: true,
        responsive: {
          sm: { hidden: false },
          md: { hidden: true },
          lg: { hidden: false },
        },
      }),
      leaf("b", "B"),
    ]);

    expect(generateJsx(node)).toContain(
      'className="hidden flex-[0.500] sm:flex md:hidden lg:flex"'
    );
  });

  it("hides a slot when every leaf in its subtree is hidden at a breakpoint", () => {
    const node = split("root", "row", [0.5, 0.5], [
      split("pair", "row", [0.5, 0.5], [
        leaf("a", "A", { responsive: { md: { hidden: true } } }),
        leaf("b", "B", { responsive: { md: { hidden: true } } }),
      ]),
      leaf("c", "C"),
    ]);

    expect(generateJsx(node)).toContain('className="flex flex-[0.500] md:hidden"');
  });
});

describe("generateHtml", () => {
  it("emits classes and a stylesheet for a base tree", () => {
    expect(generateHtml(BASE)).toBe(
      [
        "<style>",
        ".layout-1 { display: flex; flex-direction: row; width: 100%; height: 100%; }",
        ".layout-2 { display: flex; flex: 0.250; }",
        ".layout-3 { display: flex; flex: 0.750; }",
        ".layout-4 { display: flex; flex-direction: column; width: 100%; height: 100%; }",
        ".layout-5 { display: flex; flex: 0.500; }",
        ".layout-6 { display: flex; flex: 0.500; }",
        "</style>",
        "",
        '<div class="layout-1">',
        '  <div class="layout-2">',
        "    <!-- Sidebar -->",
        "  </div>",
        '  <div class="layout-3">',
        '    <div class="layout-4">',
        '      <div class="layout-5">',
        "        <!-- Header -->",
        "      </div>",
        '      <div class="layout-6">',
        "        <!-- Main -->",
        "      </div>",
        "    </div>",
        "  </div>",
        "</div>",
      ].join("\n")
    );
  });

  it("keeps a single-pane tree as a comment", () => {
    expect(generateHtml(leaf("only", "Only"))).toBe("<!-- Only -->");
  });

  it("emits media queries only for breakpoints with effective changes", () => {
    expect(generateHtml(RESPONSIVE)).toBe(
      [
        "<style>",
        ".layout-1 { display: flex; flex-direction: row; width: 100%; height: 100%; }",
        ".layout-2 { display: none; flex: 0.250; }",
        ".layout-3 { display: flex; flex: 0.750; }",
        ".layout-4 { display: flex; flex-direction: row; width: 100%; height: 100%; }",
        ".layout-5 { display: flex; flex: 0.500; }",
        ".layout-6 { display: flex; flex: 0.500; }",
        "@media (min-width: 640px) {",
        "  .layout-4 { flex-direction: column; }",
        "}",
        "@media (min-width: 768px) {",
        "  .layout-1 { flex-direction: column; }",
        "  .layout-2 { display: flex; flex: 0.400; }",
        "  .layout-3 { flex: 0.600; }",
        "}",
        "@media (min-width: 1024px) {",
        "  .layout-1 { flex-direction: row; }",
        "  .layout-6 { display: none; }",
        "}",
        "</style>",
        "",
        '<div class="layout-1">',
        '  <div class="layout-2">',
        "    <!-- Sidebar -->",
        "  </div>",
        '  <div class="layout-3">',
        '    <div class="layout-4">',
        '      <div class="layout-5">',
        "        <!-- Header -->",
        "      </div>",
        '      <div class="layout-6">',
        "        <!-- Main -->",
        "      </div>",
        "    </div>",
        "  </div>",
        "</div>",
      ].join("\n")
    );
  });

  it("does not emit media blocks when there are no overrides", () => {
    expect(generateHtml(BASE)).not.toContain("@media");
  });
});
