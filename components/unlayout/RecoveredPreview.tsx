import Badge from "@/components/ui/Badge";
import { MonoLabel } from "@/components/ui/sheet";
import { toDiagram } from "@/lib/layoutSpec";
import { MAX_PANES, type RecoveredLayout, type RecoveredNode, type RecoveredPane } from "@/lib/unlayout";
import { formatScreenshotMatch, type ScreenshotMatch } from "@/lib/responsive";
import type { NodeModel } from "@/store/layoutSlice";

interface RecoveredPreviewProps {
  previewUrl: string;
  fileName: string;
  sourceWidth: number;
  sourceHeight: number;
  recovered: RecoveredLayout;
  tree: NodeModel;
  detected: ScreenshotMatch;
}

function collectPanes(node: RecoveredNode, out: RecoveredPane[] = []): RecoveredPane[] {
  if (node.kind === "pane") {
    out.push(node);
    return out;
  }
  collectPanes(node.first, out);
  collectPanes(node.second, out);
  return out;
}

function percent(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

export default function RecoveredPreview({
  previewUrl,
  fileName,
  sourceWidth,
  sourceHeight,
  recovered,
  tree,
  detected,
}: RecoveredPreviewProps) {
  const panes = collectPanes(recovered.root);

  return (
    <section aria-labelledby="recovered-heading" className="flex flex-col gap-6">
      <header className="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-b border-rule pb-3">
        <MonoLabel className="translate-y-[-0.15em]">Fig. 03 — recovered</MonoLabel>
        <h2
          id="recovered-heading"
          className="font-display text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold leading-[1.05] tracking-[-0.035em] text-ink"
        >
          The screenshot, unzipped
        </h2>
        <p className="ml-auto hidden max-w-[36ch] text-sm leading-relaxed text-mute lg:block">
          Orange lines are the cut positions; numbered tags follow the pane order in the canvas.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
        <figure className="min-w-0 border border-rule bg-board/60 p-3 sm:p-4 lg:col-span-7">
          <div className="flex justify-center overflow-hidden bg-well p-2 sm:p-3">
            <div className="relative inline-block max-w-full leading-none">
              {/* Object URL of the local file: next/image cannot optimise it. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={`Source screenshot ${fileName}`}
                className="block h-auto max-h-[380px] w-auto max-w-full"
              />
              <span aria-hidden="true" className="pointer-events-none absolute inset-0">
                {recovered.gutters.map((gutter, index) =>
                  gutter.orientation === "row" ? (
                    <span
                      key={`cut-${index}`}
                      className="absolute w-0.5 -translate-x-1/2 bg-signal"
                      style={{
                        left: percent(gutter.at, recovered.width),
                        top: percent(gutter.start, recovered.height),
                        height: percent(gutter.end - gutter.start, recovered.height),
                      }}
                    />
                  ) : (
                    <span
                      key={`cut-${index}`}
                      className="absolute h-0.5 -translate-y-1/2 bg-signal"
                      style={{
                        top: percent(gutter.at, recovered.height),
                        left: percent(gutter.start, recovered.width),
                        width: percent(gutter.end - gutter.start, recovered.width),
                      }}
                    />
                  )
                )}
                {panes.map((pane, index) => (
                  <span
                    key={`pane-${index}`}
                    className="absolute ml-1 mt-1 border border-rule bg-sheet/90 px-1 py-0.5 font-mono text-[10px] leading-none text-mute"
                    style={{
                      left: percent(pane.rect.x, recovered.width),
                      top: percent(pane.rect.y, recovered.height),
                    }}
                  >
                    {index + 1}
                  </span>
                ))}
              </span>
            </div>
          </div>
          <figcaption className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
            <span>{fileName}</span>
            <span>
              {sourceWidth} × {sourceHeight} px
            </span>
            <span>
              {recovered.gutters.length} {recovered.gutters.length === 1 ? "cut" : "cuts"}
            </span>
          </figcaption>
        </figure>

        <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
          <p className="border-l-2 border-rule-2 bg-board/60 px-3 py-2 text-sm leading-relaxed text-mute">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink">
              Detected viewport
            </span>
            <br />
            {formatScreenshotMatch(detected)}.{" "}
            {detected.breakpoint === "base"
              ? "The recovered tree is loaded at base."
              : `Loaded at ${detected.breakpoint}; Base starts as a stacked fallback — switch tabs to adapt smaller widths.`}
          </p>

          <div className="border border-rule bg-board/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <MonoLabel>Recovered</MonoLabel>
              <Badge variant={recovered.panes > 1 ? "success" : "warning"} size="sm">
                {recovered.panes > 1 ? "Tree" : "One pane"}
              </Badge>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-4">
              {[
                { label: "Panes", value: recovered.panes },
                { label: "Splits", value: recovered.splits },
                { label: "Depth", value: recovered.depth },
              ].map((stat) => (
                <div key={stat.label}>
                  <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                    {stat.label}
                  </dt>
                  <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums tracking-[-0.03em] text-ink">
                    {stat.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {recovered.panes === 1 ? (
            <p className="border-l-2 border-rule-2 bg-board/60 px-3 py-2 text-sm leading-relaxed text-mute">
              No full-span flat background gutters were found, so this came back as one pane.
              Gradients, textures, overlapping or full-bleed layouts often do; a screenshot with
              clear flat gaps between sections recovers better.
            </p>
          ) : null}

          {recovered.hitPaneLimit ? (
            <p className="border-l-2 border-rule-2 bg-board/60 px-3 py-2 text-sm leading-relaxed text-mute">
              Stopped at {MAX_PANES} panes: the screenshot had more regions than the budget, so
              the finest splits were folded back into their parent. The largest cuts were kept.
            </p>
          ) : null}

          <div className="border border-rule bg-board/60">
            <div className="border-b border-rule px-4 py-2.5">
              <MonoLabel>Tree · {detected.breakpoint}</MonoLabel>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-[1.7] text-mute">
              {toDiagram(tree)}
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
