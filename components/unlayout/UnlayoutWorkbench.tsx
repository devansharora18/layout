"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import Canvas from "@/components/canvas/Canvas";
import CodeOutput from "@/components/codeOutput/CodeOutput";
import { MonoLabel } from "@/components/ui/sheet";
import { recoverLayout, toLayoutTree, type RecoveredLayout } from "@/lib/unlayout";
import { decodeScreenshot, validateScreenshotFile } from "@/lib/unlayoutImage";
import { createSampleScreenshot } from "@/lib/unlayoutSample";
import {
  applyRecoveredBreakpoint,
  inferScreenshotBreakpoint,
  type ScreenshotMatch,
} from "@/lib/responsive";
import { loadTree, type NodeModel } from "@/store/layoutSlice";
import type { AppDispatch } from "@/store";
import RecoveredPreview from "./RecoveredPreview";
import UnlayoutDropzone from "./UnlayoutDropzone";

const STEPS = [
  { label: "Scan", detail: "Every row and column is checked for a flat band that matches the page background." },
  { label: "Cut", detail: "Full-span gutters split the region in two; both children keep their exact pixel ratio." },
  { label: "Edit", detail: "The tree lands at the breakpoint matching the screenshot's size — drag, describe, override sm/md/lg, export." },
];

type Phase = "idle" | "analyzing" | "ready";

interface RecoveryResult {
  recovered: RecoveredLayout;
  /** The tree as captured (screenshot viewport), used for the diagram. */
  tree: NodeModel;
  detected: ScreenshotMatch;
  previewUrl: string;
  fileName: string;
  sourceWidth: number;
  sourceHeight: number;
}

export default function UnlayoutWorkbench() {
  const dispatch = useDispatch<AppDispatch>();

  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RecoveryResult | null>(null);

  const previewUrlRef = useRef<string | null>(null);
  const hasResultRef = useRef(false);
  const runIdRef = useRef(0);
  const scrollOnReady = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  const run = useCallback(
    async (file: File | Blob, name: string) => {
      const runId = runIdRef.current + 1;
      runIdRef.current = runId;
      setError(null);
      setPhase("analyzing");

      try {
        const decoded = await decodeScreenshot(file);
        // Yield once so the analyzing state can paint before the synchronous scan.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        if (runId !== runIdRef.current) return;

        const recovered = recoverLayout(decoded.image);
        const tree = toLayoutTree(recovered);
        const detected = inferScreenshotBreakpoint(decoded.width, decoded.height);
        const builderRoot = applyRecoveredBreakpoint(tree.root, detected.breakpoint);
        const nextUrl = URL.createObjectURL(file);

        dispatch(
          loadTree({
            root: builderRoot,
            idSeq: tree.idSeq,
            splitSeq: tree.splitSeq,
            breakpoint: detected.breakpoint,
          })
        );

        if (runId !== runIdRef.current) {
          URL.revokeObjectURL(nextUrl);
          return;
        }

        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = nextUrl;
        hasResultRef.current = true;
        scrollOnReady.current = true;
        setError(null);
        setResult({
          recovered,
          tree: tree.root,
          detected,
          previewUrl: nextUrl,
          fileName: name,
          sourceWidth: decoded.width,
          sourceHeight: decoded.height,
        });
        setPhase("ready");
      } catch (caught) {
        if (runId !== runIdRef.current) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "That image couldn't be read. Try another screenshot."
        );
        setPhase(hasResultRef.current ? "ready" : "idle");
      }
    },
    [dispatch]
  );

  const handleFile = useCallback(
    (file: File) => {
      const validation = validateScreenshotFile(file);
      if (validation) {
        setError(validation);
        return;
      }
      void run(file, file.name || "pasted-image.png");
    },
    [run]
  );

  const handleSample = useCallback(async () => {
    try {
      const blob = await createSampleScreenshot();
      await run(blob, "sample-dashboard.png");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The sample image couldn't be generated."
      );
    }
  }, [run]);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
        const file = item.getAsFile();
        if (!file) continue;
        event.preventDefault();
        handleFile(file);
        return;
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFile]);

  useEffect(() => {
    if (phase !== "ready" || !scrollOnReady.current) return;
    scrollOnReady.current = false;
    const node = resultsRef.current;
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [phase, result]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="unlayout-heading" className="mt-8 grid gap-8 lg:grid-cols-12 lg:gap-10">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-6">
          <h2
            id="unlayout-heading"
            className="font-display text-[clamp(2.25rem,5vw,4.25rem)] font-extrabold leading-[0.96] tracking-[-0.045em] text-ink"
          >
            Drop a screenshot.
            <span className="block text-mute">Get the tree.</span>
          </h2>
          <p className="max-w-[50ch] text-[15px] leading-relaxed text-mute sm:text-base">
            Unlayout finds flat, full-span background gutters, cuts the page along them, and loads
            the resulting split tree into the builder — no model, no upload, no guessed markup.
          </p>
          <ol className="border-t border-rule">
            {STEPS.map((step, index) => (
              <li
                key={step.label}
                className="grid grid-cols-[2rem_4.25rem_1fr] items-baseline gap-3 border-b border-rule py-2.5"
              >
                <span className="font-mono text-[11px] tabular-nums text-faint">
                  0{index + 1}
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink">
                  {step.label}
                </span>
                <span className="text-sm leading-relaxed text-mute">{step.detail}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:col-span-6">
          <UnlayoutDropzone
            phase={phase === "analyzing" ? "analyzing" : "idle"}
            error={error}
            hasResult={result !== null}
            onFile={handleFile}
            onSample={handleSample}
          />
          <p className="text-xs leading-relaxed text-faint">
            Works best when sections sit on a flat page background. Gradients, textures,
            overlapping or full-bleed layouts recover fewer panes, and the result says so.
          </p>
        </div>
      </section>

      {result ? (
        <div ref={resultsRef} className="flex scroll-mt-20 flex-col gap-12">
          <RecoveredPreview
            previewUrl={result.previewUrl}
            fileName={result.fileName}
            sourceWidth={result.sourceWidth}
            sourceHeight={result.sourceHeight}
            recovered={result.recovered}
            tree={result.tree}
            detected={result.detected}
          />

          <section aria-labelledby="unlayout-edit-heading" className="flex flex-col gap-6">
            <header className="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-b border-rule pb-3">
              <MonoLabel className="translate-y-[-0.15em]">Fig. 04 — edit</MonoLabel>
              <h2
                id="unlayout-edit-heading"
                className="font-display text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold leading-[1.05] tracking-[-0.035em] text-ink"
              >
                Drag the cuts
              </h2>
              <p className="ml-auto hidden max-w-[40ch] text-sm leading-relaxed text-mute lg:block">
                The overlay above is the recovery. Every edit here rewrites the code below.
              </p>
            </header>

            <div className="flex flex-col items-center gap-8">
              <Canvas />
              <CodeOutput />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
              <p className="max-w-[52ch] text-sm leading-relaxed text-mute">
                The recovered tree is now the saved builder layout — open the builder to keep
                working on it.
              </p>
              <Link
                href="/home"
                className="inline-flex min-h-11 items-center border border-rule px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] text-mute transition-colors duration-150 hover:border-rule-2 hover:text-ink"
              >
                Open in builder
              </Link>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
