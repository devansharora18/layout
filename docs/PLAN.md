# Plan — Unlayout spike

## Constants (fixed now)

| Name | Value |
|---|---|
| `ANALYSIS_MAX_SIDE` | `640` px (longest side of the analysis image; smaller images are not upscaled) |
| `FLAT_TOLERANCE` | `8` max per-channel spread for a line to count as flat / one band |
| `BG_TOLERANCE` | `4` max per-channel distance between a flat band and a border colour |
| `BG_BORDER_WIDTH` | `2` px outer ring sample |
| `BG_BORDER_TOP_COLORS` | `2` dominant border colours, 6 bits/channel buckets, min `3%` of opaque border pixels |
| `MIN_GUTTER` | `4` analysis px |
| `MAX_GUTTER_FRAC` | `0.12` of the region along the cut axis (at least `MIN_GUTTER`) |
| `MIN_PANE_FRAC` | `0.04` of the region along the cut axis, absolute min `8` px |
| `MAX_PANES` | `16` leaves |
| `MAX_DEPTH` | `8` split levels below the root |
| `ALPHA_BACKGROUND` | alpha `< 32` counts as transparent |
| `MIN_IMAGE_SIDE` | `16` px (reject smaller) |
| `MAX_FILE_BYTES` | `10 * 1024 * 1024` (10 MB) |
| accepted MIME | `image/png`, `image/jpeg`, `image/webp` |
| ratio clamp | `MIN_SIZE = 0.1`, `MAX_SIZE = 0.9` from `lib/layoutSpec.ts`, rounded to 3 decimals, siblings sum to 1 |
| pane labels | `Pane 1` … `Pane N` in reading order (first child before second) |
| pane colours | builder palette (`#fafafa`, `#d4d4d4`, `#a3a3a3`, `#737373`, `#525252`, `#e5e5e5`, `#404040`), cycled by pane index |
| ids | `leaf-1..N`, `split-1..M`; `idSeq = leafCount + 1`, `splitSeq = splitCount + 1` |

## Algorithm specification (`lib/unlayout.ts`)

1. **Background candidates**
   - Walk the outer 2 px ring of opaque pixels (`alpha >= 32`).
   - Quantize to 6 bits/channel buckets; keep the top 2 buckets with count
     ≥ 3% of opaque border pixels; candidate colour = mean RGB of the bucket.
   - A flat band is background only if its mean colour is within
     `BG_TOLERANCE` (4) per channel of a candidate, or it is transparent.
2. **Flat-run projection** (`rect = {x, y, w, h}`, half-open bounds)
   - For `orientation: "row"` (vertical cut), scan columns: a column is flat
     when all its opaque pixels have channel spread ≤ 8 (no transparent/opaque
     mix); its colour is the column mean.
   - Consecutive flat columns whose mean colour stays within 8 of the run's
     anchor colour merge into one run. Same over rows for `"col"`.
3. **Qualification** — a run is a gutter when:
   - length ≥ `MIN_GUTTER` (4) and ≤ `max(4, round(axisLength * 0.12))`;
   - distance from each region edge to the run ≥
     `minPane = max(8, round(axisLength * 0.04))` (edge runs are outer padding,
     not panes);
   - its colour matches a background candidate (or is transparent).
   - Best run per orientation: longest; ties → centre closest to region
     centre; remaining ties → earliest start.
4. **Cut choice** — orientation with the larger best run length; tie → cut
   ratio closer to 0.5; remaining tie → `"row"`. Cut at the rounded run
   centre; first child = `[start, cut)`, second = `[cut, end)`. Recurse with
   `depth + 1` until no qualifying run or `depth >= MAX_DEPTH`.
5. **Pane cap** — while leaf count > `MAX_PANES`, replace the deepest split
   (post-order, last) with a pane covering its rect; set `hitPaneLimit = true`.
6. **Finalise** — assign pane indices in reading order, collect gutter lines:
   - `row` split → `{ orientation: "row", at: cut, start: splitRect.y, end: splitRect.y + h }`
   - `col` split → `{ orientation: "col", at: cut, start: splitRect.x, end: splitRect.x + w }`
   - `RecoveredLayout = { root, width, height, panes, splits, depth, gutters, hitPaneLimit }`.
7. **Convert to builder tree** — `toLayoutTree(recovered)`:
   - pane → `{ id: "leaf-i", type: "leaf", label: "Pane i", color }`
   - split → `{ id: "split-i", type: "split", orientation, sizes: [a, 1-a], children }`
   - `a = clamp(round(ratio, 3), 0.1, 0.9)`, `b = round(1 - a, 3)`.
   - returns `{ root, leafCount, splitCount, idSeq, splitSeq }`.

