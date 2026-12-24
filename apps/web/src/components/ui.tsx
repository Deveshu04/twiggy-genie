"use client";

import type { VegType } from "@twiggy/shared";
import { X } from "lucide-react";
import { Fragment, useEffect, useRef, type ReactNode } from "react";

export const rupees = (amount: number): string => `₹${amount.toLocaleString("en-IN")}`;

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

export function Logo({ inverted = false, compact = false }: { inverted?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="7" className={inverted ? "fill-turmeric" : "fill-brinjal"} />
        <path
          d="M16 26V12M16 17c-5 0-8-3-8-8 5 0 8 3 8 8Zm0-3c0-4 2.5-7 7.5-7 0 5-2.5 8-7.5 8"
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={inverted ? "stroke-brinjal" : "stroke-turmeric"}
        />
      </svg>
      <span className={`font-display text-xl font-bold tracking-tight ${compact ? "sr-only sm:not-sr-only" : ""}`}>Twiggy</span>
    </span>
  );
}

const VEG_MARKS: Record<VegType, { label: string; className: string }> = {
  veg: { label: "Vegetarian", className: "text-veg" },
  egg: { label: "Contains egg", className: "text-egg" },
  nonveg: { label: "Non-vegetarian", className: "text-nonveg" }
};

export function VegMark({ type }: { type: VegType }) {
  const { label, className } = VEG_MARKS[type];
  return (
    <svg viewBox="0 0 16 16" role="img" aria-label={label} className={`size-4 shrink-0 ${className}`}>
      <title>{label}</title>
      <rect x="1" y="1" width="14" height="14" rx="1.5" fill="white" stroke="currentColor" strokeWidth="1.5" />
      {type === "nonveg" ? (
        <path d="M8 4.2 12 11.5H4Z" fill="currentColor" />
      ) : (
        <circle cx="8" cy="8" r="3.5" fill="currentColor" />
      )}
    </svg>
  );
}

export function Notice({
  tone = "info",
  children
}: {
  tone?: "info" | "warning" | "error";
  children: ReactNode;
}) {
  const tones = {
    info: "bg-brinjal-soft",
    warning: "bg-turmeric-soft",
    error: "bg-danger-soft text-nonveg"
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-[15px] ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function Dialog({
  title,
  onClose,
  children
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) {
          ref.current.close();
        }
      }}
      className="m-auto max-h-[92dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl bg-surface p-0 text-ink backdrop:bg-brinjal-deep/50"
    >
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-2xl">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={() => ref.current?.close()}
            className="grid size-10 place-items-center rounded-lg hover:bg-brinjal-soft"
          >
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <Fragment key={index}>{part.replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\s|[.,!?]|$)/g, "$1$2")}</Fragment>
    )
  );
}

export function RichText({ text }: { text: string }) {
  const blocks: Array<{ kind: "ul" | "ol" | "p"; lines: string[] }> = [];
  for (const line of text.split("\n")) {
    const item = /^\s*(?:([-*•])|\d+[.)])\s+(.*)$/.exec(line);
    const kind = item ? (item[1] ? "ul" : "ol") : "p";
    const content = item?.[2] ?? line.replace(/^#+\s*/, "").trim();
    const last = blocks.at(-1);
    if (!content) {
      blocks.push({ kind: "p", lines: [] });
    } else if (last?.kind === kind) {
      last.lines.push(content);
    } else {
      blocks.push({ kind, lines: [content] });
    }
  }
  return (
    <div className="space-y-2">
      {blocks
        .filter((block) => block.lines.length > 0)
        .map((block, index) => {
          if (block.kind === "p") {
            return (
              <p key={index}>
                {block.lines.map((line, i) => (
                  <Fragment key={i}>
                    {i > 0 && <br />}
                    {renderInline(line)}
                  </Fragment>
                ))}
              </p>
            );
          }
          const List = block.kind;
          return (
            <List key={index} className={`space-y-1 pl-5 ${List === "ul" ? "list-disc" : "list-decimal"}`}>
              {block.lines.map((line, i) => (
                <li key={i}>{renderInline(line)}</li>
              ))}
            </List>
          );
        })}
    </div>
  );
}
