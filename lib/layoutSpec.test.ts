import { describe, expect, it } from "vitest";
import type { LeafNode, NodeModel } from "@/store/layoutSlice";
import {
  MAX_DESCRIPTION_LENGTH,
  PRESETS,
  fromSpec,
  toJsonSpec,
  toPrompt,
  toSchemaDoc,
  toSpec,
} from "./layoutSpec";

function leaf(id: string, label: string, description?: string): LeafNode {
  return {
    id,
    type: "leaf",
    label,
    color: "#85847e",
    ...(description ? { description } : {}),
  };
}

const WITH_DESCRIPTION: NodeModel = {
  id: "s1",
  type: "split",
  orientation: "row",
  sizes: [0.3, 0.7],
  children: [
    leaf("l1", "Sidebar", "Navigation and saved views."),
    leaf("l2", "Main"),
  ],
};

const WITHOUT_DESCRIPTION: NodeModel = {
  id: "s2",
  type: "split",
  orientation: "row",
  sizes: [0.5, 0.5],
  children: [leaf("l3", "Left"), leaf("l4", "Right")],
};

describe("pane descriptions in the spec", () => {
  it("serializes description only on described leaves", () => {
    const spec = toSpec(WITH_DESCRIPTION);
    expect(spec).toMatchObject({
      direction: "row",
      children: [
        { pane: "Sidebar", description: "Navigation and saved views.", ratio: 0.3 },
        { pane: "Main", ratio: 0.7 },
      ],
    });
    if (spec && "children" in spec) {
      expect(spec.children[1]).not.toHaveProperty("description");
    }
  });

  it("caps and trims descriptions when serializing", () => {
    const long = leaf("l1", "Sidebar", `  ${"x".repeat(MAX_DESCRIPTION_LENGTH + 50)}  `);
    const spec = toSpec(long);
    if (!spec || !("pane" in spec)) return;
    expect(spec.description).toHaveLength(MAX_DESCRIPTION_LENGTH);
  });

  it("round-trips descriptions through toJsonSpec and fromSpec", () => {
    const parsed = fromSpec(toJsonSpec(WITH_DESCRIPTION));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.root.type).toBe("split");
    if (parsed.root.type !== "split") return;
    expect(parsed.root.children[0]).toMatchObject({
      type: "leaf",
      label: "Sidebar",
      description: "Navigation and saved views.",
    });
    expect(parsed.root.children[1]).not.toHaveProperty("description");
  });

  it("rejects a non-string description", () => {
    const parsed = fromSpec('{"pane":"Sidebar","description":42}');
    expect(parsed).toEqual({ ok: false, error: "`description` must be text." });
  });

  it("trims, caps and drops blank descriptions on import", () => {
    const parsed = fromSpec(
      JSON.stringify({
        direction: "row",
        children: [
          { pane: "A", description: `  ${"y".repeat(MAX_DESCRIPTION_LENGTH + 20)}  `, ratio: 0.5 },
          { pane: "B", description: "   ", ratio: 0.5 },
        ],
      })
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.root.type !== "split") return;
    expect(parsed.root.children[0]).toMatchObject({ description: "y".repeat(MAX_DESCRIPTION_LENGTH) });
    expect(parsed.root.children[1]).not.toHaveProperty("description");
  });
});