## Steps

1. Test runner: add `vitest` dev dependency, `vitest.config.ts` alias `@` → root,
   `"test": "vitest run"` script. Commit.
2. Core `lib/unlayout.ts` implementation (types, candidates, slicer, pane cap,
   labels/gutters, `toLayoutTree`). Commit.
3. Unit tests `lib/unlayout.test.ts` (blank, columns, rows, nested, edge
   padding, noise tolerance, min gutter, transparent background, pane cap,
   determinism, conversion/clamping/ids/labels). Commit.
4. Store: add `loadTree` reducer + export builder palette; tests
   `store/layoutSlice.test.ts` (loads tree, selects first leaf, counters so a
   following split gets a unique id; ignores nothing/invalid not applicable).
   Commit.
5. Browser image helpers: `lib/unlayoutImage.ts` (validate file: type, empty,
   10 MB; decode via `createImageBitmap` + canvas to ≤640 px; min 16 px;
   user-facing errors) + `lib/unlayoutSample.ts` (draws a 1440×900 mock
   dashboard, returns PNG Blob). Commit.
6. UI components:
   - `components/unlayout/UnlayoutDropzone.tsx` (file input/label, drag over,
     drop, click, paste hint, "Try the sample" button; states idle/analyzing;
     error region rendered by workbench).
   - `components/unlayout/RecoveredPreview.tsx` (source image with overlay
     gutter lines in `signal`, caption, stats list: panes / splits / depth /
     source dims, `toDiagram` tree, single-pane and pane-limit notices).
   - `components/unlayout/UnlayoutWorkbench.tsx` (orchestrates validate →
     decode → recover → `loadTree`; request-id guard against stale async;
     preview URL lifecycle; window paste listener; renders Canvas +
     CodeOutput only after recovery; "Open in builder" link).
   - `app/unlayout/page.tsx` (server page with metadata, Navigation, intro
     asymmetric split: headline/copy left + dropzone right; results below).
   Commit per component/logical unit.
7. Navigation: add Unlayout to `components/ui/Navigation.tsx`, landing
   `SiteHeader.tsx` + `Hero.tsx` CTA row. Commit.
8. Integration verification: dev server + Playwright (python) upload of
   generated PNG fixture and built-in sample; assert recovered stats, canvas
   panes, JSX output; screenshots at 360/1440; paste/drag not automatable →
   verified by code + file input path. Commit any fixes separately.
9. Tests + hardening: `npm test`, `npx tsc --noEmit`, `npm run lint`
   (fix pre-existing lint errors separately: type store middleware, remove
   unused catch bindings, replace `any` in state validation), `npm run build`.
   Commits: `fix: resolve lint errors`, others as needed.
10. Docs: README section (what Unlayout is, how to run/test, limits),
    `docs/DECISIONS.md`, `docs/TODO.md`. Commit.

## UI contract

- Theme: house drafting-sheet ink (`bg-canvas`, signal accent, mono labels) —
  a sibling of `/home`, intentionally reused.
- Job: drop a screenshot and leave with the recovered, editable tree and clean
  code. Ends on the editable canvas + export.
- Skeletons: asymmetric split (headline/copy left, dropzone right), then
  full-width result (diptych: image + overlay / stats + tree), then canvas,
  then code output.
- States: idle (instructions + sample), analyzing (`aria-busy` status), error
  (`role="alert"`, message + retry instruction), ready (overlay, stats, tree,
  canvas, code), single-pane notice, pane-limit notice.
- Accessibility: real file input with label, buttons for all actions, keyboard
  focus visible, status `aria-live="polite"`, error `role="alert"`, overlay
  `aria-hidden` with stats as text, image alt text, no overflow at 360.
- Copy: concrete verbs/numbers, no fake stats.

---

# Plan — responsive breakpoints

## Constants

| Breakpoint | id | min-width | preview width | inherits from |
|---|---|---|---|---|
| Base | `base` | 0 | 390 px | — |
| Small | `sm` | 640 px | 640 px | base |
| Medium | `md` | 768 px | 768 px | sm |
| Large | `lg` | 1024 px | 1024 px | md |

- Override breakpoints: `sm`, `md`, `lg`. Media queries use `min-width` only.
- Ratios stay clamped to `0.1–0.9`, siblings sum to 1, rounded to 3 decimals in
  spec/code output.
