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
