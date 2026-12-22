# Responsive Layout Builder

A web tool for building page layouts as a binary tree of flex splits — with mobile-first breakpoint overrides — then exporting JSX + Tailwind, HTML + CSS, a JSON spec or an LLM prompt. **Unlayout** is the reverse direction: drop a screenshot and recover the split tree from it.

https://github.com/user-attachments/assets/c8da0ab6-a0d2-4641-81ba-175b7bbf0998

## What It Can Do

- Interactive canvas with split panes (horizontal / vertical)
- Add a new pane by splitting the selected one
- Choose row or column orientation for the next split
- Resize panes by dragging the divider (live updates with proportional sizing)
- Double-click divider to reset split to 50/50
- Select panes (highlighted visually)
- Rearrange panes by dragging one pane onto another (swaps label, description and colour)
- Describe panes: give each pane a name and a short description of what it is for — both travel into the JSON spec and the LLM prompt
- Responsive breakpoints: preview **Base** (390), **sm** (640), **md** (768) and **lg** (1024); override split direction, ratios and pane visibility per breakpoint with a mobile-first cascade
- Delete a pane (parent collapses automatically, root is protected)
- Reset everything back to a single pane
- Real-time code generation:
  - JSX + Tailwind: flex markup with `flex-[ratio]` and `sm:` / `md:` / `lg:` prefixes for overrides
  - HTML + CSS: generated `layout-N` classes, a stylesheet and `@media (min-width: …)` rules
  - JSON spec and LLM prompt generated from the same tree, including descriptions (`REGIONS`) and responsive overrides
- Copy generated code with one click
- No account, no server: the tree and its overrides live in `localStorage`
- **Unlayout** (`/unlayout`): drop, paste or choose a screenshot, recover its layout tree deterministically, detect which screen size it is for (phone / tablet / desktop), and load it at that breakpoint for editing and export

## Responsive breakpoints

The builder designs one flex tree and layers mobile-first overrides on top:

| Tab | Applies from | Preview width |
|---|---|---|
| Base | 0 px (all widths) | 390 px |
| sm | 640 px | 640 px |
| md | 768 px | 768 px |
| lg | 1024 px | 1024 px |

- **Base** edits ratios and topology (split, delete, rearrange, rename, describe) globally — they apply at every width.
- On **sm / md / lg** you can override, per breakpoint:
  - **ratios** — drag or arrow-key a divider; the tab gets an orange dot when it has overrides.
  - **direction** — press the rotate handle on a divider to flip `row` ↔ `col`.
  - **visibility** — toggle any pane in the "Panes at …" strip; hidden panes collapse and the remaining sibling fills the space.
- Overrides **cascade upward**: `md` applies at `lg` too unless `lg` overrides it. Double-click a divider (or press Home) at an override breakpoint to clear that breakpoint's ratio so it inherits again; "Clear md overrides" removes every override at that breakpoint. Reset returns to Base.
- **Exports**
  - JSX + Tailwind stays one DOM tree with responsive prefixes: `md:flex-col`, `md:flex-[0.300]`, `hidden md:flex`. When every leaf in a subtree is hidden at a breakpoint, its slot is hidden too so the visible sibling fills the row/column.
  - HTML + CSS emits sequential `layout-N` classes, a `<style>` block with base rules, and `@media (min-width: 640px / 768px / 1024px)` blocks only for breakpoints where values actually change.
  - JSON spec carries `responsive.sm | md | lg` blocks (`ratio` on children, `direction` on splits, `hidden` on leaves; base `hidden` on leaves) and round-trips through `fromSpec`.
  - The LLM prompt adds breakpoint reading rules and Tailwind prefix instructions only when the tree has overrides.
- **Limits:** topology stays global — there is no separate split tree per breakpoint. Hiding a pane is refused when it would leave no visible pane at that breakpoint. Ratios stay clamped to 0.1–0.9.

## Unlayout — screenshot to layout tree

Open `/unlayout`.

1. Drop a PNG, JPEG or WebP screenshot (up to 10 MB), paste one, choose a file, or press **Try the sample**.
2. Unlayout samples the page background from the image's outer border, then scans rows and columns for flat, full-span bands of that background colour. Each band is a gutter: the region is cut at the gutter centre and both children get their exact pixel ratio. It recurses on both halves (a guillotine partition).
3. It estimates the screenshot's viewport from its pixel dimensions and device-pixel-ratio clues (e.g. 1440×900 → desktop · lg, 768×1024 → tablet · md, 390×844 → phone · base). The recovered tree loads into the same editable canvas as `/home` at that breakpoint: a non-base capture keeps its captured directions and ratios at that breakpoint and wider, while Base starts as a stacked fallback (every split becomes a column) so the export is responsive before any edits. Drag dividers, split panes, describe panes, add breakpoint overrides — the JSX + Tailwind, HTML + CSS, JSON spec and LLM prompt outputs update live. The recovered tree is also saved as the builder layout.

The core is pure (`lib/unlayout.ts`): no DOM, no model, no network.

