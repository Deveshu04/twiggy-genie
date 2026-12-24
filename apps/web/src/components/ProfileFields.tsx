"use client";

import { ALLERGENS, CITIES, type City, type Diet } from "@twiggy/shared";
import { LocateFixed } from "lucide-react";
import { useState } from "react";

export interface ProfileDraft {
  name: string;
  city: City;
  address: string;
  diet: Diet;
  allergens: string[];
  budget: number;
  lat?: number;
  lng?: number;
}

const DIET_LABELS: Record<Diet, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Veg + egg",
  nonveg: "Everything"
};

export const allergenLabel = (allergen: string): string => {
  const text = allergen.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export const dietLabel = (diet: Diet): string => DIET_LABELS[diet];

export function ProfileFields({
  value,
  onChange
}: {
  value: ProfileDraft;
  onChange: (next: ProfileDraft) => void;
}) {
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const set = (patch: Partial<ProfileDraft>): void => onChange({ ...value, ...patch });

  const setCity = (city: City): void => {
    const next = { ...value, city };
    delete next.lat;
    delete next.lng;
    setLocationNote(null);
    onChange(next);
  };

  const locate = (): void => {
    setLocationNote("Finding you…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        set({ lat: coords.latitude, lng: coords.longitude });
        setLocationNote("Location added. Delivery times will use it.");
      },
      () => setLocationNote("Couldn't get your location. Delivery times will use the city centre.")
    );
  };

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block font-semibold">Name</span>
        <input required maxLength={100} autoComplete="name" className="field" value={value.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <label className="block">
          <span className="mb-1 block font-semibold">City</span>
          <select className="field" value={value.city} onChange={(e) => setCity(e.target.value as City)}>
            {CITIES.map((city) => (
              <option key={city}>{city}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block font-semibold">Delivery address</span>
          <input required minLength={3} maxLength={300} autoComplete="street-address" placeholder="Flat, street, area" className="field" value={value.address} onChange={(e) => set({ address: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
        <button type="button" onClick={locate} className="inline-flex min-h-10 items-center gap-2 font-semibold text-brinjal underline underline-offset-4">
          <LocateFixed className="size-4" />
          Use my location for delivery times
        </button>
        {locationNote && <span role="status" className="text-muted">{locationNote}</span>}
      </div>
      <fieldset>
        <legend className="mb-1 font-semibold">What do you eat?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(DIET_LABELS) as Diet[]).map((diet) => (
            <label key={diet} className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-line px-2 text-center text-[15px] leading-tight has-checked:border-brinjal has-checked:bg-brinjal has-checked:font-semibold has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brinjal">
              <input type="radio" name="diet" className="sr-only" checked={value.diet === diet} onChange={() => set({ diet })} />
              {DIET_LABELS[diet]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-semibold">Allergies</legend>
        <p className="mb-1 text-[15px] text-muted">Dishes with these can&apos;t be added to your cart.</p>
        <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-4">
          {ALLERGENS.map((allergen) => (
            <label key={allergen} className="flex min-h-10 cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-brinjal"
                checked={value.allergens.includes(allergen)}
                onChange={(e) =>
                  set({
                    allergens: e.target.checked
                      ? [...value.allergens, allergen]
                      : value.allergens.filter((item) => item !== allergen)
                  })
                }
              />
              {allergenLabel(allergen)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="block font-semibold">Usual budget per order (₹)</span>
        <input required type="number" min={50} max={100000} className="field mt-1 max-w-40" value={value.budget || ""} onChange={(e) => set({ budget: Number(e.target.value) })} />
      </label>
    </div>
  );
}