describe("pane descriptions in the LLM prompt", () => {
  it("adds a REGIONS section and guidance when descriptions exist", () => {
    const prompt = toPrompt(WITH_DESCRIPTION);

    expect(prompt).toContain("REGIONS (what each named pane is for)");
    expect(prompt).toContain("- Sidebar — Navigation and saved views.");
    expect(prompt).not.toContain("- Main —");
    expect(prompt).toContain("put that content in that pane");
    expect(prompt).toContain('"description": "Navigation and saved views."');
  });

  it("leaves the prompt structure unchanged when no pane is described", () => {
    const prompt = toPrompt(WITHOUT_DESCRIPTION);

    expect(prompt).not.toContain("REGIONS");
    expect(prompt).not.toContain("put that content in that pane");
    expect(prompt).not.toContain("description");
  });

  it("documents descriptions in the schema doc and preset examples", () => {
    const doc = toSchemaDoc();
    expect(doc).toContain("`description` is optional prose on a leaf");
    expect(doc).toContain(`${MAX_DESCRIPTION_LENGTH} characters`);
    expect(doc).toContain('"description"');

    for (const preset of PRESETS) {
      const root = preset.build();
      const leaves: LeafNode[] = [];
      const visit = (node: NodeModel): void => {
        if (node.type === "leaf") leaves.push(node);
        else {
          visit(node.children[0]);
          visit(node.children[1]);
        }
      };
      visit(root);
      for (const item of leaves) {
        expect(item.description?.trim(), `${preset.id} ${item.label}`).toBeTruthy();
      }
    }

    expect(toPrompt(PRESETS[0].build())).toContain(
      "- Sidebar — Primary navigation: product areas, saved views and settings."
    );
  });
});

const RESPONSIVE_TREE: NodeModel = {
  id: "s-root",
  type: "split",
  orientation: "row",
  sizes: [0.25, 0.75],
  responsive: {
    md: { orientation: "col", sizes: [0.4, 0.6] },
    lg: { orientation: "row" },
  },
  children: [
    {
      ...leaf("l1", "Sidebar", "Primary navigation."),
      hidden: true,
      responsive: {
        md: { hidden: false },
        lg: { hidden: true },
      },
    },
    {
      id: "s-main",
      type: "split",
      orientation: "col",
      sizes: [0.5, 0.5],
      responsive: {
        sm: { sizes: [0.3, 0.7] },
      },
      children: [
        leaf("l2", "Header"),
        {
          ...leaf("l3", "Main"),
          responsive: {
            sm: { hidden: true },
          },
        },
      ],
    },
  ],
};

function comparable(node: NodeModel): unknown {
  if (node.type === "leaf") {
    return {
      type: "leaf",
      label: node.label,
      description: node.description,
      hidden: node.hidden,
      responsive: node.responsive,
    };
  }
  return {
    type: "split",
    orientation: node.orientation,
    sizes: node.sizes,
    responsive: node.responsive,
    children: [comparable(node.children[0]), comparable(node.children[1])],
  };
}

