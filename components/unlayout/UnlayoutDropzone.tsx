"use client";

import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { CropMarks, MonoLabel } from "@/components/ui/sheet";
import { ACCEPTED_IMAGE_TYPES } from "@/lib/unlayoutImage";

interface UnlayoutDropzoneProps {
  phase: "idle" | "analyzing";
  error: string | null;
  hasResult: boolean;
  onFile: (file: File) => void;
  onSample: () => void;
}

function hasDraggedFiles(event: React.DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer.types).includes("Files");
}

export default function UnlayoutDropzone({
  phase,
  error,
  hasResult,
  onFile,
  onSample,
}: UnlayoutDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragEnter={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (!hasDraggedFiles(event)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        if (!hasDraggedFiles(event)) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
      className={`relative border p-5 transition-colors duration-150 sm:p-6 ${
        dragging ? "border-signal bg-signal/5" : "border-rule bg-board/60"
      }`}
    >
      <CropMarks />

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onFile(file);
        }}
      />

      {phase === "analyzing" ? (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="flex min-h-[164px] flex-col justify-center gap-4"
        >
          <MonoLabel>Recovering</MonoLabel>
          <p className="font-display text-xl font-bold tracking-[-0.025em] text-ink sm:text-2xl">
            Reading pixels and finding gutters…
          </p>
          <span aria-hidden="true" className="block h-px w-full overflow-hidden bg-rule">
            <span className="block h-px w-1/3 animate-pulse bg-signal motion-reduce:animate-none" />
          </span>
        </div>
      ) : (
        <div className="flex min-h-[164px] flex-col justify-center gap-4">
          <div className="flex items-center justify-between gap-3">
            <MonoLabel>{hasResult ? "Replace" : "Input"}</MonoLabel>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
              PNG · JPEG · WebP
            </span>
          </div>
          <div>
            <p className="font-display text-2xl font-bold tracking-[-0.03em] text-ink sm:text-[28px]">
              {hasResult ? "Drop another screenshot" : "Drop a screenshot here"}
            </p>
            <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-mute">
              Up to 10 MB. Drag a file in, choose one, or paste with ⌘V / Ctrl+V. It stays in
              this tab.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="min-h-11"
              onClick={() => inputRef.current?.click()}
            >
              {hasResult ? "Replace image" : "Choose image"}
            </Button>
            <Button type="button" variant="outline" size="lg" className="min-h-11" onClick={onSample}>
              Try the sample
            </Button>
          </div>
        </div>
      )}

      {error ? (
        <p
          role="alert"
          className="mt-5 border-l-2 border-signal bg-signal/10 px-3 py-2 text-sm leading-relaxed text-ink"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
