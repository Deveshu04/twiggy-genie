"use client";

import type { Order, OrderStatus } from "@twiggy/shared";
import { useState } from "react";
import { cancelOrderApi } from "@/lib/api";
import { DishPhoto } from "./DishPhoto";
import { errorText, Notice, rupees } from "./ui";

const STAGES: ReadonlyArray<{ status: OrderStatus; label: string }> = [
  { status: "PLACED", label: "Order placed" },
  { status: "ACCEPTED", label: "Restaurant accepted" },
  { status: "PREPARING", label: "Being prepared" },
  { status: "OUT_FOR_DELIVERY", label: "On the way" },
  { status: "DELIVERED", label: "Delivered" }
];

export const statusLabel = (status: OrderStatus): string =>
  STAGES.find((stage) => stage.status === status)?.label ?? "Cancelled";

export const isActive = (order: Order): boolean =>
  order.status !== "DELIVERED" && order.status !== "CANCELLED";

export function OrderTracker({
  order,
  token,
  onChanged
}: {
  order: Order;
  token: string;
  onChanged: (order: Order) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stage = STAGES.findIndex(({ status }) => status === order.status);
  const canCancel = stage >= 0 && stage < 3;

  const cancel = async (): Promise<void> => {
    if (!window.confirm(`Cancel your order from ${order.restaurantName}?`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onChanged((await cancelOrderApi(token, order.id)).order);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        {order.items[0] && <DishPhoto dishName={order.items[0].dishName} className="size-14 rounded-lg" />}
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg leading-tight font-semibold" aria-live="polite">
            {statusLabel(order.status)}
          </p>
          <p className="text-[15px] text-muted">
            {order.restaurantName}, {rupees(order.totalAmount)}
          </p>
        </div>
        {isActive(order) && <p className="shrink-0 text-[15px]">About {order.etaMinutes} min</p>}
      </div>
      {stage >= 0 && (
        <div
          role="progressbar"
          aria-label="Order progress"
          aria-valuemin={1}
          aria-valuemax={STAGES.length}
          aria-valuenow={stage + 1}
          aria-valuetext={statusLabel(order.status)}
          className="flex gap-1"
        >
          {STAGES.map(({ status }, index) => (
            <span key={status} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${index <= stage ? "bg-brinjal" : "bg-line"}`} />
          ))}
        </div>
      )}
      <p className="text-[15px]">
        {order.items.map((item) => `${item.quantity} × ${item.dishName}`).join(", ")}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {canCancel && (
        <button type="button" disabled={busy} onClick={() => void cancel()} className="min-h-10 font-semibold text-nonveg underline underline-offset-4">
          Cancel order
        </button>
      )}
    </div>
  );
}
