import type { City } from "./schemas.js";

export type MealTimeSlot = "breakfast" | "lunch" | "evening_snacks" | "dinner" | "late_night";
export type WeatherCondition = "rain" | "hot" | "cool" | "mild";

export interface CityWeather {
  condition: WeatherCondition;
  temperatureCelsius: number;
}

export interface ContextualSuggestion {
  city: City;
  localTimeLabel: string;
  mealSlot: MealTimeSlot;
  weather: CityWeather | null;
  headline: string;
  recommendedCuisines: string[];
}

export const MEAL_SLOT_LABELS: Record<MealTimeSlot, string> = {
  breakfast: "breakfast",
  lunch: "lunch",
  evening_snacks: "an evening snack",
  dinner: "dinner",
  late_night: "a late-night bite"
};

const SLOT_CUISINES: Record<MealTimeSlot, string[]> = {
  breakfast: ["South Indian", "Healthy"],
  lunch: ["North Indian", "Biryani", "Healthy"],
  evening_snacks: ["Street Food", "Desserts"],
  dinner: ["Biryani", "North Indian", "Chinese"],
  late_night: ["Biryani", "Street Food", "Desserts"]
};

const WEATHER_CUISINES: Record<WeatherCondition, string[]> = {
  rain: ["Street Food", "Chinese"],
  hot: ["Healthy", "Desserts"],
  cool: ["North Indian", "Biryani"],
  mild: []
};

const WEATHER_PHRASES: Record<WeatherCondition, string> = {
  rain: "It's raining",
  hot: "It's hot out",
  cool: "It's cool out",
  mild: "Nice weather"
};

export function getTimeOfDaySlot(date: Date = new Date()): {
  mealSlot: MealTimeSlot;
  localTimeLabel: string;
} {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const hour = ist.getUTCHours();
  const localTimeLabel = `${String(hour).padStart(2, "0")}:${String(ist.getUTCMinutes()).padStart(2, "0")}`;
  const mealSlot: MealTimeSlot =
    hour >= 6 && hour < 11
      ? "breakfast"
      : hour >= 11 && hour < 16
        ? "lunch"
        : hour >= 16 && hour < 19
          ? "evening_snacks"
          : hour >= 19 && hour < 23
            ? "dinner"
            : "late_night";
  return { mealSlot, localTimeLabel };
}

export function classifyWeather(temperatureCelsius: number, precipitationMm: number): CityWeather {
  const rounded = Math.round(temperatureCelsius);
  const condition: WeatherCondition =
    precipitationMm > 0.1 ? "rain" : rounded >= 31 ? "hot" : rounded <= 20 ? "cool" : "mild";
  return { condition, temperatureCelsius: rounded };
}

export function getContextualSuggestion(
  city: City,
  date: Date = new Date(),
  weather: CityWeather | null = null
): ContextualSuggestion {
  const { mealSlot, localTimeLabel } = getTimeOfDaySlot(date);
  const recommendedCuisines = Array.from(
    new Set([...(weather ? WEATHER_CUISINES[weather.condition] : []), ...SLOT_CUISINES[mealSlot]])
  ).slice(0, 3);
  const opening = weather
    ? `${WEATHER_PHRASES[weather.condition]} in ${city} (${weather.temperatureCelsius}°C)`
    : `It's ${localTimeLabel} in ${city}`;
  return {
    city,
    localTimeLabel,
    mealSlot,
    weather,
    headline: `${opening}. Good for ${MEAL_SLOT_LABELS[mealSlot]}: ${recommendedCuisines.join(" or ")}.`,
    recommendedCuisines
  };
}
