import { describe, expect, it } from "vitest";
import reducer, {
  PALETTE,
  loadTree,
  splitSelected,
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
