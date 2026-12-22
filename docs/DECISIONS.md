# Decisions — Unlayout spike

Assumptions and decisions made while building the Unlayout spike, in the order
they mattered.

## Scope

- **In scope:** screenshot → deterministic split tree → existing canvas →
  existing exports; new `/unlayout` route; navigation links from the builder
  and landing page; unit tests; docs.
- **Out of scope:** URL fetching, browser extension / bookmarklet, DOM
  bounding-box extraction, OCR, LLM calls, accounts, server storage, binary
  sample assets. None of these are stubbed in code.
- The repo was snapshotted first (`chore: snapshot pre-existing workspace
  changes`) so pre-existing uncommitted work and agent skills stayed intact
  and separate from this feature.

## Algorithm (`lib/unlayout.ts`)

- **Deterministic guillotine slicing, not ML.** A gutter must be a narrow,
  flat, full-span band matching a colour on the image's outer border (the page
  background). The cut is the band centre; recursion on both halves is the
  tree. Rejected alternative: per-pixel "close to background" masks with
  content colours merged runs across colours and broke layouts whose border
  contained panel colours; flat-run bands grouped by colour avoid that.
- **Flatness, not gradients.** A line is flat when all its opaque pixels are
  within 8/channel of each other (and it does not mix transparent and opaque
  pixels). This deliberately excludes subtle gradients, noise and textures;
  UI copy states the limitation instead of guessing.
- **Background candidates** are the top 2 quantized colours (6 bits/channel to
  separate near-white surfaces) on the outer 2 px ring with ≥ 3% of opaque
  border pixels. Tolerance to match a gutter band: 4/channel. Transparent
  bands count as background even when no border colour exists.
- **Limits chosen for a 640 px analysis image:** min gutter 4 px, max gutter
  12% of the region axis (never below 4 px), min pane 4% of the region axis
  with an 8 px floor, 16 panes, depth 8. A 1440 px screenshot is scaled by
  0.444, so a 16 px gutter is ~7 px before anti-aliasing trims edges; a 4 px
  minimum distinguishes it from text line gaps (~2–3 px).
- **Tie-breaking is fixed:** longest qualifying run; ties → nearest region
  centre → earliest start. Orientation: larger best run; ties → cut ratio
  closer to 0.5; remaining tie → `row`. This keeps results deterministic
  across runs and platforms.
- **Pane cap** collapses the deepest split (post-order, last) until leaf count
  ≤ 16, and reports `hitPaneLimit`. Structural cuts survive; detail drops.
- **Ratios are clamped** to the builder invariant `MIN_SIZE = 0.1`,
  `MAX_SIZE = 0.9` (from `lib/layoutSpec.ts`) and rounded to 3 decimals with
  siblings summing to 1. A 6% banner in a screenshot therefore becomes 10% on
  the canvas — the builder contract wins over exact pixels.
- **Names and ids:** panes are labelled `Pane 1..N` in reading order (first
  child before second) and coloured from the builder palette (mirrored as
  `PANE_COLORS`, guarded by a test). Ids are `leaf-1..N` / `split-1..M`;
  counters returned are `N+1` / `M+1` so a later builder split cannot collide.
- **`MIN_IMAGE_SIDE = 16`** is enforced only in the browser decode helper;
  the pure core accepts any positive dimensions so tests can use small
  fixtures.
- **Analysis resolution 640 px** was chosen after 480 px eroded narrow
  gutters below a reliable threshold under anti-aliased downscaling; cost is
  still trivial (~0.25 MP per screenshot, synchronous scan in a few ms).

## State and persistence

- Added `loadTree({ root, idSeq, splitSeq })` to `layoutSlice` instead of
  synthesising a full `LayoutState` and calling `hydrate`. It also selects the
  first leaf and resets `nextOrientation` to `row`.
