"use client";

import type { BreakpointId, NodeModel, OverrideBreakpoint } from "@/store/layoutSlice";
import {
  BREAKPOINTS,
  breakpointInfo,
  countVisibleLeaves,
  isLeafHidden,
  leavesInOrder,
  previousBreakpoint,
  treeHasOverridesAt,
} from "@/lib/responsive";

interface BreakpointBarProps {
  root: NodeModel;
  active: BreakpointId;
  onChange: (breakpoint: BreakpointId) => void;
  onToggleLeaf: (leafId: string) => void;
  onClearOverrides: (breakpoint: OverrideBreakpoint) => void;
}

export default function BreakpointBar({
  root,
  active,
  onChange,
  onToggleLeaf,
  onClearOverrides,
}: BreakpointBarProps) {
  const activeInfo = breakpointInfo(active);
  const leaves = leavesInOrder(root);
  const visibleCount = countVisibleLeaves(root, active);
  const hasOverrides = active !== "base" && treeHasOverridesAt(root, active);
  const previous = previousBreakpoint(active);
  const previousLabel = previous ? breakpointInfo(previous).label : "Base";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Breakpoint"
          className="flex items-stretch overflow-x-auto border border-rule bg-board/60"
        >
          {BREAKPOINTS.map((bp) => {
            const selected = bp.id === active;
            const overridden = bp.id !== "base" && treeHasOverridesAt(root, bp.id);
            return (
              <button
                key={bp.id}
                id={`bp-tab-${bp.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onChange(bp.id)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  event.preventDefault();
                  const index = BREAKPOINTS.findIndex((item) => item.id === active);
                  const step = event.key === "ArrowRight" ? 1 : BREAKPOINTS.length - 1;
                  const next = BREAKPOINTS[(index + step) % BREAKPOINTS.length];
                  onChange(next.id);
                  document.getElementById(`bp-tab-${next.id}`)?.focus();
                }}
                title={
                  bp.minWidth === 0
                    ? "Base styles, all widths"
                    : `Overrides from ${bp.minWidth}px up`
                }
                className={`inline-flex shrink-0 items-center gap-1.5 border-r border-rule px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors duration-150 last:border-r-0 ${
                  selected ? "bg-signal text-signal-ink" : "text-mute hover:bg-board hover:text-ink"
                }`}
              >
                <span>{bp.label}</span>
                <span className={`tabular-nums ${selected ? "opacity-70" : "text-faint"}`}>
                  {bp.previewWidth}
                </span>
                {overridden ? (
                  <>
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${selected ? "bg-signal-ink" : "bg-signal"}`}
                    />
                    <span className="sr-only">has overrides</span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
            {active === "base"
              ? "Base · all widths"
              : `${activeInfo.label} · ≥${activeInfo.minWidth}px`}
          </span>
          {active !== "base" && hasOverrides ? (
            <button
              type="button"
              onClick={() => onClearOverrides(active)}
              className="inline-flex min-h-9 items-center border border-rule px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-mute transition-colors duration-150 hover:border-rule-2 hover:text-ink"
            >
              Clear {active} overrides
            </button>
          ) : null}
        </div>
      </div>

      {leaves.length > 1 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
            Panes at {active}:
          </span>
          {leaves.map((leaf) => {
            const hidden = isLeafHidden(leaf, active);
            const blocked = !hidden && visibleCount <= 1;
            return (
              <button
                key={leaf.id}
                type="button"
                disabled={blocked}
                aria-label={`${hidden ? "Show" : "Hide"} ${leaf.label} at ${active}`}
                title={
                  blocked
                    ? "At least one pane must stay visible"
                    : hidden
                      ? `Show ${leaf.label} at ${active}`
                      : `Hide ${leaf.label} at ${active}`
                }
                onClick={() => onToggleLeaf(leaf.id)}
                className={`inline-flex max-w-[12rem] items-center gap-1.5 border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
                  hidden
                    ? "border-rule text-faint line-through hover:border-rule-2 hover:text-mute"
                    : "border-rule-2 text-ink hover:border-signal hover:text-signal"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 ${hidden ? "ring-1 ring-rule-2" : "bg-signal"}`}
                />
                <span className="truncate">{leaf.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {active !== "base" ? (
        <p className="text-xs leading-relaxed text-faint">
          {hasOverrides
            ? `Editing ${active} overrides — values you do not change still inherit from ${previousLabel}.`
            : `No ${active} overrides yet — drag a divider, flip a split or hide a pane. Everything inherits from ${previousLabel}.`}
        </p>
      ) : null}
    </div>
  );
}
