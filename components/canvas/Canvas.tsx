"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  type BreakpointId,
  type OverrideBreakpoint,
  type SplitNode,
  type Orientation,
  isLeaf,
  hydrate as hydrateAction,
  readPersistedLayout,
  selectLeaf as selectLeafAction,
  reset as resetAction,
  setBreakpoint as setBreakpointAction,
  splitLeafInDirection as splitLeafInDirectionAction,
  setSplitSizes as setSplitSizesAction,
  resetSplit as resetSplitAction,
  flipSplit as flipSplitAction,
  toggleLeafHidden as toggleLeafHiddenAction,
  clearOverrides as clearOverridesAction,
  rearrangeLeaves as rearrangeLeavesAction,
  renameLeaf as renameLeafAction,
  describeLeaf as describeLeafAction,
  removeLeaf as removeLeafAction,
  moveLeafToSplit as moveLeafToSplitAction,
} from "@/store/layoutSlice";
import type { RootState } from "@/store";
import { MAX_SIZE, MIN_SIZE } from "@/lib/layoutSpec";
import {
  breakpointInfo,
  countVisibleLeaves,
  effectiveOrientation,
  effectiveSizes,
  isLeafHidden,
  leavesInOrder,
} from "@/lib/responsive";
import BreakpointBar from "./BreakpointBar";
import SplitView from "./SplitView";
import LeafView, { type DropTarget, type Edge } from "./LeafView";

/** How close to a pane's edge the pointer must be for a split rather than a swap. */
const EDGE_THRESHOLD = 60;

type DragState =
  | {
      kind: "resize";
      splitId: string;
      pointerId: number;
      breakpoint: BreakpointId;
      axis: "x" | "y";
      containerSize: number; // width or height depending on axis
      startPos: number; // clientX or clientY
      startSizes: [number, number];
    }
  | {
      kind: "rearrange";
      sourceLeafId: string;
      pointerId: number;
      originX: number;
      originY: number;
      /** px of travel before the drag activates, so a plain click still selects. */
      threshold: number;
      active: boolean;
      over: DropTarget | null;
    };

