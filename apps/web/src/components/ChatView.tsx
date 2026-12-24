"use client";

import type { Order, UserProfile } from "@twiggy/shared";
import { ArrowUp, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ContextResponse, PendingConfirmation, ToolTraceItem } from "@/lib/api";
import { useVoice, type VoiceLanguage } from "@/lib/useVoice";
import { DishPhoto } from "./DishPhoto";
import { OrderTracker } from "./OrderTracker";
import { ToolTrace } from "./ToolTracePill";
import { Notice, RichText, rupees } from "./ui";

export type ChatEntry =
  | { kind: "user"; id: string; content: string }
  | { kind: "genie"; id: string; content: string; traces: ToolTraceItem[]; error?: string }
  | { kind: "order"; id: string; orderId: string };

interface Bill {
  confirmation_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: Array<{ dish_id: string; dish_name: string; quantity: number; line_total: number }>;
  total_amount: number;
  estimated_eta_minutes: number;
}

function findBill(traces: ToolTraceItem[]): Bill | null {
  const trace = traces.findLast((t) => t.toolName === "preview_order" && t.result && !t.isError);
  return (trace?.result as Bill | undefined) ?? null;
}

function BillCard({ bill, budget }: { bill: Bill; budget: number }) {
  const warnings = [
    bill.total_amount > budget ? `This is over your usual ${rupees(budget)}.` : "",
    bill.total_amount > 2000 ? "It's above ₹2,000, so Genie will check with you twice." : ""
  ].filter(Boolean);
  return (
    <div className="max-w-md rounded-xl border border-line bg-surface p-4">
      <p className="font-display text-lg font-semibold">{bill.restaurant_name}</p>
      <ul className="my-3 space-y-2">
        {bill.items.map((item) => (
          <li key={item.dish_id} className="flex items-center gap-3">
            <DishPhoto dishName={item.dish_name} className="h-12 w-16 rounded-lg" />
            <span className="flex-1">{item.quantity} × {item.dish_name}</span>
            <span className="tabular-nums">{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-4 border-t border-line pt-2 font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{rupees(bill.total_amount)}</span>
      </p>
      <p className="mt-1 text-[15px] text-muted">
        About {bill.estimated_eta_minutes} min to {bill.delivery_address}
      </p>
      {warnings.length > 0 && (
        <div className="mt-3">
          <Notice tone="warning">{warnings.join(" ")}</Notice>
        </div>
      )}
    </div>
  );
}

interface ChatViewProps {
  token: string;
  user: UserProfile;
  entries: ChatEntry[];
  orders: Order[];
  context: ContextResponse | null;
  pending: PendingConfirmation | null;
  streaming: boolean;
  active: boolean;
  onSend: (text: string) => Promise<string | null>;
  onOrderChanged: (order: Order) => void;
}

export function ChatView({
  token,
  user,
  entries,
  orders,
  context,
  pending,
  streaming,
  active,
  onSend,
  onOrderChanged
}: ChatViewProps) {
  const [draft, setDraft] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("en-IN");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const send = async (text: string, spoken = false): Promise<void> => {
    if (!text.trim() || streaming) {
      return;
    }
    setDraft("");
    const reply = await onSend(text.trim());
    if (spoken && reply) {
      voice.speak(reply, voiceLanguage);
    }
  };

  const voice = useVoice((text, isFinal) => {
    setDraft(text);
    if (isFinal) {
      void send(text, true);
    }
  }, setVoiceError);

  const lastEntry = entries.at(-1);
  const currentReplyId = streaming ? entries.findLast((entry) => entry.kind === "genie")?.id : undefined;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [entries, pending?.confirmationId, active]);

  const usual = context?.preferences;
  const prompts = [
    { text: "Something spicy under ₹300, within 40 minutes", photo: "Chilli Paneer" },
    { text: "Kuch meetha chahiye, 200 ke andar", photo: "Gulab Jamun" },
    { text: `What's good for ${user.city} right now?`, photo: "Pav Bhaji" }
  ];
  const canConfirm = pending && !streaming && lastEntry?.kind === "genie" && !lastEntry.error;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Chat with Genie">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
          {context && !context.llmConfigured && (
            <Notice tone="warning">
              Genie can&apos;t chat yet because no language model key is set. You can still browse and order from Restaurants.
            </Notice>
          )}
          {entries.length === 0 && (
            <div className="pt-4 sm:pt-14">
              <h1 className="text-4xl text-balance sm:text-5xl">
                What would you like to eat, {user.name.split(" ")[0]}?
              </h1>
              {context && <p className="mt-3 max-w-xl text-lg text-muted">{context.suggestion.headline}</p>}
              <ul className="mt-8 divide-y divide-line border-y border-line">
                {usual && (
                  <li>
                    <button type="button" onClick={() => void send("Order my usual")} className="flex w-full items-center gap-4 py-3 text-left hover:text-brinjal">
                      <DishPhoto dishName={usual.usualItems[0]?.dishName ?? ""} className="h-16 w-24 rounded-lg" />
                      <span>
                      <span className="block font-semibold">Order my usual</span>
                      <span className="block text-muted">
                        {usual.usualItems.map((item) => `${item.quantity} × ${item.dishName}`).join(", ")} from {usual.favoriteRestaurantName}
                      </span>
                      </span>
                    </button>
                  </li>
                )}
                {prompts.map(({ text, photo }) => (
                  <li key={text}>
                    <button type="button" onClick={() => void send(text)} className="flex w-full items-center gap-4 py-3 text-left font-semibold hover:text-brinjal">
                      <DishPhoto dishName={photo} className="h-16 w-24 rounded-lg" />
                      {text}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {entries.map((entry) => {
            if (entry.kind === "user") {
              return (
                <p key={entry.id} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-brinjal px-4 py-2.5 whitespace-pre-wrap text-white">
                  {entry.content}
                </p>
              );
            }
            if (entry.kind === "order") {
              const order = orders.find((item) => item.id === entry.orderId);
              return order ? (
                <div key={entry.id} className="max-w-md rounded-xl border border-line bg-surface p-4">
                  <OrderTracker order={order} token={token} onChanged={onOrderChanged} />
                </div>
              ) : null;
            }
            const bill = findBill(entry.traces);
            const working = entry.id === currentReplyId;
            return (
              <div key={entry.id} className="max-w-2xl space-y-3">
                <ToolTrace traces={entry.traces} />
                {entry.content ? (
                  <RichText text={entry.content} />
                ) : (
                  working && entry.traces.length === 0 && <p className="thinking text-muted">Thinking…</p>
                )}
                {bill && !working && <BillCard bill={bill} budget={user.budget} />}
                {entry.error && <Notice tone="error">{entry.error}</Notice>}
              </div>
            );
          })}

          {canConfirm && (
            <button type="button" onClick={() => void send("Yes")} className="btn btn-order">
              {pending.highValuePrompted
                ? `Yes, I'm sure. Order for ${rupees(pending.totalAmount)}`
                : `Yes, order for ${rupees(pending.totalAmount)}`}
            </button>
          )}
          <div ref={bottom} className="scroll-mb-6" />
        </div>
      </div>

      <div className="border-t border-line bg-surface py-3">
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            voice.stop();
            void send(draft);
          }}
          className="mx-auto max-w-3xl px-4 sm:px-6"
        >
          {voiceError && <p role="alert" className="mb-2 text-[15px] text-nonveg">{voiceError}</p>}
          <div className="flex items-center gap-2">
            <input
              aria-label="Message Genie"
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={voice.listening ? "Listening…" : "Message Genie"}
              className="field min-h-12 min-w-0 flex-1"
            />
            {voice.supported && (
              <>
                <button
                  type="button"
                  aria-label={`Voice language: ${voiceLanguage === "en-IN" ? "English" : "Hindi"}. Switch.`}
                  onClick={() => setVoiceLanguage(voiceLanguage === "en-IN" ? "hi-IN" : "en-IN")}
                  className="grid h-12 w-10 place-items-center rounded-lg text-[15px] text-muted hover:bg-brinjal-soft"
                >
                  {voiceLanguage === "en-IN" ? "EN" : "हिं"}
                </button>
                <button
                  type="button"
                  disabled={streaming}
                  aria-label={voice.listening ? "Stop listening" : "Speak your order"}
                  onClick={() => {
                    setVoiceError(null);
                    if (voice.listening) {
                      voice.stop();
                    } else {
                      voice.listen(voiceLanguage);
                    }
                  }}
                  className={`grid size-12 shrink-0 place-items-center rounded-lg border ${voice.listening ? "border-nonveg bg-danger-soft text-nonveg" : "border-line hover:bg-brinjal-soft"}`}
                >
                  {voice.listening ? <Square className="size-5" /> : <Mic className="size-5" />}
                </button>
              </>
            )}
            <button type="submit" aria-label="Send" disabled={streaming || !draft.trim()} className="btn btn-primary size-12 shrink-0 p-0">
              <ArrowUp className="size-5" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
