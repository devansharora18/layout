"use client";

import { useSelector } from "react-redux";
import type { RootState } from "@/store";
import { useState, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import Card, { CardHeader, CardContent, CardTitle } from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { toJsonSpec, toPrompt } from "@/lib/layoutSpec";
import { generateHtml, generateJsx } from "@/lib/codegen";
import { CropMarks } from "@/components/ui/sheet";

/* Monochrome syntax theme: the palette carries one accent, so it is spent on the
   strings — which in a layout export are the flex ratios, i.e. the values you are
   actually reading the file to find. */
const highlight = {
  tag: (text: string) => `<span style="color: var(--lp-ink)">${text}</span>`,
  attr: (text: string) => `<span style="color: var(--lp-mute)">${text}</span>`,
  string: (text: string) => `<span style="color: var(--lp-signal)">${text}</span>`,
  comment: (text: string) => `<span style="color: var(--lp-faint); font-style: italic">${text}</span>`,
};

const TABS = [
  { id: "jsx", label: "JSX + Tailwind", file: "component.jsx" },
  { id: "html", label: "HTML + CSS", file: "layout.html" },
  { id: "json", label: "JSON spec", file: "layout.json" },
  { id: "prompt", label: "LLM prompt", file: "layout-prompt.txt" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightLine(line: string, attr: string): string {
  if (!line) return "";
  const tokenRe = new RegExp(`(<\\/?div|${attr}=|"[^"]*"|>)`, "g");
  let out = "";
  let last = 0;
  for (const match of line.matchAll(tokenRe)) {
    const token = match[0];
    const index = match.index ?? 0;
    out += escapeHtmlText(line.slice(last, index));
    if (token.startsWith('"')) out += highlight.string(escapeHtmlText(token));
    else if (token === `${attr}=`) out += highlight.attr(escapeHtmlText(token));
    else out += highlight.tag(escapeHtmlText(token));
    last = index + token.length;
  }
  out += escapeHtmlText(line.slice(last));
  return out;
}

function highlightComment(prefix: string, suffix: string) {
  return (line: string): string => {
    const start = line.indexOf(prefix);
    const end = start >= 0 ? line.indexOf(suffix, start) : -1;
    if (start < 0 || end < 0) return escapeHtmlText(line);
    return (
      escapeHtmlText(line.slice(0, start)) +
      highlight.comment(escapeHtmlText(line.slice(start, end + suffix.length))) +
      escapeHtmlText(line.slice(end + suffix.length))
    );
  };
}

const highlightJsxComment = highlightComment("{/*", "*/}");
const highlightHtmlComment = highlightComment("<!--", "-->");

function highlightJsx(code: string): string {
  return code
    .split("\n")
    .map((line) => (line.includes("{/*") ? highlightJsxComment(line) : highlightLine(line, "className")))
    .join("\n");
}

function highlightHtml(code: string): string {
  let inStyle = false;
  return code
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed === "<style>" || trimmed === "</style>") {
        inStyle = trimmed === "<style>";
        return highlight.tag(escapeHtmlText(line));
      }
      if (inStyle) return escapeHtmlText(line);
      if (trimmed.startsWith("<!--")) return highlightHtmlComment(line);
      return highlightLine(line, "class");
    })
    .join("\n");
}

export default function CodeOutput() {
  const root = useSelector((s: RootState) => s.layout.root);
  const [activeTab, setActiveTab] = useState<TabId>("jsx");

  const jsxCode = generateJsx(root);
  const htmlCode = generateHtml(root);

  /* The same serialisers the landing page uses, so the prompt and the spec the
     tool hands out can never drift from the tree it is showing. */
  const plainOutput =
    activeTab === "jsx"
      ? jsxCode
      : activeTab === "html"
        ? htmlCode
        : activeTab === "json"
          ? toJsonSpec(root)
          : toPrompt(root);
  const renderedOutput =
    activeTab === "jsx"
      ? highlightJsx(jsxCode)
      : activeTab === "html"
        ? highlightHtml(htmlCode)
        : plainOutput;
  const isHighlighted = activeTab === "jsx" || activeTab === "html";
  const activeTabMeta = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];

  const { push } = useToast();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const copyToClipboard = () => {
    navigator.clipboard.writeText(plainOutput).then(() => {
      setCopied(true);
      push({
        title: "Copied to clipboard",
        description: `${activeTabMeta.label} copied`,
        variant: "success",
        duration: 2000,
      });
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="w-full max-w-5xl">
      <Card>
        <CropMarks />
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CardTitle className="flex items-center gap-2">
                <svg
                  className="h-3.5 w-3.5 text-signal"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
                </svg>
                Generated code
              </CardTitle>
              <Badge variant="success" size="sm">Real-time</Badge>
            </div>

            <div role="tablist" aria-label="Export format" className="flex flex-wrap items-center gap-4">
              {TABS.map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`export-tab-${tab.id}`}
                    role="tab"
                    type="button"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                      event.preventDefault();
                      const index = TABS.findIndex((item) => item.id === activeTab);
                      const step = event.key === "ArrowRight" ? 1 : TABS.length - 1;
                      const next = TABS[(index + step) % TABS.length];
                      setActiveTab(next.id);
                      document.getElementById(`export-tab-${next.id}`)?.focus();
                    }}
                    className={`relative border-b-2 pb-0.5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors duration-150 ${
                      selected
                        ? "border-signal text-ink"
                        : "border-transparent text-faint hover:text-mute"
                    }`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="border border-rule bg-well">
            <div className="flex items-center gap-3 border-b border-rule px-3 py-2">
              <span aria-hidden="true" className="flex gap-1">
                <span className="h-1.5 w-1.5 bg-rule-2" />
                <span className="h-1.5 w-1.5 bg-rule-2" />
              </span>
              <span className="font-mono text-[11px] tracking-[0.08em] text-faint">
                {activeTabMeta.file}
              </span>
              <Button
                className="ml-auto"
                variant={copied ? "secondary" : "outline"}
                size="sm"
                onClick={copyToClipboard}
                disabled={copied}
              >
                {copied ? (
                  <>
                    <svg className="mr-1 h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    Copied
                  </>
                ) : (
                  <>
                    <svg className="mr-1 h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                    Copy
                  </>
                )}
              </Button>
            </div>

            <pre className="custom-scrollbar max-h-96 overflow-x-auto overflow-y-auto p-4 font-mono text-[12px] leading-[1.7] text-mute">
              {isHighlighted ? (
                <code dangerouslySetInnerHTML={{ __html: renderedOutput }} />
              ) : (
                <code>{plainOutput}</code>
              )}
            </pre>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
