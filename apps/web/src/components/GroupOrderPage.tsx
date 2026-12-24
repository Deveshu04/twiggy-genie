"use client";

import { useCallback, useEffect, useState } from "react";
import { addGroupItemApi, fetchGroupApi, type PublicGroup, type SearchDishItem } from "@/lib/api";
import { DishRow } from "./DishRow";
import { errorText, Logo, Notice } from "./ui";

const NAME_KEY = "twiggy_group_name";

export function GroupOrderPage({ code }: { code: string }) {
  const [group, setGroup] = useState<PublicGroup | null>(null);
  const [dishes, setDishes] = useState<SearchDishItem[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const res = await fetchGroupApi(code);
    setGroup(res.group);
    setDishes(res.dishes);
  }, [code]);

  useEffect(() => {
    setName(localStorage.getItem(NAME_KEY) ?? "");
    refresh().catch((err: unknown) => setError(errorText(err)));
    const timer = setInterval(() => void refresh().catch(() => undefined), 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  const add = async (dishId: string): Promise<void> => {
    if (!name.trim()) {
      setError("Add your name first, so your friend knows who ordered what.");
      document.getElementById("guest-name")?.focus();
      return;
    }
    localStorage.setItem(NAME_KEY, name.trim());
    setBusy(true);
    setError(null);
    try {
      setGroup((await addGroupItemApi(code, { name: name.trim(), dishId })).group);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto min-h-dvh max-w-3xl px-4 py-5 sm:px-6">
      <Logo />
      {!group ? (
        <div className="mt-8">
          {error ? <Notice tone="error">{error}</Notice> : <p className="text-muted">Opening the group order…</p>}
        </div>
      ) : (
        <>
          <h1 className="mt-8 text-4xl text-balance">Add to {group.hostName}&apos;s order from {group.restaurantName}</h1>
          <p className="mt-2 text-muted">
            {group.status === "OPEN"
              ? `Only dishes that suit ${group.hostName}'s diet and allergies are listed. ${group.hostName} places the order.`
              : "This group order is closed, so no more dishes can be added."}
          </p>
          {group.contributions.length > 0 && (
            <ul className="mt-5 space-y-1 border-l-2 border-brinjal pl-4" aria-label="Added so far">
              {group.contributions.map((item) => (
                <li key={item.id}><strong>{item.memberName}</strong> added {item.quantity} × {item.dishName}</li>
              ))}
            </ul>
          )}
          {group.status === "OPEN" && (
            <>
              <div className="sticky top-0 z-10 mt-5 space-y-2 border-b border-line bg-canvas py-3">
                <label className="flex items-center gap-3">
                  <span className="shrink-0 font-semibold">Your name</span>
                  <input id="guest-name" maxLength={40} className="field max-w-xs" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                {error && <Notice tone="error">{error}</Notice>}
              </div>
              <ul className="divide-y divide-line">
                {dishes.map((dish) => (
                  <DishRow key={dish.id} dish={dish} busy={busy} onAdd={() => void add(dish.id)} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
