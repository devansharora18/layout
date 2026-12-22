import { describe, expect, it } from "vitest";
import reducer, {
  PALETTE,
  clearOverrides,
  describeLeaf,
  flipSplit,
  hydrate,
  reset,
  loadTree,
  rearrangeLeaves,
  resetSplit,
  setBreakpoint,
  setSplitSizes,
  splitSelected,
  toggleLeafHidden,
  type LeafNode,
  type NodeModel,
  type SplitNode,
} from "./layoutSlice";
import { PANE_COLORS } from "@/lib/unlayout";

const TREE: NodeModel = {
  id: "split-1",
  type: "split",
  orientation: "row",
  sizes: [0.25, 0.75],
  children: [
    { id: "leaf-1", type: "leaf", label: "Pane 1", color: PALETTE[0] },
    {
      id: "split-2",
      type: "split",
      orientation: "col",
      sizes: [0.5, 0.5],
      children: [
        { id: "leaf-2", type: "leaf", label: "Pane 2", color: PALETTE[1] },
        { id: "leaf-3", type: "leaf", label: "Pane 3", color: PALETTE[2] },
      ],
    },
  ],
};

function freshState() {
  return reducer(undefined, { type: "init" });
}

describe("loadTree", () => {
  it("replaces the tree and selects its first leaf", () => {
    const state = reducer(
      freshState(),
      loadTree({ root: TREE, idSeq: 4, splitSeq: 3 })
    );

    expect(state.root).toEqual(TREE);
    expect(state.selectedLeafId).toBe("leaf-1");
    expect(state.idSeq).toBe(4);
    expect(state.splitSeq).toBe(3);
    expect(state.nextOrientation).toBe("row");
  });

  it("selects the only leaf when the recovered tree is one pane", () => {
    const single: NodeModel = {
      id: "leaf-9",
      type: "leaf",
      label: "Pane 1",
      color: PALETTE[1],
    };
    const state = reducer(
      freshState(),
      loadTree({ root: single, idSeq: 10, splitSeq: 1 })
    );

    expect(state.root).toEqual(single);
    expect(state.selectedLeafId).toBe("leaf-9");
    expect(state.idSeq).toBe(10);
    expect(state.splitSeq).toBe(1);
  });

  it("moves the counters so the next split gets fresh ids", () => {
    const loaded = reducer(
      freshState(),
      loadTree({ root: TREE, idSeq: 4, splitSeq: 3 })
    );
    const state = reducer(loaded, splitSelected());

    expect(state.root.type).toBe("split");
    if (state.root.type !== "split") return;
    const firstChild = state.root.children[0];
    expect(firstChild.type).toBe("split");
    if (firstChild.type !== "split") return;

    expect(firstChild.id).toBe("split-3");
    expect(firstChild.children[0].id).toBe("leaf-1");
    expect(firstChild.children[1]).toMatchObject({ id: "leaf-4", label: "Div 4" });
    expect(firstChild.children[1].type).toBe("leaf");
    expect(state.idSeq).toBe(5);
    expect(state.splitSeq).toBe(4);
  });

  it("keeps the builder palette in sync with recovered pane colours", () => {
    expect([...PALETTE]).toEqual([...PANE_COLORS]);
  });
});

function leafById(node: NodeModel, id: string): LeafNode | null {
  if (node.type === "leaf") return node.id === id ? node : null;
  return leafById(node.children[0], id) ?? leafById(node.children[1], id);
}

function describedState() {
  let state = reducer(freshState(), loadTree({ root: TREE, idSeq: 4, splitSeq: 3 }));
  state = reducer(
    state,
    describeLeaf({ leafId: "leaf-1", description: "  Primary navigation and saved views.  " })
  );
  state = reducer(state, describeLeaf({ leafId: "leaf-2", description: "KPI cards and charts." }));
  return state;
}

