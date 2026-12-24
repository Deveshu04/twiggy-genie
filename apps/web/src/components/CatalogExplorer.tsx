"use client";

import { CUISINES, type CartView, type UserProfile } from "@twiggy/shared";
import { ArrowLeft, Search } from "lucide-react";
import { useEffect, useState } from "react";
import {
  addToCartApi,
  ApiClientError,
  fetchMenuApi,
  searchRestaurantsApi,
  type SearchRestaurantHit
} from "@/lib/api";
import { baseDishName } from "@/lib/dish-photo";
import { DishPhoto } from "./DishPhoto";
import { DishRow } from "./DishRow";
import { errorText, Notice, rupees } from "./ui";

type Menu = Awaited<ReturnType<typeof fetchMenuApi>>;

const EMPTY_FILTERS = { cuisine: "", maxPrice: "", maxEta: "", minRating: "", vegOnly: false, onlyOpen: true };

function FilterSelect({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: string;
  options: ReadonlyArray<readonly [value: string, text: string]>;
  onChange: (value: string) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`min-h-10 rounded-lg border bg-surface px-2 ${value ? "border-brinjal font-semibold" : "border-line"}`}>
      <option value="">{label}</option>
      {options.map(([key, text]) => (
        <option key={key} value={key}>{text}</option>
      ))}
    </select>
  );
}