describe("responsive breakpoints in the spec", () => {
  it("serializes split, ratio and visibility overrides on the right nodes", () => {
    const spec = toSpec(RESPONSIVE_TREE);
    expect(spec).toEqual({
      direction: "row",
      responsive: {
        md: { direction: "col" },
        lg: { direction: "row" },
      },
      children: [
        {
          pane: "Sidebar",
          description: "Primary navigation.",
          hidden: true,
          ratio: 0.25,
          responsive: {
            md: { ratio: 0.4, hidden: false },
            lg: { hidden: true },
          },
        },
        {
          direction: "col",
          ratio: 0.75,
          responsive: {
            md: { ratio: 0.6 },
          },
          children: [
            {
              pane: "Header",
              ratio: 0.5,
              responsive: {
                sm: { ratio: 0.3 },
              },
            },
            {
              pane: "Main",
              ratio: 0.5,
              responsive: {
                sm: { ratio: 0.7, hidden: true },
              },
            },
          ],
        },
      ],
    });
  });

  it("round-trips responsive trees through toJsonSpec and fromSpec", () => {
    const parsed = fromSpec(toJsonSpec(RESPONSIVE_TREE));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(comparable(parsed.root)).toEqual(comparable(RESPONSIVE_TREE));
  });

  it("infers the sibling ratio when only one child overrides it", () => {
    const parsed = fromSpec(
      JSON.stringify({
        direction: "row",
        children: [
          { pane: "A", ratio: 0.5, responsive: { md: { ratio: 0.7 } } },
          { pane: "B", ratio: 0.5 },
        ],
      })
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.root.type !== "split") return;
    expect(parsed.root.responsive).toEqual({ md: { sizes: [0.7, 0.3] } });
  });

  it("clamps and normalizes responsive ratio pairs", () => {
    const parsed = fromSpec(
      JSON.stringify({
        direction: "row",
        children: [
          { pane: "A", ratio: 0.5, responsive: { lg: { ratio: 0.05 } } },
          { pane: "B", ratio: 0.5, responsive: { lg: { ratio: 0.2 } } },
        ],
      })
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.root.type !== "split") return;
    expect(parsed.root.responsive?.lg?.sizes).toEqual([0.333, 0.667]);
  });

  it("rejects malformed responsive blocks with specific errors", () => {
    const cases: [unknown, string][] = [
      ['{"pane":"A","responsive":[]}', "`responsive` must be an object keyed by `sm`, `md` or `lg`."],
      [
        '{"pane":"A","responsive":{"xl":{"hidden":true}}}',
        "Unknown breakpoint `xl` — use `sm`, `md` or `lg`.",
      ],
      ['{"pane":"A","responsive":{"md":true}}', "`responsive.md` must be an object."],
      [
        '{"pane":"A","responsive":{"md":{"ratio":0}}}',
        "`ratio` at `md` must be a number above 0 and at most 1.",
      ],
      ['{"pane":"A","responsive":{"md":{"direction":"row"}}}', "Only splits can have a `direction`."],
      [
        '{"direction":"row","responsive":{"md":{"direction":"grid"}},"children":[{"pane":"A","ratio":0.5},{"pane":"B","ratio":0.5}]}',
        '`direction` at `md` must be "row" or "col".',
      ],
      [
        '{"direction":"row","responsive":{"md":{"hidden":true}},"children":[{"pane":"A","ratio":0.5},{"pane":"B","ratio":0.5}]}',
        "Only panes can be `hidden`.",
      ],
      ['{"pane":"A","responsive":{"md":{"hidden":"yes"}}}', "`hidden` at `md` must be true or false."],
      ['{"pane":"A","hidden":"yes"}', "`hidden` must be true or false."],
      [
        '{"direction":"row","hidden":true,"children":[{"pane":"A","ratio":0.5},{"pane":"B","ratio":0.5}]}',
        "Only panes can be `hidden`.",
      ],
    ];

    for (const [input, error] of cases) {
      const parsed = fromSpec(typeof input === "string" ? input : JSON.stringify(input));
      expect(parsed).toEqual({ ok: false, error });
    }
  });
});

describe("responsive instructions in prompt and schema", () => {
  it("adds breakpoint guidance only when the tree has responsive rules", () => {
    const withOverrides = toPrompt(RESPONSIVE_TREE);
    expect(withOverrides).toContain("`responsive.sm` / `md` / `lg` override the base");
    expect(withOverrides).toContain("`md:flex-col`");
    expect(withOverrides).toContain("`hidden md:flex`");
    expect(withOverrides).toContain('"responsive"');
    expect(withOverrides).not.toContain("no media queries");

    const withoutOverrides = toPrompt(WITH_DESCRIPTION);
    expect(withoutOverrides).not.toContain("`responsive.");
    expect(withoutOverrides).not.toContain("md:flex-col");
    expect(withoutOverrides).toContain("no media queries");
  });

  it("documents breakpoint rules and an example in the schema doc", () => {
    const doc = toSchemaDoc();
    expect(doc).toContain("Breakpoints are mobile-first");
    expect(doc).toContain("`responsive.<bp>.hidden`");
    expect(doc).toContain("`responsive.<bp>.direction`");
    expect(doc).toContain("`responsive.<bp>.ratio`");
    expect(doc).toContain("Responsive example:");
  });
});