| Rule | Value |
|---|---|
| Analysis resolution | longest side ≤ 640 px |
| Flatness tolerance | 8 per channel, within a line and across a gutter band |
| Background tolerance | 4 per channel from a border colour candidate |
| Border candidates | top 2 colours on the 2 px outer ring (6 bits/channel, ≥ 3% share) |
| Gutter width | 4 px … 12% of the region axis |
| Minimum pane | 4% of the region axis (min 8 px) on each side |
| Pane / depth cap | 16 panes, depth 8; deepest splits collapse first |
| Ratio output | clamped to the builder's 0.1–0.9, rounded to 3 decimals |

Known limits:

- Only guillotine layouts recover fully: regions separated by full-span flat gutters. Gradients, textures, overlapping or full-bleed layouts recover fewer panes. The UI reports a single pane or the 16-pane cap when it happens.
- No OCR or semantic naming yet: panes are `Pane 1` … `Pane N` in reading order.
- Images are decoded and analysed in the browser tab; nothing is uploaded. Minimum 16 × 16 px.
- Viewport detection is a best-effort heuristic (aspect ratio, portrait tablet 2×, tall/sideways phone DPR); unusual crops or ultra-wide windows can land in a neighbouring breakpoint. The detected breakpoint is shown in the result — switch tabs to edit any width.
- Only one screenshot's layout is recovered: the other breakpoints start from the stacked Base fallback, not from a design.

## How It Works

- State tree (`store/layoutSlice.ts`): a binary tree of leaf and split nodes.
  - `SplitNode`: `orientation` (`row` | `col`), `sizes: [a, b]` (ratios, clamped 0.1–0.9), optional `responsive` overrides (`sm` / `md` / `lg`: `orientation`, `sizes`).
  - `LeafNode`: label, optional description (max 200 chars), optional base `hidden`, responsive visibility overrides, colour (visuals only).
- Actions: split, resize/reset per breakpoint, flip direction, toggle pane visibility, clear breakpoint overrides, rearrange, rename, describe, delete, reset, hydrate, `loadTree` (used by Unlayout; can select the detected breakpoint), `setBreakpoint` (active preview tab).
- Responsive helpers (`lib/responsive.ts`): breakpoint metadata and cascade resolution (`effectiveOrientation`, `effectiveSizes`, `isLeafHidden`, `isSubtreeVisible`, override detection), plus `inferScreenshotBreakpoint` (dimensions → CSS-width bucket + form factor) and `applyRecoveredBreakpoint` (places a recovered capture at its breakpoint with a stacked Base fallback).
- Canvas rendering: recursive `SplitView` and `LeafView`; pointer and keyboard resizing, drag-to-swap or split-on-edge, flip handle on each divider, `BreakpointBar` with preview tabs and the pane visibility strip.
- Code output: `lib/codegen.ts` holds pure JSX + Tailwind and HTML + CSS generators (tested against exact output); `components/codeOutput/CodeOutput.tsx` renders them with syntax highlighting and copy. `lib/layoutSpec.ts` serialises the JSON spec, diagram, ratio table and LLM prompt (descriptions → `description` / `REGIONS`; overrides → `responsive` + breakpoint rules), documents the schema (`toSchemaDoc`) and parses specs back (`fromSpec`).
- Unlayout core: `lib/unlayout.ts` (flat-band projection + guillotine recursion + builder-tree conversion), `lib/unlayoutImage.ts` (validate/decode/downscale to ≤ 640 px), `lib/unlayoutSample.ts` (draws the synthetic sample in canvas), `components/unlayout/*` (dropzone, recovered preview overlay, workbench), `app/unlayout/page.tsx`.
- Persistence: a store middleware writes the layout state (including breakpoint overrides) to `localStorage` on every action, so a recovered Unlayout tree is also the saved builder layout.

## Running Locally

```bash
npm install
npm run dev
# landing:  http://localhost:3000
# builder:  http://localhost:3000/home
# unlayout: http://localhost:3000/unlayout
```

Checks:

```bash
npm test            # Vitest unit tests (unlayout, responsive, layoutSpec, codegen, store)
npm run lint
npx tsc --noEmit
npm run build       # stop the dev server first: both write .next
```

## Project Structure

```
app/                    routes: / (landing), /home (builder), /unlayout
components/canvas/      Canvas, SplitView, LeafView, BreakpointBar
components/codeOutput/  generated code tabs + copy + highlighting
components/unlayout/    UnlayoutDropzone, RecoveredPreview, UnlayoutWorkbench
components/ui/          Navigation, Button, Badge, Card, Toast, sheet atoms
lib/                    layoutSpec.ts, responsive.ts, codegen.ts, unlayout*.ts, miniTree.ts
store/                  Redux store + layoutSlice
docs/                   RECON.md, PLAN.md, DECISIONS.md, TODO.md
```

## Roadmap

- [ ] Undo / Redo history (e.g., last 50 actions)
- [ ] Per-breakpoint topology (splitting/deleting panes differently at each breakpoint; currently direction, ratios and visibility)
- [ ] Unlayout: URL / bookmarklet capture (DOM bounding boxes → the same tree)
- [ ] Unlayout: gradient- and texture-tolerant gutter detection
- [ ] Unlayout: semantic pane labels

## Contributing

Contributions welcome! Please fork the repo and submit a PR.

Proposed flow:
1. Open an issue describing the enhancement.
2. Discuss and refine the approach.
3. Submit PR with clear before/after notes + screenshots.

---

### Quick Start (TL;DR)
```bash
npm i
npm run dev
open http://localhost:3000/home
open http://localhost:3000/unlayout
```