export function CatalogExplorer({
  token,
  user,
  onCartChanged
}: {
  token: string;
  user: UserProfile;
  onCartChanged: (cart: CartView) => void;
}) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [results, setResults] = useState<SearchRestaurantHit[] | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      searchRestaurantsApi(token, {
        ...(query.trim() ? { query: query.trim() } : {}),
        ...(filters.cuisine ? { cuisine: filters.cuisine } : {}),
        ...(filters.maxPrice ? { maxPrice: Number(filters.maxPrice) } : {}),
        ...(filters.maxEta ? { maxEtaMinutes: Number(filters.maxEta) } : {}),
        ...(filters.minRating ? { minRating: Number(filters.minRating) } : {}),
        vegOnly: filters.vegOnly,
        onlyOpen: filters.onlyOpen,
        limit: 30
      })
        .then((res) => {
          if (!stale) {
            setResults(res.results);
            setError(null);
          }
        })
        .catch((err: unknown) => {
          if (!stale) {
            setError(errorText(err));
          }
        });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [token, user, query, filters]);

  useEffect(() => setMenu(null), [user]);

  const openMenu = async (restaurantId: string): Promise<void> => {
    setError(null);
    setAdded(null);
    try {
      setMenu(await fetchMenuApi(token, restaurantId));
    } catch (err) {
      setError(errorText(err));
    }
  };

  const addDish = async (dishId: string, name: string, replaceCart = false): Promise<void> => {
    setBusy(true);
    setError(null);
    setAdded(null);
    try {
      onCartChanged((await addToCartApi(token, { dishId, replaceCart })).cart);
      setAdded(`${name} added to your cart.`);
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        err.code === "CART_RESTAURANT_MISMATCH" &&
        window.confirm("Your cart has dishes from another restaurant. Empty it and add this instead?")
      ) {
        await addDish(dishId, name, true);
        return;
      }
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const status = (
    <div className="space-y-2 empty:hidden" aria-live="polite">
      {error && <Notice tone="error">{error}</Notice>}
      {added && <Notice>{added}</Notice>}
    </div>
  );

  if (menu) {
    const { restaurant } = menu;
    const dishes = [...menu.dishes].sort((a, b) => Number(b.safeForUser) - Number(a.safeForUser));
    return (
      <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
        <button type="button" onClick={() => setMenu(null)} className="mb-3 inline-flex min-h-10 items-center gap-2 font-semibold text-brinjal">
          <ArrowLeft className="size-4" />
          All restaurants
        </button>
        <div className="mb-4 grid h-32 grid-cols-3 gap-1 overflow-hidden rounded-xl sm:h-44">
          {[...new Set(dishes.map((dish) => baseDishName(dish.name)))].slice(0, 3).map((name) => (
            <DishPhoto key={name} dishName={name} className="h-full" />
          ))}
        </div>
        <h1 className="text-3xl">{restaurant.name}</h1>
        <p className="mt-1 text-muted">{restaurant.description}</p>
        <p className="mt-1 mb-4">
          ★ {restaurant.rating}, {menu.distanceKm.toFixed(1)} km away, open {restaurant.openHours.replace("-", " to ")}
        </p>
        {!restaurant.isOpen && <Notice tone="warning">This restaurant is closed and can&apos;t take orders right now.</Notice>}
        <div className="sticky top-0 z-10 bg-canvas py-1">{status}</div>
        <ul className="divide-y divide-line">
          {dishes.map((dish) => (
            <DishRow key={dish.id} dish={dish} busy={busy} closed={!restaurant.isOpen} onAdd={() => void addDish(dish.id, dish.name)} />
          ))}
        </ul>
      </div>
    );
  }

  const partial = results?.length && results.every((hit) => hit.match === "partial");
  return (
    <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
      <h1 className="text-3xl">Restaurants in {user.city}</h1>
      <div className="relative mt-4">
        <Search className="pointer-events-none absolute top-3.5 left-3 size-5 text-muted" />
        <input type="search" aria-label="Search dishes or restaurants" placeholder="Search dishes or restaurants" value={query} onChange={(e) => setQuery(e.target.value)} className="field min-h-12 pl-10" />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <FilterSelect label="Any cuisine" value={filters.cuisine} options={CUISINES.map((c) => [c, c] as const)} onChange={(cuisine) => setFilters({ ...filters, cuisine })} />
        <FilterSelect label="Any price" value={filters.maxPrice} options={[["150", "Under ₹150"], ["200", "Under ₹200"], ["300", "Under ₹300"], ["500", "Under ₹500"]]} onChange={(maxPrice) => setFilters({ ...filters, maxPrice })} />
        <FilterSelect label="Any time" value={filters.maxEta} options={[["30", "Within 30 min"], ["45", "Within 45 min"], ["60", "Within 60 min"]]} onChange={(maxEta) => setFilters({ ...filters, maxEta })} />
        <FilterSelect label="Any rating" value={filters.minRating} options={[["4", "4 and above"], ["4.5", "4.5 and above"]]} onChange={(minRating) => setFilters({ ...filters, minRating })} />
        {(user.diet === "nonveg" || user.diet === "eggetarian") && (
          <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1">
            <input type="checkbox" className="size-4 accent-brinjal" checked={filters.vegOnly} onChange={(e) => setFilters({ ...filters, vegOnly: e.target.checked })} />
            Veg only
          </label>
        )}
        <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1">
          <input type="checkbox" className="size-4 accent-brinjal" checked={filters.onlyOpen} onChange={(e) => setFilters({ ...filters, onlyOpen: e.target.checked })} />
          Open now
        </label>
      </div>
      <div className="mt-4">{status}</div>

      {results === null ? (
        !error && <p className="py-6 text-muted">Loading restaurants…</p>
      ) : results.length === 0 ? (
        <div className="py-8">
          <p className="font-semibold">Nothing matches that and is safe for you to eat.</p>
          <button type="button" className="btn btn-quiet mt-3" onClick={() => { setQuery(""); setFilters(EMPTY_FILTERS); }}>
            Clear search and filters
          </button>
        </div>
      ) : (
        <>
          {partial && <p className="mt-2 text-muted">No exact match for “{query.trim()}”. These are close.</p>}
          <ul className="mt-2 divide-y divide-line">
            {results.map(({ restaurant, minEtaMinutes, matchingDishes }) => (
              <li key={restaurant.id}>
                <button type="button" onClick={() => void openMenu(restaurant.id)} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-lg px-3 py-4 text-left hover:bg-brinjal-soft">
                  <DishPhoto dishName={matchingDishes[0]?.name ?? ""} className="size-24 rounded-xl sm:w-32" />
                  <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-xl font-semibold">{restaurant.name}</span>
                    <span className="shrink-0">{restaurant.isOpen ? `From ${minEtaMinutes} min` : "Closed"}</span>
                  </span>
                  <span className="block text-muted">{restaurant.cuisine}, ★ {restaurant.rating}</span>
                  <span className="mt-1 block">
                    {matchingDishes.slice(0, 3).map((dish) => `${dish.name} ${rupees(dish.price)}`).join(", ")}
                  </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <a href="/credits" className="mt-6 inline-block text-[15px] text-muted underline underline-offset-4">Photo credits</a>
        </>
      )}
    </div>
  );
}