describe("describeLeaf", () => {
  it("stores a trimmed description on a leaf", () => {
    const state = describedState();
    expect(leafById(state.root, "leaf-1")?.description).toBe("Primary navigation and saved views.");
    expect(leafById(state.root, "leaf-3")?.description).toBeUndefined();
  });

  it("clears the description when given only whitespace", () => {
    let state = describedState();
    state = reducer(state, describeLeaf({ leafId: "leaf-1", description: "   " }));
    const leaf = leafById(state.root, "leaf-1");
    expect(leaf?.description).toBeUndefined();
    expect(leaf).not.toHaveProperty("description");
  });

  it("ignores split ids", () => {
    let state = describedState();
    const before = state;
    state = reducer(state, describeLeaf({ leafId: "split-2", description: "Not a leaf" }));
    expect(state).toEqual(before);
  });

  it("moves the description with the pane when rearranging", () => {
    const state = reducer(describedState(), rearrangeLeaves({ a: "leaf-1", b: "leaf-2" }));

    expect(leafById(state.root, "leaf-1")).toMatchObject({
      label: "Pane 2",
      description: "KPI cards and charts.",
    });
    expect(leafById(state.root, "leaf-2")).toMatchObject({
      label: "Pane 1",
      description: "Primary navigation and saved views.",
    });
  });

  it("keeps the description on the pane being split and leaves the new pane undescribed", () => {
    const state = reducer(describedState(), splitSelected());
    if (state.root.type !== "split") return;
    const firstChild = state.root.children[0];
    if (firstChild.type !== "split") return;

    expect(firstChild.children[0]).toMatchObject({
      id: "leaf-1",
      description: "Primary navigation and saved views.",
    });
    const added = firstChild.children[1];
    expect(added.type).toBe("leaf");
    expect(added).not.toHaveProperty("description");
  });
});

function splitById(node: NodeModel, id: string): SplitNode | null {
  if (node.type === "leaf") return null;
  if (node.id === id) return node;
  return splitById(node.children[0], id) ?? splitById(node.children[1], id);
}

function loadedTree() {
  return reducer(freshState(), loadTree({ root: TREE, idSeq: 4, splitSeq: 3 }));
}

describe("responsive actions", () => {
  it("writes base sizes globally and override sizes only to their breakpoint", () => {
    let state = loadedTree();
    state = reducer(state, setSplitSizes({ splitId: "split-1", sizes: [0.4, 0.6] }));
    expect(splitById(state.root, "split-1")?.sizes).toEqual([0.4, 0.6]);

    state = reducer(
      state,
      setSplitSizes({ splitId: "split-1", sizes: [0.6, 0.4], breakpoint: "md" })
    );
    const root = splitById(state.root, "split-1");
    expect(root?.sizes).toEqual([0.4, 0.6]);
    expect(root?.responsive?.md?.sizes).toEqual([0.6, 0.4]);
    expect(root?.responsive?.sm).toBeUndefined();
  });

  it("clamps size pairs to the builder's 0.1–0.9 invariant", () => {
    let state = loadedTree();
    state = reducer(state, setSplitSizes({ splitId: "split-1", sizes: [0.02, 0.98] }));
    expect(splitById(state.root, "split-1")?.sizes).toEqual([0.1, 0.9]);

    state = reducer(
      state,
      setSplitSizes({ splitId: "split-1", sizes: [0.99, 0.01], breakpoint: "lg" })
    );
    expect(splitById(state.root, "split-1")?.responsive?.lg?.sizes).toEqual([0.9, 0.1]);
  });

  it("resets base to 50/50 and override ratios to inherited values", () => {
    let state = loadedTree();
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "md" }));
    state = reducer(
      state,
      setSplitSizes({ splitId: "split-1", sizes: [0.3, 0.7], breakpoint: "md" })
    );
    expect(splitById(state.root, "split-1")?.responsive?.md).toEqual({
      orientation: "col",
      sizes: [0.3, 0.7],
    });

    state = reducer(state, resetSplit({ splitId: "split-1", breakpoint: "md" }));
    expect(splitById(state.root, "split-1")?.responsive).toEqual({ md: { orientation: "col" } });

    state = reducer(state, resetSplit({ splitId: "split-1" }));
    expect(splitById(state.root, "split-1")?.sizes).toEqual([0.5, 0.5]);
    expect(splitById(state.root, "split-1")?.responsive?.md?.orientation).toBe("col");
  });

  it("flips orientation at base, per breakpoint, and collapses inherited overrides", () => {
    let state = loadedTree();
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "base" }));
    expect(splitById(state.root, "split-1")?.orientation).toBe("col");

    state = loadedTree();
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "md" }));
    expect(splitById(state.root, "split-1")?.orientation).toBe("row");
    expect(splitById(state.root, "split-1")?.responsive?.md?.orientation).toBe("col");

    // Flipping back to the inherited value removes the override entirely.
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "md" }));
    expect(splitById(state.root, "split-1")).not.toHaveProperty("responsive");

    // lg inherits md's column; flipping lg goes back to row as an lg override.
    state = loadedTree();
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "md" }));
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "lg" }));
    expect(splitById(state.root, "split-1")?.responsive).toEqual({
      md: { orientation: "col" },
      lg: { orientation: "row" },
    });
  });

  it("toggles visibility at base and refuses to hide the last visible pane", () => {
    let state = loadedTree();
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-1", breakpoint: "base" }));
    expect(leafById(state.root, "leaf-1")?.hidden).toBe(true);

    state = reducer(state, toggleLeafHidden({ leafId: "leaf-2", breakpoint: "base" }));
    expect(leafById(state.root, "leaf-2")?.hidden).toBe(true);

    // Only leaf-3 is visible now; hiding it must be refused.
    const before = state;
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-3", breakpoint: "base" }));
    expect(state).toEqual(before);

    state = reducer(state, toggleLeafHidden({ leafId: "leaf-1", breakpoint: "base" }));
    expect(leafById(state.root, "leaf-1")).not.toHaveProperty("hidden");
  });

  it("cascades visibility overrides per breakpoint", () => {
    let state = loadedTree();
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-2", breakpoint: "md" }));
    expect(leafById(state.root, "leaf-2")?.responsive).toEqual({ md: { hidden: true } });
    expect(leafById(state.root, "leaf-2")).not.toHaveProperty("hidden");

    // At md two leaves remain visible; hiding leaf-3 leaves leaf-1 only.
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-3", breakpoint: "md" }));
    expect(leafById(state.root, "leaf-3")?.responsive?.md?.hidden).toBe(true);

    // Hiding the last visible leaf at md is refused.
    const before = state;
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-1", breakpoint: "md" }));
    expect(state).toEqual(before);

    // Showing leaf-2 at md returns to the inherited (visible) value: no override left.
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-2", breakpoint: "md" }));
    expect(leafById(state.root, "leaf-2")).not.toHaveProperty("responsive");
  });

  it("clears all overrides at one breakpoint while keeping the others", () => {
    let state = loadedTree();
    state = reducer(state, flipSplit({ splitId: "split-1", breakpoint: "md" }));
    state = reducer(state, setSplitSizes({ splitId: "split-1", sizes: [0.3, 0.7], breakpoint: "md" }));
    state = reducer(state, setSplitSizes({ splitId: "split-1", sizes: [0.4, 0.6], breakpoint: "sm" }));
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-2", breakpoint: "md" }));
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-3", breakpoint: "sm" }));

    state = reducer(state, clearOverrides({ breakpoint: "md" }));

    expect(splitById(state.root, "split-1")?.responsive).toEqual({ sm: { sizes: [0.4, 0.6] } });
    expect(leafById(state.root, "leaf-2")).not.toHaveProperty("responsive");
    expect(leafById(state.root, "leaf-3")?.responsive).toEqual({ sm: { hidden: true } });
  });

  it("keeps visibility and responsive geometry with the slot when swapping panes", () => {
    let state = loadedTree();
    state = reducer(state, toggleLeafHidden({ leafId: "leaf-1", breakpoint: "base" }));
    state = reducer(state, describeLeaf({ leafId: "leaf-2", description: "KPI cards." }));
    state = reducer(state, rearrangeLeaves({ a: "leaf-1", b: "leaf-2" }));

    expect(leafById(state.root, "leaf-1")).toMatchObject({
      label: "Pane 2",
      description: "KPI cards.",
      hidden: true,
    });
    expect(leafById(state.root, "leaf-2")).toMatchObject({ label: "Pane 1" });
    expect(leafById(state.root, "leaf-2")).not.toHaveProperty("hidden");
  });
});

