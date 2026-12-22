"use client";

import type React from "react";
import {
  isLeaf,
  type BreakpointId,
  type SplitNode,
  type NodeModel,
  type Orientation,
} from "@/store/layoutSlice";
import { MAX_SIZE, MIN_SIZE } from "@/lib/layoutSpec";
import { effectiveOrientation, effectiveSizes, isSubtreeVisible } from "@/lib/responsive";
import LeafView, { type DropTarget } from "./LeafView";

/** Arrow-key step for the focused divider, matching the landing page's 2%. */
const NUDGE = 0.02;

interface SplitViewProps {
  split: SplitNode;
  breakpoint: BreakpointId;
  selectedLeafId: string | null;
  /** Pane currently being dragged, if any. */
  dragSourceId: string | null;
  /** Where that drag would land. */
  dropTarget: DropTarget | null;
  onSelectLeaf: (id: string) => void;
  onGutterPointerDown: (e: React.PointerEvent<HTMLDivElement>, split: SplitNode) => void;
  onGutterPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onGutterPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeSplit: (splitId: string, sizes: [number, number]) => void;
  onFlipSplit: (splitId: string) => void;
  splitRefs: React.RefObject<Map<string, HTMLDivElement | null>>;
  onRearrangePointerDown: (e: React.PointerEvent<HTMLElement>, leafId: string) => void;
  onRearrangePointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onRearrangePointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPaneKeyDown: (e: React.KeyboardEvent<HTMLElement>, leafId: string) => void;
  onResetSplit: (splitId: string) => void;
  onRenameLeaf: (leafId: string, newLabel: string) => void;
  onDescribeLeaf: (leafId: string, description: string) => void;
  onDeleteLeaf: (leafId: string) => void;
  onSplitLeaf: (leafId: string, orientation: Orientation) => void;
}

function flipLabel(nextOrientation: Orientation, breakpoint: BreakpointId): string {
  const dir = nextOrientation === "row" ? "row" : "column";
  return breakpoint === "base" ? `Flip split to ${dir}` : `Flip split to ${dir} at ${breakpoint}`;
}

