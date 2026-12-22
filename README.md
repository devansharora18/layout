# Responsive Layout Builder

A web tool for building page layouts as a binary tree of flex splits — drag the ratios, then export JSX + Tailwind, HTML + CSS, a JSON spec or an LLM prompt. **Unlayout** is the reverse direction: drop a screenshot and recover the split tree from it.

https://github.com/user-attachments/assets/c8da0ab6-a0d2-4641-81ba-175b7bbf0998

## What It Can Do

- Interactive canvas with split panes (horizontal / vertical)
- Add a new pane by splitting the selected one
- Choose row or column orientation for the next split
- Resize panes by dragging the divider (live updates with proportional sizing)
- Double-click divider to reset split to 50/50
- Select panes (highlighted visually)
- Rearrange panes by dragging one pane onto another (swaps label and color)
- Delete a pane (parent collapses automatically, root is protected)
- Reset everything back to a single pane
- Describe panes: give each pane a name and a short description of what it is for — both travel into the JSON spec and the LLM prompt
- Real-time code generation:
  - JSX + Tailwind: flex markup with flex ratios
  - HTML + CSS: inline flex styles with proportional flex values
  - JSON spec and LLM prompt generated from the same tree, including pane descriptions (a REGIONS section in the prompt)
- Copy generated code with one click
- No account, no server: the tree lives in `localStorage`
- **Unlayout** (`/unlayout`): drop, paste or choose a screenshot and recover its layout tree deterministically, then edit and export it in the builder

## Unlayout — screenshot to layout tree

Open `/unlayout`.

1. Drop a PNG, JPEG or WebP screenshot (up to 10 MB), paste one, choose a file, or press **Try the sample**.
2. Unlayout samples the page background from the image's outer border, then scans rows and columns for flat, full-span bands of that background colour. Each band is a gutter: the region is cut at the gutter centre and both children get their exact pixel ratio. It recurses on both halves (a guillotine partition).
3. The recovered tree loads into the same editable canvas as `/home` — drag dividers, split panes, rename — and the JSX + Tailwind, HTML + CSS, JSON spec and LLM prompt outputs update live. The recovered tree is also saved as the builder layout.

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

## How It Works

- State Tree (`store/layoutSlice.ts`): a binary tree of leaf and split nodes.
  - SplitNode: orientation (`row` | `col`) and `sizes: [a, b]` (ratios, clamped 0.1–0.9).
  - LeafNode: label, optional description (max 200 chars; written into the spec and prompt) and colour (visuals only).
- Actions: split, resize, rearrange, rename, delete, reset, hydrate, `loadTree` (used by Unlayout).
- Canvas rendering: recursive `SplitView` and `LeafView`; pointer and keyboard resizing, drag-to-swap or split-on-edge.
- Code output: `components/codeOutput/CodeOutput.tsx` generates JSX + Tailwind and HTML + CSS from the tree; `lib/layoutSpec.ts` serialises the JSON spec, diagram, ratio table and LLM prompt (descriptions become `description` in the spec and a `REGIONS` list in the prompt), and parses a spec back (`fromSpec`).
- Unlayout core: `lib/unlayout.ts` (flat-band projection + guillotine recursion + builder-tree conversion), `lib/unlayoutImage.ts` (validate/decode/downscale to ≤ 640 px), `lib/unlayoutSample.ts` (draws the synthetic sample in canvas), `components/unlayout/*` (dropzone, recovered preview overlay, workbench), `app/unlayout/page.tsx`.
- Persistence: a store middleware writes the layout state to `localStorage` on every action, so a recovered Unlayout tree is also the saved builder layout.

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
npm test            # Vitest unit tests (lib/unlayout, store/layoutSlice)
npm run lint
npx tsc --noEmit
npm run build
```

## Project Structure

```
app/                    routes: / (landing), /home (builder), /unlayout
components/canvas/      Canvas, SplitView, LeafView (shared by builder and Unlayout)
components/codeOutput/  generated code tabs + copy
components/unlayout/    UnlayoutDropzone, RecoveredPreview, UnlayoutWorkbench
components/ui/          Navigation, Button, Badge, Card, Toast, sheet atoms
lib/                    layoutSpec.ts, unlayout.ts, unlayoutImage.ts, unlayoutSample.ts, miniTree.ts
store/                  Redux store + layoutSlice
docs/                   RECON.md, PLAN.md, DECISIONS.md, TODO.md
```

## Roadmap

- [ ] Undo / Redo history (e.g., last 50 actions)
- [ ] Breakpoint model (different layout for each screen size)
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