describe("active breakpoint", () => {
  it("defaults to base and switches with setBreakpoint", () => {
    let state = freshState();
    expect(state.activeBreakpoint).toBe("base");
    state = reducer(state, setBreakpoint("md"));
    expect(state.activeBreakpoint).toBe("md");

    // Runtime junk is ignored.
    state = reducer(state, setBreakpoint("xl" as never));
    expect(state.activeBreakpoint).toBe("md");
  });

  it("reset returns the active breakpoint to base", () => {
    let state = reducer(freshState(), setBreakpoint("lg"));
    state = reducer(state, reset());
    expect(state.activeBreakpoint).toBe("base");
  });

  it("loadTree can select the breakpoint a recovered tree belongs to", () => {
    const state = reducer(
      freshState(),
      loadTree({ root: TREE, idSeq: 4, splitSeq: 3, breakpoint: "lg" })
    );
    expect(state.activeBreakpoint).toBe("lg");

    const fallback = reducer(
      freshState(),
      loadTree({ root: TREE, idSeq: 4, splitSeq: 3, breakpoint: undefined })
    );
    expect(fallback.activeBreakpoint).toBe("base");
  });

  it("hydrate restores a saved breakpoint and defaults old saves to base", () => {
    const saved = reducer(freshState(), setBreakpoint("sm"));
    let state = reducer(freshState(), hydrate({ ...saved, activeBreakpoint: "lg" }));
    expect(state.activeBreakpoint).toBe("lg");

    state = reducer(freshState(), hydrate({ ...saved, activeBreakpoint: undefined as never }));
    expect(state.activeBreakpoint).toBe("base");
  });
});
