import { classifyWeather, getCityCenter, type City, type CityWeather } from "@twiggy/shared";

const CACHE_MS = 30 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 60 * 1000;
const TIMEOUT_MS = 2000;

const cache = new Map<City, { weather: CityWeather | null; expiresAt: number }>();

interface OpenMeteoResponse {
  current?: { temperature_2m?: number; precipitation?: number };
}

async function fetchCityWeather(city: City): Promise<CityWeather | null> {
  const { lat, lng } = getCityCenter(city);
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) }
    );
    const { current } = (await res.json()) as OpenMeteoResponse;
    return typeof current?.temperature_2m === "number"
      ? classifyWeather(current.temperature_2m, current.precipitation ?? 0)
      : null;
  } catch {
    return null;
  }
}

export async function getCityWeather(city: City): Promise<CityWeather | null> {
  if (process.env.WEATHER_ENABLED === "false") {
    return null;
  }
  const cached = cache.get(city);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.weather;
  }
  const weather = await fetchCityWeather(city);
  cache.set(city, {
    weather,
    expiresAt: Date.now() + (weather ? CACHE_MS : RETRY_AFTER_FAILURE_MS)
  });
  return weather;
}