- The existing persistence middleware saves on every action. Loading a
  recovered tree therefore **overwrites the saved builder layout** — treated
  as an intentional handoff ("the recovered tree is now the saved builder
  layout"), and stated in the UI next to the "Open in builder" link.
- The `/unlayout` page only mounts `Canvas` + `CodeOutput` after a recovery in
  this session; a fresh visit is a clean drop page rather than an unrelated
  saved tree.

## Browser behaviour and error handling

- Files are validated before decode: MIME must be PNG/JPEG/WebP (or an empty
  MIME with a matching extension), non-empty, ≤ 10 MB. Messages say what
  happened and what to do.
- Decoding uses `createImageBitmap` + a 2D canvas downscaled to ≤ 640 px
  longest side, then `getImageData`. No upload, no fetch, no cross-origin
  canvas taint.
- Errors from decode (corrupt image, too small, canvas unavailable) are shown
  in a `role="alert"` paragraph inside the dropzone; an existing result is
  kept rather than cleared.
- Async runs carry a request id; a slower earlier run cannot overwrite a newer
  one. Preview `blob:` URLs are revoked when replaced and on unmount.
- All three inputs (drop, file picker, sample) funnel through `handleFile` or
  the same `run` path. Clipboard paste listens on `window`, ignores events
  from inputs/textareas/contenteditable, and reads the first image file item.
- The sample is drawn at runtime (1440 × 900 canvas → PNG blob) rather than
  committing a binary fixture, so it costs no asset and matches the current
  palette.
- After a successful recovery the page scrolls the result into view; with
  `prefers-reduced-motion: reduce` it jumps instead of smooth-scrolling.

## UI

Theme contract (house material, intentionally reused — sibling tool page):

```
Theme:       drafting-sheet ink (same material as /home)
Because:     Unlayout is a second workbench on the existing builder surface
Job:         drop a screenshot, get an editable tree and clean code
Ends on:     the editable canvas + generated code (exports live here)
Skeleton:    asymmetric split (headline + numbered steps / dropzone) → diptych
             (screenshot with cut overlay / stats + tree) → canvas → code output
Type:        Bricolage Grotesque / IBM Plex Sans / IBM Plex Mono
Palette:     ink surfaces, one signal orange, hairline rules
Signature:   orange cut lines + numbered pane tags over the source screenshot
Not doing:   centered hero, gradient blobs, three feature cards, invented stats
```

- The file input is a hidden programmatic proxy (`aria-hidden`, `tabIndex=-1`)
  driven by a real "Choose image"/"Replace image" button; drag/drop and paste
  are enhancements, not the only path.
- Overlay lines and pane numbers are `aria-hidden`; counts, tree diagram and
  notices are real text. Stats use a `<dl>`, notices are visible prose.
- New primary buttons get `min-h-11` (44 px); existing builder controls keep
  the house compact sizing.
- Copy mentions the honest limits (flat background, textures/gradients,
  overlap/full-bleed, 16-pane cap) instead of promising universal recovery.

## Tooling and tests

- Vitest 4.1.12 chosen because Vitest 5 requires `@types/node` ≥ 22 while this
  repo pins `@types/node` 20; installed with `--legacy-peer-deps` because the
  npm 10 arborist peer resolver failed on the existing lockfile. Config is
  `vitest.config.mts` to avoid the ESM-in-CJS config warning.
- Tests cover the pure core (blank image, columns, rows, nested dashboard,
  outer padding, min gutter, noise inside/beyond tolerance, transparent band,
  near-background rejection, pane cap + partition invariant, determinism +
  immutability, malformed input, constant alignment, conversion/clamping/ids,
  spec round-trip) and the store `loadTree` action (selection, counters,
  palette sync).
- Browser flow (sample, PNG upload, keyboard resize, error paths, single-pane
  notice, persistence, 360/768/1440 overflow, console errors) is verified
  with Playwright from the environment, not committed as a dependency.
- Pre-existing lint errors in `store/index.ts` and `store/layoutSlice.ts` were
  fixed so `npm run lint` is clean; the store middleware is now typed with
  Redux's `Middleware` and `validateState` takes `unknown`.


## Pane descriptions (follow-up)

- Added an optional `description?: string` to `LeafNode` instead of a second node
  type, so saved layouts and recovered Unlayout trees stay compatible: old state
  simply has no descriptions and the UI shows a "+ describe" affordance.
- Descriptions are trimmed in the store; blank input removes the property
  entirely. The 200-character cap (`MAX_DESCRIPTION_LENGTH`) is enforced by the
  textarea (`maxLength`), `toSpec` (slice) and `fromSpec` (slice after trim).
  `fromSpec` rejects a non-string `description` with a user-facing error.
- Descriptions travel everywhere the pane identity travels: `toSpec` /
  `toJsonSpec` include `description` only when set; `fromSpec` restores it;
  `toPrompt` adds a `REGIONS (what each named pane is for)` list and one
  guidance line only when at least one pane is described (prompts without
  descriptions stay byte-identical to before); `toSchemaDoc` documents the
  field. `toDiagram` and `toRatioTable` stay compact.
- `rearrangeLeaves` now swaps description along with label and colour;
  splitting a described pane keeps the description on the kept pane and leaves
  the new pane undescribed; `moveLeafToSplit` already copies the whole leaf.
- UI: clicking a pane's description edits it in place; an empty pane shows a
  "+ describe" affordance on hover/focus (and always on no-hover devices via
  `.pane-affordance`). Enter saves, Shift+Enter adds a newline, Escape cancels,
  blur saves. Clicking the description button toggles edit mode.
- Fixed a keyboard bug this exposed: `onPaneKeyDown` handled ArrowLeft/ArrowRight
  even when focus was inside a rename input, so arrow keys could rearrange
  panes mid-edit. It now ignores events whose target is not the pane itself;
  the inputs also stop propagation.
- Presets now carry descriptions so the landing-page prompt/JSON tabs show the
  new capability with real copy. The landing capability list gained a row.

## Responsive breakpoints (follow-up)

- **Model: one tree + cascading per-breakpoint overrides.** Chosen over
  separate trees per breakpoint so the exported DOM stays singular and
  Tailwind can express the differences with prefixes. Topology edits (split,
  delete, rearrange, rename, describe) stay global on Base; overrides cover
  split direction, ratios and leaf visibility. Per-breakpoint topology is
  listed in the README roadmap instead of being half-built.
- **Breakpoints are Tailwind's, mobile-first:** Base (0, preview 390), `sm`
  (640), `md` (768), `lg` (1024). Preview widths are also the canvas
  max-widths; the frame is `72vh` tall with a 340 px floor.
- **Cascade:** `effective*` helpers walk down from the active breakpoint to
  base and return the first defined override, so `md` inherits to `lg` unless
  `lg` overrides it. Overrides are only stored when they differ from the
  inherited value (flip/toggle compare against the previous breakpoint);
  empty override objects and empty `responsive` maps are deleted.
- **Node fields:** optional `hidden?: boolean` on leaves (base visibility) and
  `responsive?: Partial<Record<"sm"|"md"|"lg", …>>` on leaves (`hidden`) and
  splits (`orientation`, `sizes`). All optional, so existing persisted layouts
  and Unlayout trees hydrate unchanged.
- **Store actions:** `setSplitSizes` / `resetSplit` take an optional
  `breakpoint` (default `base`); `resetSplit` at an override breakpoint removes
  the ratio override so it inherits again. New `flipSplit`,
  `toggleLeafHidden`, `clearOverrides`. Size pairs are clamped and rounded to
  1e-6 in the store to keep siblings summing to 1 without float dust.
  `toggleLeafHidden` refuses to hide the last visible leaf at that breakpoint.
- **Slot vs identity:** `rearrangeLeaves` still swaps only label, description
  and colour; base `hidden` and breakpoint overrides stay on the slot (like
  geometry). `moveLeafToSplit` moves the whole leaf including its visibility;
  splitting a leaf keeps its properties on the original leaf and the new leaf
  is visible at all widths. Unlayout's recovered leaves have no overrides.
- **Spec format:** responsive overrides live where the property naturally
  belongs in the tree: `ratio` on a child (share of its parent, mirroring the
  base format), `direction` on a split, `hidden` on a leaf. `toSpec` emits both
  children's ratios whenever a split has a size override; `fromSpec` accepts
  one or both and infers the sibling (`1 - r`), clamps 0.1–0.9 and normalises
  like base ratios. Unknown breakpoint keys, non-object entries, wrong field
  types, `direction` on a leaf and `hidden` on a split are rejected with
  specific messages. Root ratio overrides are ignored (root has no parent).
- **Prompt/schema:** breakpoint reading rules and Tailwind prefix instructions
  (including hiding a hidden subtree's slot and the mobile-first cascade) are
  only added when `treeHasResponsiveRules(root)` is true — trees without
  overrides/hidden leaves keep the previous prompt byte-for-byte. Schema doc
  documents the fields and a responsive example.
- **Codegen extraction:** JSX and HTML generation moved out of the React
  component into pure, tested functions in `lib/codegen.ts`.
  - JSX: base display (`flex`/`hidden`) + base size (`flex-[x.xxx]`), then
    only breakpoints where the effective value changes (`sm:flex`,
    `md:hidden`, `md:flex-[x.xxx]`). A hidden slot stays in the DOM, which
    matches the flex-grow behaviour: the remaining child fills the row.
  - HTML + CSS now emits generated `layout-N` classes, a `<style>` block and
    `@media (min-width: …)` rules instead of inline styles. Inline styles
    cannot be overridden by media queries without `!important`, and the class
    output keeps base rules readable and testable. Single-pane trees still
    export a bare comment, as before.
  - `CodeOutput` renders plain generated text and applies a small tokeniser for
    highlighting; copy now writes the plain string directly instead of
    stripping highlight spans.
- **Canvas:** active breakpoint is local UI state (defaults to Base, resets to
  Base on Reset). Resize drags capture the active breakpoint in the drag state;
  the drag start reads effective sizes/orientation at that breakpoint and
  writes the override to the same breakpoint. Keyboard arrow step stays 2%.
  The flip handle is a small always-visible button centred on the divider at
  the effective ratio position; it stops propagation so it does not start a
  drag. When one child of a split is hidden, the split renders only the other
  child full-size; if both are hidden the split renders nothing.
  `BreakpointBar` has the preview tabs (role=tablist with arrow keys, orange
  dot + sr-only "has overrides" when overridden), a "Clear <bp> overrides"
  button, per-pane hide/show chips (struck through when hidden, disabled when
  it is the last visible pane), and a short hint explaining inheritance.
  Arrow-key pane rearranging now walks only leaves visible at the active
  breakpoint.
- **Empty-state edge:** a spec could hide every leaf at a breakpoint; the
  canvas shows "Every pane is hidden at <bp>" with the pane strip still
  available to show one. The UI itself cannot create that state.
- **Tests:** unit coverage for cascade helpers, all responsive store actions
  (including guards and cleanup), spec round-trip and every parser error,
  prompt/schema gating, and exact JSX/HTML output including media-query
  ordering. Browser flow (tabs, keyboard resize override, clear, flip both
  ways, hide/show cascade, last-visible guard, persistence, HTML tab, preview
  widths 390/1024, mobile overflow, console cleanliness) was driven with
  Playwright from the environment.


## Screenshot breakpoint inference (follow-up)

- **Unlayout now places a recovered screenshot at the viewport it was taken
  at.** `inferScreenshotBreakpoint(width, height)` in `lib/responsive.ts`
  returns `{ breakpoint, cssWidth, scale, formFactor }` from the original
  image dimensions; `formatScreenshotMatch` renders the UI line
  ("Desktop capture · ~1200px → lg").
- **Heuristic, documented as such:**
  - Landscape: if aspect ≥ 2 and width ≤ 2900 and height ≤ 1250, treat as a
    sideways phone at 3× DPR; otherwise treat raw width as CSS px (desktop
    window / laptop / monitor; 1× and Retina both land ≥ 1024).
  - Portrait tall (aspect < 0.62): phone; DPR =
    clamp(round(width / 390), 1, 3); tall phone captures land in base.
  - Portrait wide (aspect ≥ 0.62): tablet; DPR 2 when raw width > 1024, else 1.
  - CSS width maps through `breakpointForWidth`: ≥1024 `lg`, ≥768 `md`,
    ≥640 `sm`, else `base`.
  - Verified fixture cases in `lib/responsive.test.ts` include 1×/2×/3× phones,
    phone landscape, 1×/2× iPad portrait, iPad Pro, laptop, ultrawide, and
    small desktop windows. Misclassification is possible for unusual crops or
    windows with ambiguous aspect (e.g. a 2560×1080 ultrawide looks like a
    sideways phone under the ≥2:1 rule); the user can switch tabs afterwards,
    and a lower-than-real detection still reproduces the capture at larger
    widths via the cascade.
- **Placement (`applyRecoveredBreakpoint`):** for a non-base capture, every
  split's Base orientation becomes `col` (a stacked mobile fallback) while
  splits recovered as `row` get `responsive[detected] = { orientation: "row" }`.
  Captured ratios stay in `sizes` (used vertically at Base and horizontally at
  the capture breakpoint), so the effective layout at the detected breakpoint
  and wider is exactly the recovered screenshot. For a base capture the
  recovered tree is loaded untouched. This chooses a useful responsive default
  over an arbitrary one; the fallback is stated in the result UI.
- **Active breakpoint moved into the store:** `LayoutState.activeBreakpoint`
  (default `base`) plus `setBreakpoint`; `loadTree` takes an optional
  `breakpoint`; `hydrate` restores a saved valid value and defaults old saves
  to base; `reset` returns to base. `BreakpointBar` now reflects/updates the
  store through Canvas instead of local state, so reloads keep the tab and
  Unlayout can select the detected one.
- **Preview split:** `RecoveredPreview` still draws the tree *as captured*
  (from `toLayoutTree` before placement) and labels it `Tree · <breakpoint>`,
  adds a Detected viewport block (capture summary, then "loaded at lg; Base
  starts as a stacked fallback…"). The Canvas receives the adapted tree from
  `loadTree`; unmodified splits keep their ids, counts and diagrams.
- **Tests/verification:** unit tests cover inference table, formatting,
  placement (base/row/col/nested/cascade, immutability), store active
  breakpoint (default, switch, reset, loadTree, hydrate with old saves).
  Playwright on the built app verified desktop 1200×800 → lg (Base has zero
  vertical separators, lg has vertical separators, JSX has `lg:flex-row`,
  HTML has `@media (min-width: 1024px)`), phone 390×844 → base, tablet 768×1024
  → md with stacked fallback, plus the earlier responsive/describe/unlayout
  suites.
- **Deliberately not included:** manually re-assigning a recovered tree to a
  different detected breakpoint in one click, and DPR stripping for ambiguous
  16:9 landscape phone captures (treated as desktop). Logged in `docs/TODO.md`.
