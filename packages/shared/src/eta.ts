import { CITIES, type City } from "./schemas.js";

export interface CityCenter {
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const CITY_CENTERS: Record<City, CityCenter> = {
  Bengaluru: {
    lat: 12.968,
    lng: 77.5871,
    defaultAddress: "MG Road, Indiranagar Sector, Bengaluru"
  },
  Mumbai: {
    lat: 19.059,
    lng: 72.8782,
    defaultAddress: "Bandra Kurla Complex, Mumbai"
  },
  Delhi: {
    lat: 28.6225,
    lng: 77.2146,
    defaultAddress: "Connaught Place, New Delhi"
  },
  Hyderabad: {
    lat: 17.3892,
    lng: 78.4804,
    defaultAddress: "Banjara Hills Road No 12, Hyderabad"
  },
  Chennai: {
    lat: 13.0689,
    lng: 80.2747,
    defaultAddress: "T. Nagar, Chennai"
  },
  Pune: {
    lat: 18.5116,
    lng: 73.8745,
    defaultAddress: "FC Road, Shivajinagar, Pune"
  }
};

const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune"
};

export function normalizeCity(raw: string): City | null {
  const key = raw.trim().toLowerCase();
  if (key in CITY_ALIASES) {
    return CITY_ALIASES[key] ?? null;
  }
  const exact = CITIES.find((city) => city.toLowerCase() === key);
  return exact ?? null;
}

export function getCityCenter(city: City): CityCenter {
  return CITY_CENTERS[city];
}

export function haversineDistanceKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * sinLng * sinLng;
  const distance = 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
  return Math.round(distance * 100) / 100;
}

export function calculateTravelMinutes(distanceKm: number): number {
  return Math.max(4, Math.round(distanceKm * 2.2));
}

export function calculateEtaMinutes(prepMinutes: number, travelMinutes: number): number {
  return prepMinutes + travelMinutes;
}