- Canvas preview frame: `max-width: previewWidth`, height `72vh`, centred.
- Pane visibility guard: hiding a leaf is refused when it is the last visible
  leaf at that breakpoint (≥ 1 visible leaf always in UI edits).
- Spec/code values: ratio overrides serialized on *children* as
  `responsive.<bp>.ratio`; direction overrides on splits as
  `responsive.<bp>.direction`; visibility as `hidden` (base, leaves) or
  `responsive.<bp>.hidden` (leaves).

## State model (`store/layoutSlice.ts`)

```ts
type BreakpointId = "base" | "sm" | "md" | "lg";
type OverrideBreakpoint = "sm" | "md" | "lg";
type SplitOverride = { orientation?: Orientation; sizes?: [number, number] };
type LeafOverride = { hidden?: boolean };
type SplitResponsive = Partial<Record<OverrideBreakpoint, SplitOverride>>;
type LeafResponsive = Partial<Record<OverrideBreakpoint, LeafOverride>>;

LeafNode  += hidden?: boolean;         // base visibility
LeafNode  += responsive?: LeafResponsive;
SplitNode += responsive?: SplitResponsive;
```

Cleanup: empty per-breakpoint objects and empty `responsive` maps are removed.

## Cascade helpers (`lib/responsive.ts`)

- `BREAKPOINTS` metadata above; `previousBreakpoint(id)`.
- `effectiveOrientation(split, bp)`: walk `bp` down to base, first defined
  `responsive[p].orientation`, else `split.orientation`.
- `effectiveSizes(split, bp)`: same for `sizes`, else `split.sizes`.
- `isLeafHidden(leaf, bp)`: walk down from `bp` for defined
  `responsive[p].hidden`, else `leaf.hidden === true`, else false.
- `isSubtreeVisible(node, bp)`: leaf → `!isLeafHidden`; split → `first ||
  second` (a fully hidden subtree collapses).
- `countVisibleLeaves(root, bp)`, `leavesInOrder(root)`.
- `hasOverrideAt(node, bp)`, `treeHasOverridesAt(root, bp)`,
  `treeHasResponsive(root)`.

## Store actions

- `setSplitSizes({ splitId, sizes, breakpoint = "base" })`: normalize pair to
  `[clamp(a, 0.1, 0.9), 1 - clamp]`; base writes `sizes`, override writes
  `responsive[bp].sizes`.
- `resetSplit({ splitId, breakpoint = "base" })`: base → `[0.5, 0.5]`;
  override → delete `responsive[bp].sizes` (inherit).
- `flipSplit({ splitId, breakpoint })`: base toggles `orientation`; override
  computes `target = !effectiveOrientation(split, bp)` and compares with
  `effectiveOrientation(split, previousBreakpoint(bp))`; equal → remove
  override, different → set `responsive[bp].orientation`.
- `toggleLeafHidden({ leafId, breakpoint })`: toggles at `bp` with cascade
  comparison like `flipSplit`; refusing to hide the last visible leaf at `bp`.
  Base writes/removes `leaf.hidden`.
- `clearOverrides({ breakpoint })`: removes `responsive[bp]` from every node
  (override breakpoints only), cleaning empty containers.
- `rearrangeLeaves` keeps swapping only identity (label, description, colour);
  slots keep their `hidden`/`responsive` geometry.

## Spec schema

Leaf:
```json
{ "pane": "Sidebar", "description": "…", "ratio": 0.25, "hidden": true,
  "responsive": {
    "md": { "ratio": 0.3, "hidden": false },
    "lg": { "ratio": 0.22 } } }
```
Split:
```json
{ "direction": "row", "ratio": 0.75,
  "responsive": { "md": { "direction": "col", "ratio": 0.6 } },
  "children": [a, b] }
```
- Serializer: parent `responsive[bp].sizes` becomes `responsive[bp].ratio` on
  both children (rounded 3); split orientation override becomes
  `responsive[bp].direction`; leaf overrides become `responsive[bp].hidden`;
  base hidden → `hidden: true`. Keys omitted when undefined.
- Parser (`fromSpec`): `responsive` must be an object keyed `sm|md|lg`; unknown
  key → error. Entry must be an object.
  - `ratio`: finite number `0 < r <= 1`; collected per child and turned into
    parent `responsive[bp].sizes`: missing sibling inferred as `1 - r`; both
    clamped to 0.1–0.9 and normalised like base ratios.
  - `direction`: `"row" | "col"` on splits only (error on leaf).
  - `hidden`: boolean on leaves only (error on split); base `hidden` boolean.
  - Root ratio overrides ignored (root has no parent).
