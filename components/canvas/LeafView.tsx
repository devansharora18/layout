"use client";

import { useState, useRef } from "react";
import type { LeafNode, Orientation } from "@/store/layoutSlice";
import { MAX_DESCRIPTION_LENGTH } from "@/lib/layoutSpec";
import type React from "react";

export type Edge = "top" | "right" | "bottom" | "left";

/** Where a dragged pane would land: on one of another pane's edges (split it), or
 *  on the pane itself (`edge: null` — swap the two). */
export interface DropTarget {
  leafId: string;
  edge: Edge | null;
}

const SNAP_ZONES: { edge: Edge; box: string }[] = [
  { edge: "top", box: "absolute top-0 left-0 right-0 h-1/3" },
  { edge: "bottom", box: "absolute bottom-0 left-0 right-0 h-1/3" },
  { edge: "left", box: "absolute top-0 left-0 bottom-0 w-1/3" },
  { edge: "right", box: "absolute top-0 right-0 bottom-0 w-1/3" },
];

export default function LeafView({
  leaf,
  ratio,
  selected,
  isDragSource,
  dropTarget,
  onSelect,
  onRearrangePointerDown,
  onRearrangePointerMove,
  onRearrangePointerUp,
  onPaneKeyDown,
  onRename,
  onDescribe,
  onDelete,
  onSplit,
}: {
  leaf: LeafNode;
  /** This pane's share of its parent, shown as a measurement readout. */
  ratio: number;
  selected: boolean;
  isDragSource: boolean;
  dropTarget: DropTarget | null;
  onSelect: () => void;
  onRearrangePointerDown: (e: React.PointerEvent<HTMLElement>, leafId: string) => void;
  onRearrangePointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onRearrangePointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPaneKeyDown: (e: React.KeyboardEvent<HTMLElement>, leafId: string) => void;
  onRename?: (newLabel: string) => void;
  onDescribe?: (description: string) => void;
  onDelete?: () => void;
  onSplit?: (orientation: Orientation) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(leaf.label);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [descriptionValue, setDescriptionValue] = useState(leaf.description ?? "");
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  const activeEdge = dropTarget && dropTarget.leafId === leaf.id ? dropTarget.edge : null;
  const isSwapTarget = dropTarget?.leafId === leaf.id && dropTarget.edge === null;

  const handleStartEdit = () => {
    setIsEditing(true);
    setEditValue(leaf.label);
    // Focus input after render
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  };

  const handleSaveEdit = () => {
    const trimmedValue = editValue.trim();
    if (trimmedValue && trimmedValue !== leaf.label && onRename) {
      onRename(trimmedValue);
    }
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditValue(leaf.label);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelEdit();
    }
  };

  const handleStartDescription = () => {
    if (!onDescribe) return;
    setIsEditingDescription(true);
    setDescriptionValue(leaf.description ?? "");
    setTimeout(() => {
      const field = descriptionRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }, 0);
  };

  const handleSaveDescription = () => {
    const trimmed = descriptionValue.trim();
    if (trimmed !== (leaf.description ?? "")) {
      onDescribe?.(trimmed);
    }
    setIsEditingDescription(false);
  };

  const handleCancelDescription = () => {
    setIsEditingDescription(false);
    setDescriptionValue(leaf.description ?? "");
  };

  const handleDescriptionKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSaveDescription();
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleCancelDescription();
    }
  };

  return (
    <div
      data-leaf-id={leaf.id}
      tabIndex={0}
      aria-label={`${leaf.label} pane, ${Math.round(ratio * 100)} percent of its parent. Enter selects, arrow keys reorder.`}
      className={`relative flex h-full w-full flex-col border transition-colors duration-150 group outline-offset-[-2px] ${
        isDragSource
          ? "border-signal border-dashed bg-signal/5 opacity-40"
          : selected
            ? "border-signal bg-signal/10"
            : "border-rule bg-board/45 hover:bg-board"
      }`}
      onKeyDown={(e) => onPaneKeyDown(e, leaf.id)}
      onPointerDown={(e) => {
        // Only the pane's own controls own their pointer. The body is draggable —
        // the old HTML5 version excluded the whole .rename-area, which fills the
        // pane, so a rearrange could only ever start from the pane's border.
        if (e.pointerType === "touch") return;
        if ((e.target as HTMLElement).closest(".gutter-button, [data-grip], button, input, textarea")) return;
        onRearrangePointerDown(e, leaf.id);
      }}
      onPointerMove={onRearrangePointerMove}
      onPointerUp={onRearrangePointerUp}
      onPointerCancel={onRearrangePointerUp}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Centre drop: the two panes trade places. Not on the pane being dragged —
          dropping a pane on itself is a no-op, so it must not offer it. */}
      {isSwapTarget && !isDragSource ? (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center border-2 border-dashed border-signal bg-signal/10">
          <span className="border border-signal bg-signal px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-signal-ink">
            Swap
          </span>
        </div>
      ) : null}

      {/* Edge snap drop zones — where in the pane the dragged region would land */}
      {SNAP_ZONES.map((zone) =>
        activeEdge === zone.edge ? (
          <div
            key={zone.edge}
            className={`${zone.box} z-40 border-2 border-dashed border-signal bg-signal/10 pointer-events-none`}
          >
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="border border-signal bg-signal px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-signal-ink">
                Split here
              </span>
            </div>
          </div>
        ) : null
      )}

      {/* Gutters for splitting */}
      {onSplit &&
        [
          { key: "top", className: "absolute top-0 left-0 right-0 h-8", orientation: "col" as Orientation, title: "Split horizontally (stack)" },
          { key: "right", className: "absolute top-0 right-0 bottom-0 w-8", orientation: "row" as Orientation, title: "Split vertically (side-by-side)" },
          { key: "bottom", className: "absolute bottom-0 left-0 right-0 h-8", orientation: "col" as Orientation, title: "Split horizontally (stack)" },
          { key: "left", className: "absolute top-0 left-0 bottom-0 w-8", orientation: "row" as Orientation, title: "Split vertically (side-by-side)" },
        ].map((gutter) => (
          <div
            key={gutter.key}
            className={`pane-affordance ${gutter.className} z-10 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover:opacity-100`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="gutter-button inline-flex h-5 w-5 items-center justify-center border border-rule bg-sheet/90 text-mute transition-colors duration-150 hover:border-signal hover:text-signal"
              onClick={(e) => {
                e.stopPropagation();
                onSplit(gutter.orientation);
              }}
              title={gutter.title}
              aria-label={gutter.title}
            >
              <svg
                viewBox="0 0 12 12"
                className="h-2.5 w-2.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <path d="M6 1.5v9M1.5 6h9" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}

      {/* Grip — the one thing in the pane that can start a drag on a touch screen,
          because it opts out of the browser's scroll gesture. */}
      <button
        type="button"
        data-grip
        aria-label={`Drag ${leaf.label} to rearrange`}
        title="Drag to rearrange"
        className="absolute bottom-1.5 left-1.5 z-30 inline-flex h-5 w-5 cursor-grab touch-none items-center justify-center border border-rule bg-sheet/90 text-faint opacity-60 transition-all duration-150 hover:border-signal hover:text-signal hover:opacity-100 group-hover:opacity-100 active:cursor-grabbing"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onRearrangePointerDown(e, leaf.id);
        }}
        onPointerMove={onRearrangePointerMove}
        onPointerUp={onRearrangePointerUp}
        onPointerCancel={onRearrangePointerUp}
      >
        <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="currentColor" aria-hidden="true">
          <circle cx="4" cy="3" r="1" />
          <circle cx="8" cy="3" r="1" />
          <circle cx="4" cy="6" r="1" />
          <circle cx="8" cy="6" r="1" />
          <circle cx="4" cy="9" r="1" />
          <circle cx="8" cy="9" r="1" />
        </svg>
      </button>

      {/* Delete button — appears on hover, kept clear of the label and the gutters */}
      {onDelete && (
        <button
          type="button"
          className="pane-affordance absolute bottom-1.5 right-1.5 z-30 inline-flex h-5 w-5 items-center justify-center border border-rule bg-sheet/90 text-faint opacity-0 transition-all duration-150 hover:border-signal hover:text-signal group-hover:opacity-100"
          aria-label="Delete pane"
          title="Delete pane"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <svg
            viewBox="0 0 12 12"
            className="h-2.5 w-2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M3 3l6 6M9 3l-6 6" strokeLinecap="round" />
          </svg>
        </button>
      )}

      <div className="rename-area relative flex min-w-0 flex-1 flex-col items-start gap-1 overflow-hidden p-1.5 sm:p-3">
        <span className="relative flex w-full min-w-0 items-baseline gap-1.5 overflow-hidden">
          {/* The pane's identity colour, kept as a legend key rather than a slab fill */}
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 translate-y-px border border-rule-2"
            style={{ backgroundColor: leaf.color }}
          />

          {isEditing ? (
            <input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={handleSaveEdit}
              onKeyDown={handleKeyDown}
              className="z-20 min-w-[60px] max-w-[140px] select-text border border-signal bg-well px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink outline-none"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span
              className={`min-w-0 cursor-pointer truncate font-mono text-[10px] uppercase tracking-[0.12em] transition-colors duration-150 ${
                selected ? "text-signal" : "text-mute"
              }`}
              title="Click to rename"
              onClick={(e) => {
                e.stopPropagation();
                if (onRename) {
                  handleStartEdit();
                }
              }}
            >
              {leaf.label}
            </span>
          )}

          <span className="shrink-0 font-mono text-[10px] tabular-nums text-faint">
            {Math.round(ratio * 100)}%
          </span>
        </span>

        {onDescribe ? (
          isEditingDescription ? (
            <textarea
              ref={descriptionRef}
              aria-label={`Description for ${leaf.label}`}
              placeholder="What is this pane for?"
              rows={2}
              maxLength={MAX_DESCRIPTION_LENGTH}
              value={descriptionValue}
              onChange={(e) => setDescriptionValue(e.target.value)}
              onBlur={handleSaveDescription}
              onKeyDown={handleDescriptionKeyDown}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-full max-w-[240px] resize-none select-text border border-signal bg-well px-1.5 py-1 font-sans text-[11px] leading-snug text-ink outline-none placeholder:text-faint"
            />
          ) : leaf.description ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleStartDescription();
              }}
              title={`${leaf.description} · click to edit`}
              aria-label={`Edit description for ${leaf.label}`}
              className="line-clamp-2 w-full max-w-[260px] text-left font-sans text-[11px] leading-snug text-mute transition-colors duration-150 hover:text-ink"
            >
              {leaf.description}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleStartDescription();
              }}
              aria-label={`Add description for ${leaf.label}`}
              title="Describe what this pane is for"
              className="pane-affordance font-mono text-[10px] uppercase tracking-[0.12em] text-faint opacity-0 transition-all duration-150 hover:text-signal group-hover:opacity-100 group-focus-within:opacity-100"
            >
              + describe
            </button>
          )
        ) : null}
      </div>
    </div>
  );
}
