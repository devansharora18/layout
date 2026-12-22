import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import {
  effectiveOrientation,
  isBreakpointId,
  isLeafHidden,
  leavesInOrder,
  previousBreakpoint,
} from "@/lib/responsive";

export type Orientation = "row" | "col";

export type BreakpointId = "base" | "sm" | "md" | "lg";
export type OverrideBreakpoint = Exclude<BreakpointId, "base">;

export type SplitOverride = {
  orientation?: Orientation;
  sizes?: [number, number];
};

export type LeafOverride = {
  hidden?: boolean;
};

export type SplitResponsive = Partial<Record<OverrideBreakpoint, SplitOverride>>;
export type LeafResponsive = Partial<Record<OverrideBreakpoint, LeafOverride>>;

export type LeafNode = {
  id: string;
  type: "leaf";
  label: string;
  /** Optional prose: what this pane is for. Travels into the spec and prompt. */
  description?: string;
  /** Base visibility; breakpoint overrides can show/hide it later. */
  hidden?: boolean;
  responsive?: LeafResponsive;
  color: string;
};

export type SplitNode = {
  id: string;
  type: "split";
  orientation: Orientation;
  sizes: [number, number];
  responsive?: SplitResponsive;
  children: [NodeModel, NodeModel];
};

export type NodeModel = LeafNode | SplitNode;

export type LayoutState = {
  root: NodeModel;
  selectedLeafId: string | null;
  nextOrientation: Orientation;
  idSeq: number; // for generating sequential leaf labels (Div 1, Div 2, ...)
  splitSeq: number; // independent counter for split node ids
  activeBreakpoint: BreakpointId;
};

export function isSplit(n: NodeModel): n is SplitNode {
  return n.type === "split";
}
export function isLeaf(n: NodeModel): n is LeafNode {
  return n.type === "leaf";
}

export const PALETTE = [
  "#fafafa",
  "#d4d4d4",
  "#a3a3a3",
  "#737373",
  "#525252",
  "#e5e5e5",
  "#404040",
] as const;
function randomColor() {
  return PALETTE[Math.floor(Math.random() * PALETTE.length)];
}

export const LAYOUT_PERSIST_KEY = "layout-state-v1";

function validateState(obj: unknown): obj is LayoutState {
  if (!obj || typeof obj !== "object") return false;
  const record = obj as Record<string, unknown>;
  return Boolean(record.root) && "idSeq" in record && "splitSeq" in record;
}

/**
 * Reads the last saved tree. Client-only, and only ever called from an effect:
 * rendering straight from localStorage meant the server shipped the default tree
 * while the client's first render had the saved one, which React reported as a
 * hydration mismatch (error #418) on every load for anyone with a saved layout.
 */