- Prompt: only when `treeHasResponsive(root)` add a `HOW TO READ IT` bullet for
  cascade breakpoints and replace rule 5 with Tailwind prefix instructions
  (`md:flex-col`, `md:flex-[0.300]`, `hidden md:flex`, collapse hidden slots).
- `toSchemaDoc`: document responsive fields, breakpoints and an example.

## JSX + Tailwind (`lib/codegen.ts`, pure)

- `generateJsx(root): string`. Root leaf → `{/* label */}` (unchanged).
- Split container: `flex flex-<row|col> [bp:flex-<row|col> when direction
  changes] w-full h-full`.
- Child slot wrapper (both children always present in DOM):
  - display: base `flex` if subtree visible at base else `hidden`; for each
    override breakpoint where subtree visibility flips add `<bp>:flex` /
    `<bp>:hidden`.
  - size: base `flex-[x.xxx]` (omitted if 1, `flex-1` when a change lands on 1);
    for each override breakpoint where effective size changes add
    `<bp>:flex-[x.xxx]`.
  - inner content: `{/* label */}` for leaf, nested split for split; indent 2
    spaces per level.
- Parent ratio semantics rely on flex-grow filling when a slot is `hidden`.

## HTML + CSS (`lib/codegen.ts`, pure)

- `generateHtml(root): string`. Root leaf → `<!-- label -->` (unchanged).
- Sequential classes `layout-1`, `layout-2`, … (pre-order).
- Split container rule: `display: flex; flex-direction: <row|column>; width:
  100%; height: 100%;`; direction changes at a breakpoint emit a media rule.
- Slot rule: `display: flex|none; flex: x.xxx;` (flex == grow factor); size
  changes → media `flex: …;`, visibility flips → media `display: …;`; one
  declaration per class per breakpoint.
- Media blocks in order sm, md, lg: `@media (min-width: 640px) { … }` etc.,
  omitted when empty.
- Output: `<style>` block, blank line, markup with 2-space indentation.

## CodeOutput

- Imports pure generators; keeps active-tab state, copy button, tabs.
- New JSX/HTML highlighter tokenises lines (comments, tags, attributes,
  strings) into the existing span colors; CSS inside `<style>` rendered plain
  and escaped. Copy strips spans and unescapes `&lt;`, `&gt;`, `&amp;`.

## Canvas UI

- `components/canvas/BreakpointBar.tsx`: breakpoint tabs (role=tablist; Base
  390 / sm 640 / md 768 / lg 1024; override marker dot), "Clear <bp> overrides"
  button when overrides exist at the active override breakpoint, pane
  visibility chips for the active breakpoint (show/hide each leaf; hidden
  chips struck through; last-visible hide disabled), hint when an override
  breakpoint has no overrides yet.
- `Canvas.tsx`: owns `activeBreakpoint` (default `base`); passes breakpoint to
  `SplitView`; drag state carries breakpoint; `onResizeSplit`, `onResetSplit`,
  `onFlipSplit`, `onToggleLeafHidden`, `onClearOverrides` dispatch with active
  breakpoint; frame `maxWidth` = active preview width, height 72vh; empty
  message if zero visible leaves at active breakpoint (spec-import edge).
- `SplitView.tsx`: computes effective orientation/sizes and per-child subtree
  visibility for the active breakpoint; renders nothing if neither child
  visible; fills 100% when one child visible; only renders gutter/flip handle
  when both visible. Flip button absolute at `ratio * 100%` on the gutter
  centre with rotate icon + accessible label ("Flip split to <col|row> at
  <bp>"). Double-click/Home resets (inherit at override breakpoints);
  keyboard arrows nudge effective ratio by 2%.

## Steps

1. Types + `lib/responsive.ts` helpers; store actions. Tests for helpers and
   actions (cascade, overrides, visibility guard, cleanup, clear overrides).
2. `lib/layoutSpec.ts` responsive spec encode/decode + prompt + schema doc;
   tests (round-trip, errors, cascade note, no-responsive prompt unchanged).
3. `lib/codegen.ts` JSX + HTML generators; tests for base output, direction
   prefix flip, ratio prefixes, visibility transitions, hidden subtree
   collapse, HTML media rules.
4. Refactor `CodeOutput.tsx` to pure generators + new highlighter/copy.
5. `BreakpointBar` + Canvas/SplitView integration; Playwright flow at
   1440/768/360; screenshots.
6. Landing SpecSheet copy + README + docs/DECISIONS.md + TODO update.
7. Hardening: `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`
   (dev server stopped), final Playwright suite, commits clean.
