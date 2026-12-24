"use client";

import { Flame, Plus } from "lucide-react";
import type { SearchDishItem } from "@/lib/api";
import { DishPhoto } from "./DishPhoto";
import { rupees, VegMark } from "./ui";

export function DishRow({
  dish,
  closed = false,
  busy,
  onAdd
}: {
  dish: SearchDishItem;
  closed?: boolean;
  busy: boolean;
  onAdd: () => void;
}) {
  const blocked = !dish.safeForUser;
  return (
    <li className="flex items-center gap-3 py-3">
      <DishPhoto dishName={dish.name} className={`size-20 rounded-lg sm:h-20 sm:w-28 ${blocked ? "opacity-50 grayscale" : ""}`} />
      <div className={`min-w-0 flex-1 ${blocked ? "opacity-60" : ""}`}>
        <div className="flex items-start gap-2">
          <span className="mt-1"><VegMark type={dish.vegType} /></span>
          <span className="leading-snug font-semibold">{dish.name}</span>
        </div>
        <p className="ml-6 flex flex-wrap items-center gap-x-3 text-[15px] text-muted">
          <span className="text-ink tabular-nums">{rupees(dish.price)}</span>
          <span>{dish.etaMinutes} min</span>
          <span aria-label={`Rated ${dish.rating} out of 5`}>★ {dish.rating}</span>
          <span role="img" className="inline-flex items-center" aria-label={`Spice ${dish.spiceLevel} out of 5`}>
            {Array.from({ length: dish.spiceLevel }, (_, index) => (
              <Flame key={index} className="size-3.5 text-nonveg" aria-hidden="true" />
            ))}
          </span>
        </p>
        {dish.allergens.length > 0 && !blocked && (
          <p className="ml-6 text-[15px] text-muted">Contains {dish.allergens.join(", ").replaceAll("_", " ")}</p>
        )}
      </div>
      {blocked ? (
        <span className="max-w-32 text-right text-[15px] text-nonveg">{dish.safetyBlocks.join(". ")}</span>
      ) : (
        <button type="button" disabled={busy || closed} onClick={onAdd} aria-label={`Add ${dish.name}`} className="btn btn-quiet shrink-0">
          <Plus className="size-4" />
          Add
        </button>
      )}
    </li>
  );
}
