# Plan — Unlayout spike

## Constants (fixed now)

| Name | Value |
|---|---|
| `ANALYSIS_MAX_SIDE` | `320` px (longest side of the analysis image; smaller images are not upscaled) |
| `MIN_GUTTER` | `2` analysis px |
| `MIN_PANE_FRAC` | `0.04` (each side of a split ≥ 4% of the region along the cut axis, min 6 px) |
| `MAX_PANES` | `16` leaves |
| `MAX_DEPTH` | `8` split levels below the root |
| `BG_TOLERANCE` | `24` max per-channel difference (0–255) to a background candidate |
| `BG_BORDER_WIDTH` | `2` px outer ring sample |
| `BG_TOP_COLORS` | `2` dominant quantized border colours, bucket `16` levels/channel, min `3%` of opaque border pixels |
| `ALPHA_BACKGROUND` | alpha `< 32` counts as background |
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
   - Quantize to 4-bit/channel buckets; take the top 2 buckets with count ≥ 3%
     of opaque border pixels; candidate colour = mean RGB of that bucket.
   - `clear(pixel) = alpha < 32 || max(|r-cr|,|g-cg|,|b-cb|) <= 24` for any
     candidate.
2. **Region search** (`rect = {x, y, w, h}`, half-open bounds)
   - For `orientation: "row"` (vertical cut): mark column `x` clear iff every
     pixel in the region's column is clear. Find maximal runs of clear columns.
   - For `orientation: "col"` (horizontal cut): same over rows.
   - A run qualifies when: `runLength >= MIN_GUTTER`, distance from region edge
     to run start ≥ `minPane`, distance from run end to region edge ≥
     `minPane`, where `minPane = max(6, round(axisLength * 0.04))`. Edge runs
     are ignored (outer padding is not a pane).
   - Best run per orientation: longest run; ties → run whose centre is closest
     to the region centre; remaining ties → earliest.
   - Choose orientation: larger best run length; tie → the cut yielding a ratio
     closer to 0.5; remaining tie → `"row"`.
   - Cut at the run centre (rounded); first child = `[start, cut)`, second =
     `[cut, end)`. Record `ratio = firstAxisSize / totalAxisSize` (exact, 4 dp).
     Recurse on both children with `depth + 1`.
   - Stop when no qualifying run or `depth >= MAX_DEPTH`.
3. **Pane cap** — compute leaf count; while leaf count > `MAX_PANES`, replace
   the deepest split (post-order, last) with a pane covering its rect; set
   `hitPaneLimit = true`. Recompute on the final tree.
4. **Finalise** — assign pane indices in reading order, collect gutter lines
   for the overlay:
   - `row` split → `{ orientation: "row", at: cut, start: splitRect.y, end: splitRect.y + h }`
   - `col` split → `{ orientation: "col", at: cut, start: splitRect.x, end: splitRect.x + w }`
   - `RecoveredLayout = { root, width, height, panes, depth, hitPaneLimit, gutters }`.
5. **Convert to builder tree** — `toLayoutTree(recovered)`:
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
   10 MB; decode via `createImageBitmap` + canvas to ≤320 px; min 16 px;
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
