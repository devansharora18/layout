# TODO — Unlayout spike

## Blocked

None. No step of the Unlayout spike required hardware, credentials or a
host-only command. No `RUN ON HOST` commands are pending.

## Not verified in this environment

- Native OS clipboard screenshot paste and native drag-and-drop from a file
  manager could not be driven headlessly. Both paths call the same `handleFile`
  / `run` functions exercised by the file input and the sample button; the
  paste listener and drag handlers were reviewed in code only.

## Deliberately not in this spike

- Per-breakpoint split/delete topology (direction, ratios and visibility are
  the overrides; the tree structure itself stays global).
- URL / bookmarklet capture (DOM bounding boxes into the same tree).
- Gradient- and texture-tolerant gutter detection (see `docs/DECISIONS.md`).
- OCR or semantic pane labels.
- Committed Playwright end-to-end test (verified from the environment; no
  Playwright devDependency added).
- Share links / screenshots of the overlay.