export function readPersistedLayout(): LayoutState | undefined {
  try {
    if (typeof window === "undefined") return undefined;
    const raw = window.localStorage.getItem(LAYOUT_PERSIST_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (validateState(parsed)) return parsed;
  } catch {
    // ignore corrupt data
    console.warn("Ignoring corrupted layout state in localStorage");
  }
  return undefined;
}

/** The state both the server and the client's first render agree on. The colour is
 *  fixed rather than random for exactly that reason — `Math.random()` here would
 *  make the markup differ between the two renders. Splits still pick at random. */
function defaultState(): LayoutState {
  return {
    root: { id: "root", type: "leaf", label: "Div 1", color: PALETTE[0] },
    selectedLeafId: "root",
    nextOrientation: "row",
    idSeq: 2,
    splitSeq: 1,
    activeBreakpoint: "base",
  };
}

// Utilities to update/find nodes in tree
function updateNode(current: NodeModel, id: string, updater: (n: NodeModel) => NodeModel): NodeModel {
  if (current.id === id) return updater(current);
  if (isSplit(current)) {
    return {
      ...current,
      children: [
        updateNode(current.children[0], id, updater),
        updateNode(current.children[1], id, updater),
      ],
    };
  }
  return current;
}

function findNode(n: NodeModel, id: string): NodeModel | null {
  if (n.id === id) return n;
  if (isSplit(n)) return findNode(n.children[0], id) ?? findNode(n.children[1], id);
  return null;
}

function firstLeafId(n: NodeModel): string | null {
  if (isLeaf(n)) return n.id;
  return firstLeafId(n.children[0]) ?? firstLeafId(n.children[1]);
}

const RATIO_MIN = 0.1;
const RATIO_MAX = 0.9;

function clampPair(sizes: [number, number]): [number, number] {
  const clamping = (value: number) =>
    Math.round(Math.min(RATIO_MAX, Math.max(RATIO_MIN, value)) * 1e6) / 1e6;
  const first = clamping(sizes[0]);
  return [first, clamping(1 - first)];
}

function withoutSplitResponsive(n: SplitNode, responsive: SplitResponsive | undefined): SplitNode {
  const copy: SplitNode = { ...n };
  if (responsive) copy.responsive = responsive;
  else delete copy.responsive;
  return copy;
}

function withoutLeafResponsive(n: LeafNode, responsive: LeafResponsive | undefined): LeafNode {
  const copy: LeafNode = { ...n };
  if (responsive) copy.responsive = responsive;
  else delete copy.responsive;
  return copy;
}

function removeSplitOverride(
  responsive: SplitResponsive | undefined,
  breakpoint: OverrideBreakpoint
): SplitResponsive | undefined {
  if (!responsive || !responsive[breakpoint]) return responsive;
  const next: SplitResponsive = { ...responsive };
  delete next[breakpoint];
  return Object.keys(next).length > 0 ? next : undefined;
}

function removeLeafOverride(
  responsive: LeafResponsive | undefined,
  breakpoint: OverrideBreakpoint
): LeafResponsive | undefined {
  if (!responsive || !responsive[breakpoint]) return responsive;
  const next: LeafResponsive = { ...responsive };
  delete next[breakpoint];
  return Object.keys(next).length > 0 ? next : undefined;
}

const layoutSlice = createSlice({
  name: "layout",
  initialState: defaultState(),
  reducers: {
    /** Applies a saved tree once the client has mounted. */
    hydrate(state, action: PayloadAction<LayoutState>) {
      const saved = action.payload;
      state.root = saved.root;
      state.selectedLeafId = saved.selectedLeafId;
      state.nextOrientation = saved.nextOrientation;
      state.idSeq = saved.idSeq;
      state.splitSeq = saved.splitSeq;
      state.activeBreakpoint = isBreakpointId(saved.activeBreakpoint)
        ? saved.activeBreakpoint
        : "base";
    },
    /** Replaces the whole tree with one recovered elsewhere (Unlayout) and
     *  moves the counters past its nodes so later edits can't collide with
     *  existing ids. */
    loadTree(
      state,
      action: PayloadAction<{
        root: NodeModel;
        idSeq: number;
        splitSeq: number;
        breakpoint?: BreakpointId;
      }>
    ) {
      const { root, idSeq, splitSeq, breakpoint } = action.payload;
      state.root = root;
      state.selectedLeafId = firstLeafId(root);
      state.nextOrientation = "row";
      state.idSeq = idSeq;
      state.splitSeq = splitSeq;
      state.activeBreakpoint = isBreakpointId(breakpoint) ? breakpoint : "base";
    },
    setBreakpoint(state, action: PayloadAction<BreakpointId>) {
      if (isBreakpointId(action.payload)) state.activeBreakpoint = action.payload;
    },
    selectLeaf(state, action: PayloadAction<string>) {
      state.selectedLeafId = action.payload;
    },
    toggleNextOrientation(state) {
      state.nextOrientation = state.nextOrientation === "row" ? "col" : "row";
    },
    reset(state) {
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(LAYOUT_PERSIST_KEY);
        } catch {}
      }
      const s = defaultState();
      state.root = s.root;
      state.selectedLeafId = s.selectedLeafId;
      state.nextOrientation = s.nextOrientation;
      state.idSeq = s.idSeq;
      state.splitSeq = s.splitSeq;
      state.activeBreakpoint = s.activeBreakpoint;
    },
    splitSelected(state) {
      const sel = state.selectedLeafId;
      if (!sel) return;
      const target = findNode(state.root, sel);
      if (!target || !isLeaf(target)) return;
      const newLeaf: LeafNode = {
        id: `leaf-${state.idSeq}`,
        type: "leaf",
        label: `Div ${state.idSeq}`,
        color: randomColor(),
      };
      state.idSeq += 1;
      state.root = updateNode(state.root, sel, (n) => {
        if (!isLeaf(n)) return n;
        const first: LeafNode = { ...n };
        const split: SplitNode = {
          id: `split-${state.splitSeq}`,
          type: "split",
          orientation: state.nextOrientation,
          sizes: [0.5, 0.5],
          children: [first, newLeaf],
        };
        state.splitSeq += 1; // advance split id counter only
        return split;
      });
    },
    splitLeafInDirection(
      state,
      action: PayloadAction<{ leafId: string; orientation: Orientation }>
    ) {
      const { leafId, orientation } = action.payload;
      const target = findNode(state.root, leafId);
      if (!target || !isLeaf(target)) return;
      const newLeaf: LeafNode = {
        id: `leaf-${state.idSeq}`,
        type: "leaf",
        label: `Div ${state.idSeq}`,
        color: randomColor(),
      };
      state.idSeq += 1;
      state.root = updateNode(state.root, leafId, (n) => {
        if (!isLeaf(n)) return n;
        const first: LeafNode = { ...n };
        const split: SplitNode = {
          id: `split-${state.splitSeq}`,
          type: "split",
          orientation,
          sizes: [0.5, 0.5],
          children: [first, newLeaf],
        };
        state.splitSeq += 1;
        return split;
      });
    },
    setSplitSizes(
      state,
      action: PayloadAction<{
        splitId: string;
        sizes: [number, number];
        breakpoint?: BreakpointId;
      }>
    ) {
      const { splitId, sizes, breakpoint = "base" } = action.payload;
      const nextSizes = clampPair(sizes);
      state.root = updateNode(state.root, splitId, (n) => {
        if (!isSplit(n)) return n;
        if (breakpoint === "base") return { ...n, sizes: nextSizes };
        const responsive: SplitResponsive = {
          ...n.responsive,
          [breakpoint]: { ...n.responsive?.[breakpoint], sizes: nextSizes },
        };
        return withoutSplitResponsive(n, responsive);
      });
    },
    resetSplit(
      state,
      action: PayloadAction<{ splitId: string; breakpoint?: BreakpointId }>
    ) {
      const { splitId, breakpoint = "base" } = action.payload;
      state.root = updateNode(state.root, splitId, (n) => {
        if (!isSplit(n)) return n;
        if (breakpoint === "base") return { ...n, sizes: [0.5, 0.5] };
        const entry = n.responsive?.[breakpoint];
        if (!entry || entry.sizes === undefined) return n;
        const nextEntry: SplitOverride = { ...entry };
        delete nextEntry.sizes;
        let nextResponsive: SplitResponsive | undefined = { ...n.responsive };
        if (nextEntry.orientation !== undefined) nextResponsive[breakpoint] = nextEntry;
        else nextResponsive = removeSplitOverride(nextResponsive, breakpoint);
        return withoutSplitResponsive(n, nextResponsive);
      });
    },
    flipSplit(
      state,
      action: PayloadAction<{ splitId: string; breakpoint: BreakpointId }>
    ) {
      const { splitId, breakpoint } = action.payload;
      state.root = updateNode(state.root, splitId, (n) => {
        if (!isSplit(n)) return n;
        const target: Orientation =
          effectiveOrientation(n, breakpoint) === "row" ? "col" : "row";

        if (breakpoint === "base") return { ...n, orientation: target };

        const previous = previousBreakpoint(breakpoint);
        const inherited = previous ? effectiveOrientation(n, previous) : n.orientation;
        const nextEntry: SplitOverride = { ...n.responsive?.[breakpoint] };
        if (target === inherited) delete nextEntry.orientation;
        else nextEntry.orientation = target;

        let nextResponsive: SplitResponsive | undefined = { ...n.responsive };
        if (nextEntry.orientation !== undefined || nextEntry.sizes !== undefined) {
          nextResponsive[breakpoint] = nextEntry;
        } else {
          nextResponsive = removeSplitOverride(nextResponsive, breakpoint);
        }
        return withoutSplitResponsive(n, nextResponsive);
      });
    },
    toggleLeafHidden(
      state,
      action: PayloadAction<{ leafId: string; breakpoint: BreakpointId }>
    ) {
      const { leafId, breakpoint } = action.payload;
      const leaf = findNode(state.root, leafId);
      if (!leaf || !isLeaf(leaf)) return;

      const nextHidden = !isLeafHidden(leaf, breakpoint);
      if (nextHidden) {
        const visible = leavesInOrder(state.root).filter(
          (item) => !isLeafHidden(item, breakpoint)
        ).length;
        if (visible <= 1) return;
      }

      state.root = updateNode(state.root, leafId, (n) => {
        if (!isLeaf(n)) return n;

        if (breakpoint === "base") {
          const copy: LeafNode = { ...n };
          if (nextHidden) copy.hidden = true;
          else delete copy.hidden;
          return copy;
        }

        const previous = previousBreakpoint(breakpoint);
        const inherited = previous ? isLeafHidden(n, previous) : n.hidden === true;
        const nextEntry: LeafOverride = { ...n.responsive?.[breakpoint] };
        if (nextHidden === inherited) delete nextEntry.hidden;
        else nextEntry.hidden = nextHidden;

        let nextResponsive: LeafResponsive | undefined = { ...n.responsive };
        if (nextEntry.hidden !== undefined) nextResponsive[breakpoint] = nextEntry;
        else nextResponsive = removeLeafOverride(nextResponsive, breakpoint);
        return withoutLeafResponsive(n, nextResponsive);
      });
    },
    clearOverrides(
      state,
      action: PayloadAction<{ breakpoint: OverrideBreakpoint }>
    ) {
      const { breakpoint } = action.payload;
      const strip = (node: NodeModel): NodeModel => {
        if (node.type === "leaf") {
          const responsive = removeLeafOverride(node.responsive, breakpoint);
          return withoutLeafResponsive(node, responsive);
        }
        const responsive = removeSplitOverride(node.responsive, breakpoint);
        return withoutSplitResponsive(
          {
            ...node,
            children: [strip(node.children[0]), strip(node.children[1])],
          },
          responsive
        );
      };
      state.root = strip(state.root);
    },
    rearrangeLeaves(state, action: PayloadAction<{ a: string; b: string }>) {
      const { a, b } = action.payload;
      if (a === b) return;
      const na = findNode(state.root, a);
      const nb = findNode(state.root, b);
      if (!na || !nb || !isLeaf(na) || !isLeaf(nb)) return;
      const tLabel = na.label;
      const tColor = na.color;
      state.root = updateNode(state.root, a, (n) =>
        isLeaf(n)
          ? { ...n, label: nb.label, description: nb.description, color: nb.color }
          : n
      );
      state.root = updateNode(state.root, b, (n) =>
        isLeaf(n)
          ? { ...n, label: tLabel, description: na.description, color: tColor }
          : n
      );
    },
    renameLeaf(state, action: PayloadAction<{ leafId: string; newLabel: string }>) {
      const { leafId, newLabel } = action.payload;
      state.root = updateNode(state.root, leafId, (n) => (isLeaf(n) ? { ...n, label: newLabel } : n));
    },
    describeLeaf(state, action: PayloadAction<{ leafId: string; description: string }>) {
      const { leafId, description } = action.payload;
      const trimmed = description.trim();
      state.root = updateNode(state.root, leafId, (n) => {
        if (!isLeaf(n)) return n;
        if (!trimmed) {
          return { id: n.id, type: n.type, label: n.label, color: n.color };
        }
        return { ...n, description: trimmed };
      });
    },
    removeLeaf(state, action: PayloadAction<{ leafId: string }>) {
      const { leafId } = action.payload;

      // If root is the only leaf, do not remove (ensure at least one pane)
      if (state.root.id === leafId && isLeaf(state.root)) {
        return; // ignore removing the last remaining pane
      }

      function prune(node: NodeModel): NodeModel | null {
        if (isLeaf(node)) {
          return node.id === leafId ? null : node;
        }
        // split
        const left = prune(node.children[0]);
        const right = prune(node.children[1]);
        if (left && right) {
          // both remain
          return { ...node, children: [left, right] as [NodeModel, NodeModel] };
        }
        if (left && !right) return left; // collapse
        if (!left && right) return right; // collapse
        return null; // both removed (should not practically happen)
      }

      const newRoot = prune(state.root);
      if (!newRoot) return;
      state.root = newRoot;

      // Maintain a valid selectedLeafId
      if (state.selectedLeafId === leafId) {
        // find first leaf
        function firstLeaf(n: NodeModel): string | null {
          if (isLeaf(n)) return n.id;
            return firstLeaf(n.children[0]) ?? firstLeaf(n.children[1]);
        }
        state.selectedLeafId = firstLeaf(state.root);
      }
    },
    moveLeafToSplit(
      state,
      action: PayloadAction<{ sourceLeafId: string; targetLeafId: string; orientation: Orientation }>
    ) {
      const { sourceLeafId, targetLeafId, orientation } = action.payload;
      
      // Can't move to itself
      if (sourceLeafId === targetLeafId) return;
      
      // Get the source leaf data
      const sourceNode = findNode(state.root, sourceLeafId);
      if (!sourceNode || !isLeaf(sourceNode)) return;
      
      // Save source leaf data
      const sourceLeafData: LeafNode = { ...sourceNode };
      
      // Remove the source leaf first
      function prune(node: NodeModel): NodeModel | null {
        if (isLeaf(node)) {
          return node.id === sourceLeafId ? null : node;
        }
        const left = prune(node.children[0]);
        const right = prune(node.children[1]);
        if (left && right) {
          return { ...node, children: [left, right] as [NodeModel, NodeModel] };
        }
        if (left && !right) return left;
        if (!left && right) return right;
        return null;
      }

      const prunedRoot = prune(state.root);
      if (!prunedRoot) return;
      state.root = prunedRoot;
      
      // Now split the target leaf with the source leaf
      const targetNode = findNode(state.root, targetLeafId);
      if (!targetNode || !isLeaf(targetNode)) return;
      
      state.root = updateNode(state.root, targetLeafId, (n) => {
        if (!isLeaf(n)) return n;
        const targetLeaf: LeafNode = { ...n };
        const split: SplitNode = {
          id: `split-${state.splitSeq}`,
          type: "split",
          orientation,
          sizes: [0.5, 0.5],
          children: [targetLeaf, sourceLeafData],
        };
        state.splitSeq += 1;
        return split;
      });
    },
  },
});

export const {
  hydrate,
  loadTree,
  setBreakpoint,
  selectLeaf,
  toggleNextOrientation,
  reset,
  splitSelected,
  splitLeafInDirection,
  setSplitSizes,
  resetSplit,
  flipSplit,
  toggleLeafHidden,
  clearOverrides,
  rearrangeLeaves,
  renameLeaf,
  describeLeaf,
  removeLeaf,
  moveLeafToSplit,
} = layoutSlice.actions;

export default layoutSlice.reducer;