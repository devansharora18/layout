import { describe, expect, it } from "vitest";
import reducer, {
  PALETTE,
  describeLeaf,
  loadTree,
  rearrangeLeaves,
  splitSelected,
  type LeafNode,
  type NodeModel,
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
