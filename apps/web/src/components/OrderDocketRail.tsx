"use client";

import type { CartView, GroupOrder, Order, OrderPreview, UserProfile } from "@twiggy/shared";
import { Minus, Plus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import {
  ApiClientError,
  clearCartApi,
  closeGroupApi,
  openGroupApi,
  patchCartItemApi,
  placeOrderApi,
  previewOrderApi
} from "@/lib/api";
import { CopyButton } from "./ConnectDialog";
import { DishPhoto } from "./DishPhoto";
import { isActive, OrderTracker, statusLabel } from "./OrderTracker";
import { errorText, Notice, rupees, VegMark } from "./ui";

interface OrderDocketRailProps {
  token: string;
  user: UserProfile;
  cart: CartView;
  orders: Order[];
  group: GroupOrder | null;
  onCartChanged: (cart: CartView) => void;
  onOrderChanged: (order: Order) => void;
  onGroupChanged: (group: GroupOrder | null) => void;
}

export function OrderDocketRail({
  token,
  user,
  cart,
  orders,
  group,
  onCartChanged,
  onOrderChanged,
  onGroupChanged
}: OrderDocketRailProps) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [askedAgain, setAskedAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cartKey = cart.items.map((item) => `${item.dishId}:${item.quantity}`).join();
  useEffect(() => {
    setPreview(null);
    setAskedAgain(false);
    setError(null);
  }, [cartKey, user]);

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const setQuantity = (dishId: string, quantity: number): Promise<void> =>
    run(async () => onCartChanged((await patchCartItemApi(token, dishId, quantity)).cart));

  const placeOrder = (confirmationId: string): Promise<void> =>
    run(async () => {
      try {
        onOrderChanged((await placeOrderApi(token, confirmationId, askedAgain)).order);
      } catch (err) {
        if (err instanceof ApiClientError && err.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
          setAskedAgain(true);
          return;
        }
        throw err;
      }
    });

  const groupLink = group ? `${window.location.origin}/g/${group.code}` : "";
  const activeOrders = orders.filter(isActive);
  const pastOrders = orders.filter((order) => !isActive(order)).slice(0, 5);

  return (
    <div className="space-y-8 p-5">
      <section aria-labelledby="cart-heading">
        <div className="flex items-center justify-between">
          <h2 id="cart-heading" className="text-2xl">Your cart</h2>
          {cart.items.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(async () => onCartChanged((await clearCartApi(token)).cart))}
              className="min-h-10 text-[15px] text-muted underline underline-offset-4 hover:text-ink"
            >
              Empty cart
            </button>
          )}
        </div>

        {cart.items.length === 0 ? (
          <p className="mt-2 text-muted">Nothing here yet. Ask Genie for something, or browse restaurants.</p>
        ) : (
          <>
            <p className="text-muted">
              From {cart.restaurantName}, about {cart.estimatedEtaMinutes} min
            </p>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {cart.items.map((item) => (
                <li key={item.dishId} className="flex gap-3 py-3">
                  <DishPhoto dishName={item.dishName} className="size-16 rounded-lg" />
                  <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <span className="mt-1"><VegMark type={item.vegType} /></span>
                    <span className="flex-1 leading-snug font-semibold">{item.dishName}</span>
                    <span className="tabular-nums">{rupees(item.lineTotal)}</span>
                  </div>
                  <div className="mt-1 ml-6 flex items-center gap-1">
                    <button type="button" disabled={busy} aria-label={`Remove one ${item.dishName}`} onClick={() => void setQuantity(item.dishId, item.quantity - 1)} className="grid size-9 place-items-center rounded-lg border border-line hover:bg-brinjal-soft">
                      <Minus className="size-4" />
                    </button>
                    <span className="w-9 text-center font-semibold tabular-nums" aria-label={`Quantity ${item.quantity}`}>{item.quantity}</span>
                    <button type="button" disabled={busy} aria-label={`Add one ${item.dishName}`} onClick={() => void setQuantity(item.dishId, item.quantity + 1)} className="grid size-9 place-items-center rounded-lg border border-line hover:bg-brinjal-soft">
                      <Plus className="size-4" />
                    </button>
                  </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-baseline justify-between">
              <span>Total, free delivery</span>
              <span className="font-display text-2xl font-semibold tabular-nums">{rupees(cart.totalAmount)}</span>
            </div>

            <div className="mt-3 space-y-3">
              {cart.exceedsUserBudget && (
                <Notice tone="warning">This is over your usual {rupees(user.budget)}.</Notice>
              )}
              {error && <Notice tone="error">{error}</Notice>}
              {preview ? (
                <div className="space-y-3">
                  <p>Deliver to <strong>{preview.deliveryAddress}</strong></p>
                  {askedAgain && (
                    <Notice tone="warning">
                      This order is above ₹2,000. Are you sure you want to pay {rupees(preview.totalAmount)}?
                    </Notice>
                  )}
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => { setPreview(null); setAskedAgain(false); }} className="btn btn-quiet">
                      Back
                    </button>
                    <button type="button" disabled={busy} onClick={() => void placeOrder(preview.confirmationId)} className="btn btn-order flex-1">
                      {askedAgain ? `Yes, order for ${rupees(preview.totalAmount)}` : "Place order"}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" disabled={busy} onClick={() => void run(async () => setPreview((await previewOrderApi(token)).preview))} className="btn btn-primary w-full">
                  Review order
                </button>
              )}
            </div>
          </>
        )}
      </section>

      {(group || cart.restaurantId) && (
        <section aria-labelledby="group-heading" className="border-t border-line pt-5">
          <h2 id="group-heading" className="text-lg">Order with friends</h2>
          {group ? (
            <div className="mt-1 space-y-3">
              <p className="text-[15px] text-muted">
                Anyone with the link can add dishes from {group.restaurantName}. Only you can place the order.
              </p>
              {group.contributions.length > 0 && (
                <ul className="space-y-1">
                  {group.contributions.map((item) => (
                    <li key={item.id}>
                      <strong>{item.memberName}</strong> added {item.quantity} × {item.dishName}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <CopyButton text={groupLink} label="Copy link" />
                <button type="button" disabled={busy} onClick={() => void run(async () => { await closeGroupApi(token); onGroupChanged(null); })} className="btn btn-quiet">
                  Stop sharing
                </button>
              </div>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => void run(async () => onGroupChanged((await openGroupApi(token)).group))} className="btn btn-quiet mt-2">
              <Users className="size-4" />
              Share this cart
            </button>
          )}
          {cart.items.length === 0 && error && <Notice tone="error">{error}</Notice>}
        </section>
      )}

      {orders.length > 0 && (
        <section aria-labelledby="orders-heading" className="border-t border-line pt-5">
          <h2 id="orders-heading" className="text-lg">Your orders</h2>
          <div className="mt-3 space-y-5">
            {activeOrders.map((order) => (
              <OrderTracker key={order.id} order={order} token={token} onChanged={onOrderChanged} />
            ))}
            {pastOrders.length > 0 && (
              <ul className="space-y-3">
                {pastOrders.map((order) => (
                  <li key={order.id} className="flex justify-between gap-3">
                    <span>
                      <span className="block font-semibold">{order.restaurantName}</span>
                      <span className="block text-[15px] text-muted">
                        {statusLabel(order.status)},{" "}
                        {new Date(order.placedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      </span>
                    </span>
                    <span className="tabular-nums">{rupees(order.totalAmount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
