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