export default function Canvas() {
  const dispatch = useDispatch();
  const root = useSelector((s: RootState) => s.layout.root);
  const selectedLeafId = useSelector((s: RootState) => s.layout.selectedLeafId);
  const breakpoint = useSelector((s: RootState) => s.layout.activeBreakpoint);

  // drag state (resize or rearrange)
  const [drag, setDrag] = useState<DragState | null>(null);

  // Apply the saved tree after mount. The store deliberately starts from the
  // default so the server output and the first client render agree; reading
  // localStorage during render is what caused the hydration mismatch.
  useEffect(() => {
    const saved = readPersistedLayout();
    if (saved) dispatch(hydrateAction(saved));
  }, [dispatch]);

  // Refs to find sizes during resize
  const splitRefs = useRef(new Map<string, HTMLDivElement | null>());

  // Split a leaf in a specific direction
  const handleSplit = useCallback((leafId: string, orientation: Orientation) => {
    dispatch(splitLeafInDirectionAction({ leafId, orientation }));
  }, [dispatch]);

  const changeBreakpoint = useCallback(
    (next: BreakpointId) => {
      setDrag(null);
      dispatch(setBreakpointAction(next));
    },
    [dispatch]
  );

  const resizeSplit = useCallback(
    (splitId: string, sizes: [number, number]) => {
      dispatch(setSplitSizesAction({ splitId, sizes, breakpoint }));
    },
    [dispatch, breakpoint]
  );

  const resetSplit = useCallback(
    (splitId: string) => {
      dispatch(resetSplitAction({ splitId, breakpoint }));
    },
    [dispatch, breakpoint]
  );

  const flipSplit = useCallback(
    (splitId: string) => {
      dispatch(flipSplitAction({ splitId, breakpoint }));
    },
    [dispatch, breakpoint]
  );

  const toggleLeafHidden = useCallback(
    (leafId: string) => {
      dispatch(toggleLeafHiddenAction({ leafId, breakpoint }));
    },
    [dispatch, breakpoint]
  );

  const clearOverrides = useCallback(
    (target: OverrideBreakpoint) => {
      dispatch(clearOverridesAction({ breakpoint: target }));
    },
    [dispatch]
  );

  // Reset layout (the reducer also returns the active breakpoint to base)
  const reset = useCallback(() => {
    dispatch(resetAction());
    setDrag(null);
  }, [dispatch]);

  // Handle resizing via the gutters. Pointer events (not mouse) so a finger works
  // too: the gutter captures the pointer, so move/up keep arriving even when the
  // finger or cursor leaves the 10px handle.
  const onGutterPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, split: SplitNode) => {
      if (e.button !== 0) return;
      const container = splitRefs.current.get(split.id);
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const axis = effectiveOrientation(split, breakpoint) === "row" ? "x" : "y";
      setDrag({
        kind: "resize",
        splitId: split.id,
        pointerId: e.pointerId,
        breakpoint,
        axis,
        containerSize: axis === "x" ? rect.width : rect.height,
        startPos: axis === "x" ? e.clientX : e.clientY,
        startSizes: [...effectiveSizes(split, breakpoint)] as [number, number],
      });
    },
    [breakpoint]
  );

  const onGutterPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!drag || drag.kind !== "resize" || e.pointerId !== drag.pointerId) return;
      const { splitId, breakpoint: target, axis, containerSize, startPos, startSizes } = drag;
      const pos = axis === "x" ? e.clientX : e.clientY;
      const deltaFrac = containerSize > 0 ? (pos - startPos) / containerSize : 0;
      const a = Math.max(MIN_SIZE, Math.min(MAX_SIZE, startSizes[0] + deltaFrac));
      dispatch(setSplitSizesAction({ splitId, sizes: [a, 1 - a], breakpoint: target }));
    },
    [dispatch, drag]
  );

  const onGutterPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!drag || drag.kind !== "resize" || e.pointerId !== drag.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDrag(null);
    },
    [drag]
  );

  // While a resize is in flight: no text selection anywhere, and the cursor stays a
  // resize cursor even if the pointer strays off the 10px handle.
  useEffect(() => {
    if (!drag || drag.kind !== "resize") return;
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = drag.axis === "x" ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
    };
  }, [drag]);

  /* Resolve the pane under the pointer and where in it the drop would land. Hit
     testing is ours to do now — HTML5 drag-and-drop used to report the drop target
     for free, but it also made reordering impossible on a touch screen. */
  const findDropTarget = useCallback((x: number, y: number): DropTarget | null => {
    const host = document.elementFromPoint(x, y)?.closest("[data-leaf-id]") as HTMLElement | null;
    const leafId = host?.dataset.leafId;
    if (!host || !leafId) return null;

    const rect = host.getBoundingClientRect();
    const distance: Record<Edge, number> = {
      top: y - rect.top,
      bottom: rect.bottom - y,
      left: x - rect.left,
      right: rect.right - x,
    };
    const nearest = (Object.keys(distance) as Edge[]).reduce((a, b) =>
      distance[a] <= distance[b] ? a : b
    );

    return { leafId, edge: distance[nearest] < EDGE_THRESHOLD ? nearest : null };
  }, []);

  const onRearrangePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, leafId: string) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({
        kind: "rearrange",
        sourceLeafId: leafId,
        pointerId: e.pointerId,
        originX: e.clientX,
        originY: e.clientY,
        // The grip is already an explicit drag affordance, so it commits at once;
        // dragging a pane body waits a few pixels to leave click-to-select intact.
        threshold: (e.target as HTMLElement).closest("[data-grip]") ? 0 : 6,
        active: false,
        over: null,
      });
    },
    []
  );

  const onRearrangePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!drag || drag.kind !== "rearrange" || e.pointerId !== drag.pointerId) return;
      const travelled = Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY);
      if (!drag.active && travelled < drag.threshold) return;
      setDrag({ ...drag, active: true, over: findDropTarget(e.clientX, e.clientY) });
    },
    [drag, findDropTarget]
  );

  const onRearrangePointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!drag || drag.kind !== "rearrange" || e.pointerId !== drag.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const { active, over, sourceLeafId } = drag;
      setDrag(null);
      if (!active || !over || over.leafId === sourceLeafId) return;

      if (over.edge) {
        // Dropped near an edge: split that pane, dragging the source in beside it.
        const orientation: Orientation = over.edge === "left" || over.edge === "right" ? "row" : "col";
        dispatch(
          moveLeafToSplitAction({ sourceLeafId, targetLeafId: over.leafId, orientation })
        );
      } else {
        // Dropped on the body: swap the two panes' labels, descriptions and colours.
        dispatch(rearrangeLeavesAction({ a: sourceLeafId, b: over.leafId }));
      }
    },
    [dispatch, drag]
  );

  // Keyboard equivalent of the centre drop: Enter selects, ← / → trade places with
  // the neighbouring visible pane. HTML5 drag-and-drop had no keyboard path at all.
  const onPaneKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, leafId: string) => {
      // Only when the pane itself holds focus — its controls (rename, description,
      // buttons) keep their own keys.
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        dispatch(selectLeafAction(leafId));
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const order = leavesInOrder(root)
        .filter((leaf) => !isLeafHidden(leaf, breakpoint))
        .map((leaf) => leaf.id);
      const index = order.indexOf(leafId);
      const neighbour = order[index + (e.key === "ArrowLeft" ? -1 : 1)];
      if (index < 0 || !neighbour) return;
      dispatch(rearrangeLeavesAction({ a: leafId, b: neighbour }));
    },
    [dispatch, root, breakpoint]
  );

  const preview = breakpointInfo(breakpoint);
  const visibleCount = countVisibleLeaves(root, breakpoint);

  // Render
  return (
    <div className="flex w-full max-w-5xl flex-col gap-3">
      <BreakpointBar
        root={root}
        active={breakpoint}
        onChange={changeBreakpoint}
        onToggleLeaf={toggleLeafHidden}
        onClearOverrides={clearOverrides}
      />

      <div
        className="relative mx-auto h-[72vh] min-h-[340px] w-full select-none overflow-hidden border border-rule bg-well"
        style={{ maxWidth: preview.previewWidth }}
      >
        {/* Reset — top-right, clear of the pane labels at top-left */}
        <button
          className="absolute right-2 top-2 z-50 inline-flex items-center gap-1.5 border border-rule bg-sheet/90 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-mute backdrop-blur-sm transition-colors duration-150 hover:border-rule-2 hover:text-ink"
          onClick={reset}
          title="Reset layout"
          aria-label="Reset layout"
        >
          <svg
            viewBox="0 0 12 12"
            className="h-2.5 w-2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M10.2 6a4.2 4.2 0 1 1-1.4-3.1" strokeLinecap="round" />
            <path d="M10.4 1.4v2.6H7.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Reset
        </button>

        {visibleCount === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-center">
            <p className="max-w-[36ch] text-sm leading-relaxed text-mute">
              Every pane is hidden at {breakpoint}. Show one from the pane strip above.
            </p>
          </div>
        ) : isLeaf(root) ? (
          <LeafView
            leaf={root}
            ratio={1}
            selected={selectedLeafId === root.id}
            isDragSource={drag?.kind === "rearrange" && drag.sourceLeafId === root.id}
            dropTarget={drag?.kind === "rearrange" ? drag.over : null}
            onSelect={() => dispatch(selectLeafAction(root.id))}
            onRearrangePointerDown={onRearrangePointerDown}
            onRearrangePointerMove={onRearrangePointerMove}
            onRearrangePointerUp={onRearrangePointerUp}
            onPaneKeyDown={onPaneKeyDown}
            onRename={(newLabel) => dispatch(renameLeafAction({ leafId: root.id, newLabel }))}
            onDescribe={(description) =>
              dispatch(describeLeafAction({ leafId: root.id, description }))
            }
            onDelete={() => dispatch(removeLeafAction({ leafId: root.id }))}
            onSplit={(orientation) => handleSplit(root.id, orientation)}
          />
        ) : (
          <SplitView
            split={root as SplitNode}
            breakpoint={breakpoint}
            selectedLeafId={selectedLeafId}
            onSelectLeaf={(id) => dispatch(selectLeafAction(id))}
            onGutterPointerDown={onGutterPointerDown}
            onGutterPointerMove={onGutterPointerMove}
            onGutterPointerUp={onGutterPointerUp}
            splitRefs={splitRefs}
            onRearrangePointerDown={onRearrangePointerDown}
            onRearrangePointerMove={onRearrangePointerMove}
            onRearrangePointerUp={onRearrangePointerUp}
            onPaneKeyDown={onPaneKeyDown}
            dragSourceId={drag?.kind === "rearrange" ? drag.sourceLeafId : null}
            dropTarget={drag?.kind === "rearrange" ? drag.over : null}
            onResetSplit={resetSplit}
            onResizeSplit={resizeSplit}
            onFlipSplit={flipSplit}
            onRenameLeaf={(leafId, newLabel) => dispatch(renameLeafAction({ leafId, newLabel }))}
            onDescribeLeaf={(leafId, description) =>
              dispatch(describeLeafAction({ leafId, description }))
            }
            onDeleteLeaf={(leafId) => dispatch(removeLeafAction({ leafId }))}
            onSplitLeaf={handleSplit}
          />
        )}
      </div>
    </div>
  );
}