export default function SplitView(props: SplitViewProps) {
  const { split, breakpoint } = props;
  const first = split.children[0];
  const second = split.children[1];
  const firstVisible = isSubtreeVisible(first, breakpoint);
  const secondVisible = isSubtreeVisible(second, breakpoint);

  if (!firstVisible && !secondVisible) return null;

  // A hidden sibling collapses; the visible child takes the whole split.
  if (!firstVisible || !secondVisible) {
    const only = firstVisible ? first : second;
    return (
      <div
        ref={(el) => {
          props.splitRefs.current.set(split.id, el);
        }}
        className="w-full h-full flex"
      >
        <div className="relative w-full h-full">
          <RenderNode {...props} node={only} ratio={1} />
        </div>
      </div>
    );
  }

  const direction = effectiveOrientation(split, breakpoint);
  const sizes = effectiveSizes(split, breakpoint);
  const isRow = direction === "row";
  const dirClass = isRow ? "flex-row" : "flex-col";
  const gutterSize = 10; // px wider handle for easier grabbing
  const axisCursor = isRow ? "col-resize" : "row-resize";
  const half = gutterSize / 2;
  const nextOrientation: Orientation = isRow ? "col" : "row";
  const resetHint =
    breakpoint === "base" ? "double-click for 50/50" : `double-click to inherit ${breakpoint}`;

  return (
    <div
      ref={(el) => {
        props.splitRefs.current.set(split.id, el);
      }}
      className={`relative w-full h-full flex ${dirClass}`}
    >
      {/* Child 1 */}
      <div
        className="relative flex-shrink-0"
        style={{
          flexBasis: `calc(${sizes[0] * 100}% - ${half}px)`,
        }}
      >
        <RenderNode {...props} node={first} ratio={sizes[0]} />
      </div>

      {/* Gutter — a 10px hit area carrying a single hairline, same as the landing page.
          Focusable and arrow-key resizable, so the layout is reachable without a mouse. */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation={isRow ? "vertical" : "horizontal"}
        aria-label={
          breakpoint === "base"
            ? "Resize panes"
            : `Resize panes at ${breakpoint} (override)`
        }
        aria-valuenow={Math.round(sizes[0] * 100)}
        aria-valuemin={Math.round(MIN_SIZE * 100)}
        aria-valuemax={Math.round(MAX_SIZE * 100)}
        title={`Drag to resize · ${resetHint}`}
        className="group relative flex flex-shrink-0 select-none items-center justify-center"
        style={{
          width: isRow ? gutterSize : "100%",
          height: isRow ? "100%" : gutterSize,
          cursor: axisCursor,
          userSelect: "none",
          touchAction: "none",
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          // preventDefault stops the native text-selection drag, which Chrome turns
          // into a pointercancel as soon as the pointer moves. It also suppresses the
          // default focus, so focus explicitly — the divider must stay arrow-resizable
          // after a click.
          e.preventDefault();
          e.currentTarget.focus();
          // Capture so move/up keep coming to the handle once the drag leaves it —
          // and so this works for touch, not just the mouse.
          e.currentTarget.setPointerCapture(e.pointerId);
          props.onGutterPointerDown(e, split);
        }}
        onPointerMove={(e) => props.onGutterPointerMove(e)}
        onPointerUp={(e) => props.onGutterPointerUp(e)}
        onPointerCancel={(e) => props.onGutterPointerUp(e)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          props.onResetSplit(split.id);
        }}
        onKeyDown={(e) => {
          const back = isRow ? "ArrowLeft" : "ArrowUp";
          const forward = isRow ? "ArrowRight" : "ArrowDown";
          const current = sizes[0];
          if (e.key === back || e.key === forward) {
            e.preventDefault();
            const next = Math.min(
              MAX_SIZE,
              Math.max(MIN_SIZE, current + (e.key === forward ? NUDGE : -NUDGE))
            );
            props.onResizeSplit(split.id, [next, 1 - next]);
          } else if (e.key === "Home") {
            e.preventDefault();
            props.onResetSplit(split.id);
          }
        }}
      >
        <span
          aria-hidden="true"
          className={`bg-rule-2 transition-colors duration-150 group-hover:bg-signal group-focus-visible:bg-signal ${
            isRow ? "h-full w-px" : "h-px w-full"
          }`}
        />
      </div>

      {/* Child 2 */}
      <div
        className="relative flex-shrink-0"
        style={{
          flexBasis: `calc(${sizes[1] * 100}% - ${half}px)`,
        }}
      >
        <RenderNode {...props} node={second} ratio={sizes[1]} />
      </div>

      {/* Flip direction (row ↔ col) at the active breakpoint, centred on the gutter. */}
      <button
        type="button"
        aria-label={flipLabel(nextOrientation, breakpoint)}
        title={flipLabel(nextOrientation, breakpoint)}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          props.onFlipSplit(split.id);
        }}
        className="absolute z-30 inline-flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-rule bg-sheet/90 text-mute opacity-70 transition-all duration-150 hover:border-signal hover:text-signal hover:opacity-100 focus-visible:opacity-100"
        style={
          isRow
            ? { left: `${sizes[0] * 100}%`, top: "50%" }
            : { left: "50%", top: `${sizes[0] * 100}%` }
        }
      >
        <svg
          viewBox="0 0 12 12"
          className="h-2.5 w-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M9.6 5.2A3.8 3.8 0 1 0 8.3 8.9" strokeLinecap="round" />
          <path d="M9.6 2.2v3h-3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}

function RenderNode({ node, ratio, ...rest }: SplitViewProps & { node: NodeModel; ratio: number }) {
  if (isLeaf(node)) {
    return (
      <LeafView
        leaf={node}
        ratio={ratio}
        selected={rest.selectedLeafId === node.id}
        isDragSource={rest.dragSourceId === node.id}
        dropTarget={rest.dropTarget}
        onSelect={() => rest.onSelectLeaf(node.id)}
        onRearrangePointerDown={rest.onRearrangePointerDown}
        onRearrangePointerMove={rest.onRearrangePointerMove}
        onRearrangePointerUp={rest.onRearrangePointerUp}
        onPaneKeyDown={rest.onPaneKeyDown}
        onRename={(newLabel) => rest.onRenameLeaf(node.id, newLabel)}
        onDescribe={(description) => rest.onDescribeLeaf(node.id, description)}
        onDelete={() => rest.onDeleteLeaf(node.id)}
        onSplit={(orientation) => rest.onSplitLeaf(node.id, orientation)}
      />
    );
  }

  return <SplitView {...rest} split={node} />;
}
