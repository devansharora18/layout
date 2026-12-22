# Recon — Unlayout spike

## Task

Build the "Unlayout" spike on top of the existing Layout builder: drop a
screenshot, recover its flex split tree deterministically (projection-profile
guillotine slicing — no model, no network), load the tree into the existing
editable canvas, and export the existing JSX + Tailwind / HTML + CSS / JSON /
prompt formats.

## Stack and conventions

- Next.js 15.5.9 (App Router, Turbopack), React 19.1, TypeScript strict.
- Redux Toolkit store (`store/index.ts`, `store/layoutSlice.ts`), persisted to
  `localStorage` under `layout-state-v1` by a middleware on every action.
- Tailwind CSS v4, CSS-first tokens in `app/globals.css`.
- Fonts (self-hosted via `next/font`): Bricolage Grotesque (display), IBM Plex
  Sans (body), IBM Plex Mono (annotations).
- Design tokens: `sheet`, `board`, `well`, `ink`, `mute`, `faint`, `rule`,
  `rule-2`, `signal`, `signal-ink`. One accent (`signal`), square corners,
  crop marks, mono annotations.
- Two surfaces: landing page (`/`, themed paper/ink "sheet") and builder
  (`/home`, always ink "canvas").
- `npm run dev`, `npm run build`, `npm run lint`, `npm start`. No test runner
  configured yet.

## What exists

- `store/layoutSlice.ts`: binary tree model (`LeafNode` | `SplitNode` with
  `orientation: "row" | "col"` and `sizes: [number, number]`), actions for
  split, resize, rearrange, rename, delete, hydrate, reset. `MIN_SIZE = 0.1`,
  `MAX_SIZE = 0.9` live in `lib/layoutSpec.ts`; resize clamps to that range.
- `components/canvas/Canvas.tsx` + `SplitView.tsx` + `LeafView.tsx`:
  pointer-event resize, keyboard resize (arrow keys, Home resets), pane
  rearrangement, rename, split, delete, persisted-state hydration after mount.
- `components/codeOutput/CodeOutput.tsx`: JSX + Tailwind, HTML + CSS, JSON spec,
  LLM prompt tabs with copy button.
- `lib/layoutSpec.ts`: `toSpec`, `toJsonSpec`, `toDiagram`, `toRatioTable`,
  `toPrompt`, `toSchemaDoc`, `fromSpec` (JSON → tree), curated `PRESETS`.
- `lib/miniTree.ts`: independent small tree used by the landing-page live demo.
- `app/home/page.tsx`: builder page (`Navigation`, `Canvas`, `CodeOutput`).
- `components/ui/Navigation.tsx`: fixed header, nav = Home, Builder.
- `components/landing/SiteHeader.tsx`: landing header, anchor nav + theme
  toggle + "Open builder" CTA.
- `components/ui/`: `Button`, `Badge`, `Card`, `Toast`, `sheet.tsx`
  (`MonoLabel`, `SectionHead`, `CropMarks`, `TickRail`).

## Baseline commands

- `npm run build` — passes (routes `/`, `/home`, `/_not-found`; 143 kB first
  load JS for `/` and `/home`).
- `npm run lint` — fails on pre-existing issues:
  - `store/index.ts` 5:38, 5:53, 5:70 `no-explicit-any`; 13:12 unused `e`.
  - `store/layoutSlice.ts` 52:29 `no-explicit-any`; 73:12 unused `e`.
- No tests exist and no test tool is installed.
- Working tree had uncommitted pre-existing changes (UI/a11y polish + agent
  skills); snapshotted in `chore: snapshot pre-existing workspace changes`
  before any work on this task.

## What the task touches

- New pure module `lib/unlayout.ts` — slicing algorithm + tree conversion.
- New browser helper `lib/unlayoutImage.ts` — file validation + decode.
- New sample generator `lib/unlayoutSample.ts` — synthetic screenshot drawn in
  an offscreen canvas (no binary asset committed).
- `store/layoutSlice.ts` — new `loadTree` action, export palette for labels.
- New route `app/unlayout/page.tsx` + `components/unlayout/*`.
- Nav links in `Navigation.tsx`, `SiteHeader.tsx`, `Hero.tsx`.
- Test setup (Vitest) + tests for core logic and store action.
- README + docs.

## Risks and assumptions

- **Algorithm scope.** Guillotine slicing only recovers regions separated by
  full-span gutters that match the page background. Overlapping/absolute
  layouts and dense grids collapse to fewer panes; this is surfaced in the UI,
  not hidden. Max 16 panes / depth 8.
- **Background detection.** The page background is inferred from the dominant
  colours of the image border, with per-channel tolerance; anti-aliased edges
  and shadows are handled by the tolerance. Transparent pixels count as
  background.
- **Ratio invariant.** The builder and spec document ratios in `[0.1, 0.9]`;
  recovered ratios are clamped to that range when converted to `NodeModel`.
- **Persistence side effect.** Existing middleware persists every action, so a
  recovered tree also becomes the saved builder layout. Intended as a handoff;
  documented.
- **Browser APIs.** `createImageBitmap` + 2D canvas `getImageData` are used for
  local decoding. No image leaves the client. No URL fetching in this spike.
- **Testing.** Pure algorithm/store tests via Vitest (dev dependency only).
  End-to-end flow verified with Playwright from the environment (not added as
  a project dependency).
- **Design.** New page reuses the house "drafting sheet" ink material of
  `/home` as a sibling page (allowed repeat), not a new marketing theme.
