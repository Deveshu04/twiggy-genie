"use client";

import type { ToolTraceItem } from "@/lib/api";
import { rupees } from "./ui";

type Data = Record<string, unknown>;

function describe({ toolName, args, result, isError }: ToolTraceItem): string {
  const data = (result ?? {}) as Data;
  if (isError) {
    return typeof data.message === "string" ? data.message : "This step didn't work.";
  }
  const done = result !== undefined;
  const restaurant = (data.restaurant ?? {}) as Data;
  switch (toolName) {
    case "search_restaurants": {
      const what = [args.query, args.cuisine].filter(Boolean).join(", ") || "restaurants";
      const limits = [
        args.max_price ? `under ${rupees(Number(args.max_price))}` : "",
        args.max_eta_minutes ? `within ${String(args.max_eta_minutes)} min` : "",
        args.min_spice ? "spicy" : ""
      ].filter(Boolean);
      const label = [what, ...limits].join(", ");
      return done ? `Searched for ${label}: ${String(data.total)} found` : `Searching for ${label}`;
    }
    case "get_menu":
      return done ? `Read the menu at ${String(restaurant.name)}` : "Reading the menu";
    case "add_to_cart":
      return done ? `Updated the cart: ${rupees(Number(data.total_amount))}` : "Updating the cart";
    case "view_cart":
      return done ? "Checked the cart" : "Checking the cart";
    case "preview_order":
      return done ? `Prepared the bill: ${rupees(Number(data.total_amount))}` : "Preparing the bill";
    case "place_order":
      return done ? `Placed order ${String(data.order_id)}` : "Placing the order";
    case "track_order":
      return done ? "Checked the order status" : "Checking the order";
    case "cancel_order":
      return done ? "Cancelled the order" : "Cancelling the order";
    default:
      return toolName;
  }
}

export function ToolTrace({ traces }: { traces: ToolTraceItem[] }) {
  const last = traces.at(-1);
  if (!last) {
    return null;
  }
  const running = traces.some((trace) => trace.status === "running");
  return (
    <details className="group/trace text-[15px] text-muted">
      <summary className={`inline-block min-h-6 underline decoration-line underline-offset-4 hover:text-ink ${running ? "thinking" : ""}`}>
        {running ? describe(last) : `${traces.length} ${traces.length === 1 ? "step" : "steps"} taken`}
      </summary>
      <ol className="mt-2 list-decimal space-y-2 border-l-2 border-line pl-8">
        {traces.map((trace) => (
          <li key={trace.toolCallId} className={trace.isError ? "text-nonveg" : ""}>
            {describe(trace)}
            <details className="text-muted">
              <summary className="text-sm underline decoration-line underline-offset-4">
                {trace.toolName}
                {trace.durationMs !== undefined && ` (${trace.durationMs} ms)`}
              </summary>
              <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-brinjal-soft p-3 text-[13px] whitespace-pre-wrap break-words text-ink">
                {JSON.stringify({ input: trace.args, output: trace.result }, null, 2)}
              </pre>
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}
