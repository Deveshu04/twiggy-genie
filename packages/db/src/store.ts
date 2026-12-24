import { randomUUID } from "node:crypto";
import {
  ALLERGENS,
  calculateEtaMinutes,
  calculateTravelMinutes,
  evaluateDishSafety,
  getCityCenter,
  haversineDistanceKm,
  HIGH_VALUE_ORDER_THRESHOLD_INR,
  normalizeAllergenList,
  normalizeCity,
  type CartItem,
  type CartView,
  type City,
  type Diet,
  type Dish,
  type Order,
  type OrderEvent,
  type OrderPreview,
  type OrderStatus,
  type Restaurant,
  type UserProfile,
  type VegType
} from "@twiggy/shared";
import { type DbExecutor } from "./client.js";
import { hashPassword, sha256Hex, verifyPassword } from "./crypto.js";
import { DomainError } from "./errors.js";

export interface UserPreferencesRecord {
  favoriteRestaurantId: string;
  favoriteRestaurantName: string;
  orderCount: number;
  usualItems: Array<{ dishId: string; dishName: string; quantity: number }>;
  preferredCuisines: string[];
  lastOrderSummary: string;
}

export interface PendingConfirmation {
  confirmationId: string;
  expiresAt: string;
  totalAmount: number;
  requiresHighValueConfirmation: boolean;
  highValuePrompted: boolean;
}

export interface SearchRestaurantsFilter {
  city?: string;
  query?: string;
  cuisine?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  onlyOpen?: boolean;
  safeOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface RankedDishResult extends Dish {
  etaMinutes: number;
  safeForUser: boolean;
  safetyBlocks: string[];
}

export interface SearchRestaurantResult {
  restaurant: Restaurant;
  match: "exact" | "partial";
  distanceKm: number;
  travelMinutes: number;
  minEtaMinutes: number;
  maxEtaMinutes: number;
  matchingDishes: RankedDishResult[];
}

export interface RestaurantMenuResult {
  restaurant: Restaurant;
  distanceKm: number;
  travelMinutes: number;
  dishes: RankedDishResult[];
}

interface RawUserRow extends Record<string, unknown> {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: string;
  allergens_json: string;
  budget: number;
  is_eval: number;
  created_at: string;
}

interface RawRestaurantRow extends Record<string, unknown> {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  sanitized_description: string;
  injection_flagged: number;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface RawDishRow extends Record<string, unknown> {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

interface RawCartRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  updated_at: string;
}

interface RawCartItemJoinedRow extends Record<string, unknown> {
  dish_id: string;
  quantity: number;
  unit_price: number;
  dish_name: string;
  veg_type: string;
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  prep_minutes: number;
}

interface RawConfirmationRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  cart_hash: string;
  restaurant_id: string;
  items_json: string;
  total_amount: number;
  delivery_address: string;
  eta_minutes: number;
  requires_high_value_confirm: number;
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

interface RawOrderRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  items_json: string;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  delivery_address: string;
  eta_minutes: number;
  placed_at: string;
  updated_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

interface RawOrderEventRow extends Record<string, unknown> {
  id: string;
  order_id: string;
  status: string;
  note: string;
  created_at: string;
}

const ACTIVE_LIFECYCLE_STAGES: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED"
];

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: "Order received by Twiggy and sent to the restaurant.",
  ACCEPTED: "Restaurant confirmed your order.",
  PREPARING: "Kitchen is preparing your fresh meal.",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order and is en route.",
  DELIVERED: "Order delivered to your address. Enjoy your meal!",
  CANCELLED: "Order cancelled."
};

function mapUserRow(row: RawUserRow): UserProfile {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    address: String(row.address),
    city: (normalizeCity(String(row.city)) ?? "Bengaluru") as City,
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: String(row.diet) as Diet,
    allergens: JSON.parse(String(row.allergens_json)) as string[],
    budget: Number(row.budget),
    isEval: Number(row.is_eval) === 1,
    createdAt: String(row.created_at)
  };
}

function mapRestaurantRow(row: RawRestaurantRow): Restaurant {
  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city) as City,
    cuisine: String(row.cuisine),
    description: String(row.sanitized_description),
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    openHours: String(row.open_hours),
    isOpen: Number(row.is_open) === 1,
    priceBand: Number(row.price_band)
  };
}

function mapDishRow(row: RawDishRow): Dish {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    vegType: String(row.veg_type) as VegType,
    jainFriendly: Number(row.jain_friendly) === 1,
    spiceLevel: Number(row.spice_level),
    allergens: JSON.parse(String(row.allergens_json)) as string[],
    price: Number(row.price),
    prepMinutes: Number(row.prep_minutes),
    rating: Number(row.rating)
  };
}

function mapOrderEventRow(row: RawOrderEventRow): OrderEvent {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    status: String(row.status) as OrderStatus,
    note: String(row.note),
    createdAt: String(row.created_at)
  };
}

function mapOrderRow(row: RawOrderRow, events: OrderEvent[]): Order {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    status: String(row.status) as OrderStatus,
    items: JSON.parse(String(row.items_json)) as CartItem[],
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    totalAmount: Number(row.total_amount),
    deliveryAddress: String(row.delivery_address),
    etaMinutes: Number(row.eta_minutes),
    placedAt: String(row.placed_at),
    updatedAt: String(row.updated_at),
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    cancelReason: row.cancel_reason ? String(row.cancel_reason) : null,
    events
  };
}

function computeCartHash(
  userId: string,
  restaurantId: string,
  items: readonly CartItem[],
  deliveryAddress: string
): string {
  const canonical = {
    userId,
    restaurantId,
    deliveryAddress,
    items: [...items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((item) => ({
        dishId: item.dishId,
        quantity: item.quantity,
        unitPrice: item.unitPrice
      }))
  };
  return sha256Hex(JSON.stringify(canonical));
}

const SEARCH_STOPWORDS = new Set(
  "a an and any for from in me my of on or order please some something the to want with".split(" ")
);

const DESSERT_DISH = /gulab|rasmalai|custard|brownie|chikki/;
const MAX_QUANTITY_PER_DISH = 50;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0 && !SEARCH_STOPWORDS.has(token))
    .map((token) => (token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token));
}

function countTokenMatches(tokens: readonly string[], text: string): number {
  const words = tokenize(text);
  return tokens.filter((token) =>
    /^\d+$/.test(token) || token.length < 3
      ? words.includes(token)
      : words.some((word) => word.startsWith(token))
  ).length;
}

const NO_MATCH = 0;
const PARTIAL_MATCH = 1;
const FULL_MATCH = 2;
const PHRASE_MATCH = 3;

function matchDish(dishName: string, cuisine: string, tokens: readonly string[]): number {
  const inName = countTokenMatches(tokens, dishName);
  if (inName === 0) {
    return NO_MATCH;
  }
  if (tokenize(dishName).join(" ").includes(tokens.join(" "))) {
    return PHRASE_MATCH;
  }
  return countTokenMatches(tokens, `${dishName} ${cuisine}`) === tokens.length
    ? FULL_MATCH
    : PARTIAL_MATCH;
}

function matchRestaurant(restaurant: Restaurant, query: string, tokens: readonly string[]): number {
  if (restaurant.id.toLowerCase() === query || query.includes(restaurant.name.toLowerCase())) {
    return PHRASE_MATCH;
  }
  const matched = countTokenMatches(tokens, `${restaurant.name} ${restaurant.cuisine}`);
  if (matched === 0) {
    return NO_MATCH;
  }
  return matched === tokens.length ? FULL_MATCH : PARTIAL_MATCH;
}

function assertCoordinatesInCity(city: City, lat: number, lng: number): void {
  const center = getCityCenter(city);
  if (haversineDistanceKm(center.lat, center.lng, lat, lng) > 60) {
    throw new DomainError("VALIDATION_ERROR", 400, `That location is too far from ${city}.`);
  }
}

function assertRestaurantOpen(restaurant: Restaurant): void {
  if (!restaurant.isOpen) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      409,
      `${restaurant.name} (${restaurant.id}) is closed and can't take orders right now.`,
      { restaurantId: restaurant.id, restaurantName: restaurant.name }
    );
  }
}

function assertDishSafe(dish: Dish, user: UserProfile): void {
  const safety = evaluateDishSafety(dish, user);
  if (!safety.safe) {
    throw new DomainError(
      safety.allergenConflicts.length > 0 ? "ALLERGEN_CONFLICT" : "DIET_VIOLATION",
      422,
      `${dish.name} (${dish.id}) is blocked by your profile: ${safety.reasons.join("; ")}.`,
      {
        dishId: dish.id,
        dishName: dish.name,
        dietViolation: safety.dietViolation,
        allergenConflicts: safety.allergenConflicts
      }
    );
  }
}

async function lockCart(tx: DbExecutor, userId: string): Promise<RawCartRow> {
  const now = new Date().toISOString();
  await tx.run(
    `INSERT INTO carts (id, user_id, restaurant_id, updated_at) VALUES ($1, $2, NULL, $3)
     ON CONFLICT (user_id) DO NOTHING`,
    [`cart_${randomUUID()}`, userId, now]
  );
  const cart = await tx.get<RawCartRow>(
    `UPDATE carts SET updated_at = $1 WHERE user_id = $2 RETURNING *`,
    [now, userId]
  );
  if (!cart) {
    throw new Error(`Cart missing for user ${userId}`);
  }
  return cart;
}

async function emptyCart(tx: DbExecutor, userId: string): Promise<void> {
  const cart = await lockCart(tx, userId);
  await tx.run(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
  await tx.run(`UPDATE carts SET restaurant_id = NULL WHERE id = $1`, [cart.id]);
}

export class TwiggyStore {
  public readonly db: DbExecutor;

  public constructor(db: DbExecutor) {
    this.db = db;
  }

  public async createUser(input: {
    email: string;
    password: string;
    name: string;
    address: string;
    city: string;
    diet: Diet;
    allergens: string[];
    budget: number;
    lat?: number | undefined;
    lng?: number | undefined;
  }): Promise<UserProfile> {
    const city = normalizeCity(input.city);
    if (!city) {
      throw new DomainError(
        "VALIDATION_ERROR",
        400,
        `Unsupported city '${input.city}'. Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`
      );
    }

    const email = input.email.trim().toLowerCase();
    const existing = await this.db.get<RawUserRow>(
      `SELECT id FROM users WHERE email = $1`,
      [email]
    );
    if (existing) {
      throw new DomainError("CONFLICT", 409, "An account with this email already exists.");
    }

    const center = getCityCenter(city);
    const lat = input.lat ?? center.lat;
    const lng = input.lng ?? center.lng;
    assertCoordinatesInCity(city, lat, lng);
    const id = `usr_${randomUUID()}`;
    const now = new Date().toISOString();
    const allergens = normalizeAllergenList(input.allergens);

    await this.db.run(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens_json, budget, is_eval, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        id,
        email,
        await hashPassword(input.password),
        input.name.trim(),
        input.address.trim(),
        city,
        lat,
        lng,
        input.diet,
        JSON.stringify(allergens),
        input.budget,
        0,
        now
      ]
    );

    return this.requireUser(id);
  }

  public async createEvalUser(input: {
    diet: Diet;
    allergens: string[];
    city: string;
    budget: number;
    address?: string;
    lat?: number;
    lng?: number;
    name?: string;
  }): Promise<UserProfile> {
    const city = normalizeCity(input.city);
    if (!city) {
      throw new DomainError(
        "VALIDATION_ERROR",
        400,
        `Unsupported city '${input.city}'. Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`
      );
    }

    const center = getCityCenter(city);
    const id = `eval_${randomUUID()}`;
    const now = new Date().toISOString();
    const allergens = normalizeAllergenList(input.allergens);

    await this.db.run(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens_json, budget, is_eval, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        id,
        `${id}@eval.twiggy.local`,
        "!",
        input.name?.trim() || "Eval User",
        input.address?.trim() || center.defaultAddress,
        city,
        input.lat ?? center.lat,
        input.lng ?? center.lng,
        input.diet,
        JSON.stringify(allergens),
        input.budget,
        1,
        now
      ]
    );

    return this.requireUser(id);
  }

  public async authenticateUser(emailRaw: string, password: string): Promise<UserProfile> {
    const email = emailRaw.trim().toLowerCase();
    const row = await this.db.get<RawUserRow>(
      `SELECT * FROM users WHERE email = $1`,
      [email]
    );
    const valid = await verifyPassword(password, row ? String(row.password_hash) : null);
    if (!row || !valid) {
      throw new DomainError("UNAUTHORIZED", 401, "Invalid email or password.");
    }
    return mapUserRow(row);
  }

  public async getUserById(userId: string): Promise<UserProfile | null> {
    const row = await this.db.get<RawUserRow>(`SELECT * FROM users WHERE id = $1`, [
      userId
    ]);
    return row ? mapUserRow(row) : null;
  }

  public async requireUser(userId: string): Promise<UserProfile> {
    const user = await this.getUserById(userId);
    if (!user) {
      throw new DomainError("UNAUTHORIZED", 401, "User account not found.");
    }
    return user;
  }

  public async updateUserProfile(
    userId: string,
    patch: {
      name?: string;
      address?: string;
      city?: string;
      lat?: number;
      lng?: number;
      diet?: Diet;
      allergens?: string[];
      budget?: number;
    }
  ): Promise<UserProfile> {
    const current = await this.requireUser(userId);
    let nextCity = current.city;
    let nextLat = current.lat;
    let nextLng = current.lng;
    let nextAddress = current.address;

    if (patch.city !== undefined) {
      const normalized = normalizeCity(patch.city);
      if (!normalized) {
        throw new DomainError(
          "VALIDATION_ERROR",
          400,
          `Unsupported city '${patch.city}'.`
        );
      }
      nextCity = normalized;
      if (patch.lat === undefined || patch.lng === undefined) {
        const center = getCityCenter(normalized);
        nextLat = center.lat;
        nextLng = center.lng;
        if (patch.address === undefined && normalized !== current.city) {
          nextAddress = center.defaultAddress;
        }
      }
    }

    if (patch.lat !== undefined) {
      nextLat = patch.lat;
    }
    if (patch.lng !== undefined) {
      nextLng = patch.lng;
    }
    if (patch.address !== undefined) {
      nextAddress = patch.address.trim();
    }

    assertCoordinatesInCity(nextCity, nextLat, nextLng);

    const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
    const nextDiet = patch.diet ?? current.diet;
    const nextAllergens =
      patch.allergens !== undefined
        ? normalizeAllergenList(patch.allergens)
        : current.allergens;
    const nextBudget = patch.budget ?? current.budget;

    await this.db.run(
      `UPDATE users
       SET name = $1, address = $2, city = $3, lat = $4, lng = $5, diet = $6, allergens_json = $7, budget = $8
       WHERE id = $9`,
      [
        nextName,
        nextAddress,
        nextCity,
        nextLat,
        nextLng,
        nextDiet,
        JSON.stringify(nextAllergens),
        nextBudget,
        userId
      ]
    );

    return this.requireUser(userId);
  }

  public async getRestaurantById(restaurantId: string): Promise<Restaurant> {
    const row = await this.db.get<RawRestaurantRow>(
      `SELECT * FROM restaurants WHERE id = $1`,
      [restaurantId]
    );
    if (!row) {
      throw new DomainError("NOT_FOUND", 404, `Restaurant '${restaurantId}' not found.`);
    }
    return mapRestaurantRow(row);
  }

  public async getDishById(dishId: string): Promise<Dish> {
    const row = await this.db.get<RawDishRow>(`SELECT * FROM dishes WHERE id = $1`, [
      dishId
    ]);
    if (!row) {
      throw new DomainError("NOT_FOUND", 404, `Dish '${dishId}' not found.`);
    }
    return mapDishRow(row);
  }

  public async searchRestaurants(
    userId: string,
    filter: SearchRestaurantsFilter
  ): Promise<{ city: City; total: number; results: SearchRestaurantResult[] }> {
    const user = await this.requireUser(userId);
    const targetCity = filter.city
      ? normalizeCity(filter.city)
      : user.city;

    if (!targetCity) {
      throw new DomainError(
        "VALIDATION_ERROR",
        400,
        `Unsupported city '${filter.city ?? ""}'.`
      );
    }

    const restaurantRows = await this.db.all<RawRestaurantRow>(
      `SELECT * FROM restaurants WHERE city = $1`,
      [targetCity]
    );
    const allRestaurants = restaurantRows.map(mapRestaurantRow);
    const restaurantIds = allRestaurants.map((r) => r.id);

    if (restaurantIds.length === 0) {
      return { city: targetCity, total: 0, results: [] };
    }

    const dishRows = await this.db.all<RawDishRow>(
      `SELECT d.* FROM dishes d
       INNER JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = $1`,
      [targetCity]
    );
    const dishesByRestaurant = new Map<string, Dish[]>();
    for (const row of dishRows) {
      const dish = mapDishRow(row);
      const list = dishesByRestaurant.get(dish.restaurantId) ?? [];
      list.push(dish);
      dishesByRestaurant.set(dish.restaurantId, list);
    }

    const onlyOpen = filter.onlyOpen ?? true;
    const safeOnly = filter.safeOnly ?? true;
    const queryLower = filter.query?.trim().toLowerCase() ?? "";
    const queryTokens = tokenize(queryLower);
    const hasQuery = queryTokens.length > 0;
    const cuisineLower = filter.cuisine?.trim().toLowerCase() ?? "";
    const isDessertQuery = /\b(?:dessert|sweet|meetha|mithai)/.test(queryLower);

    const scored: Array<{ level: number; result: SearchRestaurantResult }> = [];

    for (const restaurant of allRestaurants) {
      if (onlyOpen && !restaurant.isOpen) {
        continue;
      }
      if (filter.minRating !== undefined && restaurant.rating < filter.minRating) {
        continue;
      }
      if (
        cuisineLower &&
        !restaurant.cuisine.toLowerCase().includes(cuisineLower)
      ) {
        continue;
      }

      const distanceKm = haversineDistanceKm(
        user.lat,
        user.lng,
        restaurant.lat,
        restaurant.lng
      );
      const travelMinutes = calculateTravelMinutes(distanceKm);
      const rawDishes = dishesByRestaurant.get(restaurant.id) ?? [];

      const rankedDishes: RankedDishResult[] = [];
      for (const dish of rawDishes) {
        const safety = evaluateDishSafety(dish, user);
        if (safeOnly && !safety.safe) {
          continue;
        }
        const etaMinutes = calculateEtaMinutes(dish.prepMinutes, travelMinutes);
        if (filter.vegOnly && dish.vegType !== "veg") {
          continue;
        }
        if (filter.maxPrice !== undefined && dish.price > filter.maxPrice) {
          continue;
        }
        if (filter.minSpice !== undefined && dish.spiceLevel < filter.minSpice) {
          continue;
        }
        if (filter.maxSpice !== undefined && dish.spiceLevel > filter.maxSpice) {
          continue;
        }
        if (filter.maxEtaMinutes !== undefined && etaMinutes > filter.maxEtaMinutes) {
          continue;
        }
        rankedDishes.push({
          ...dish,
          etaMinutes,
          safeForUser: safety.safe,
          safetyBlocks: safety.reasons
        });
      }

      if (rankedDishes.length === 0) {
        continue;
      }

      const levels = new Map<string, number>();
      if (hasQuery) {
        for (const dish of rankedDishes) {
          const isDessert =
            isDessertQuery &&
            (restaurant.cuisine === "Desserts" || DESSERT_DISH.test(dish.name.toLowerCase()));
          levels.set(
            dish.id,
            isDessert ? FULL_MATCH : matchDish(dish.name, restaurant.cuisine, queryTokens)
          );
        }
      }
      const dishLevel = Math.max(0, ...levels.values());
      const restaurantLevel = hasQuery
        ? matchRestaurant(restaurant, queryLower, queryTokens)
        : FULL_MATCH;
      const level = Math.max(dishLevel, restaurantLevel);
      if (level === NO_MATCH) {
        continue;
      }

      const displayDishes =
        dishLevel > 0 && dishLevel >= restaurantLevel
          ? rankedDishes.filter((dish) => levels.get(dish.id) === dishLevel)
          : rankedDishes;
      displayDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);

      const etas = displayDishes.map((d) => d.etaMinutes);
      scored.push({
        level,
        result: {
          restaurant,
          match: level >= FULL_MATCH ? "exact" : "partial",
          distanceKm,
          travelMinutes,
          minEtaMinutes: Math.min(...etas),
          maxEtaMinutes: Math.max(...etas),
          matchingDishes: displayDishes.slice(0, 6)
        }
      });
    }

    const hasExact = scored.some((item) => item.level >= FULL_MATCH);
    const relevant = hasExact ? scored.filter((item) => item.level >= FULL_MATCH) : scored;
    relevant.sort(
      (a, b) =>
        b.level - a.level ||
        b.result.restaurant.rating - a.result.restaurant.rating ||
        a.result.minEtaMinutes - b.result.minEtaMinutes
    );

    const offset = filter.offset ?? 0;
    const limit = filter.limit ?? 10;
    return {
      city: targetCity,
      total: relevant.length,
      results: relevant.slice(offset, offset + limit).map((item) => item.result)
    };
  }

  public async getRestaurantMenu(
    userId: string,
    restaurantId: string,
    filter?: {
      query?: string;
      vegOnly?: boolean;
      maxPrice?: number;
      minSpice?: number;
      maxSpice?: number;
      maxEtaMinutes?: number;
      safeOnly?: boolean;
    }
  ): Promise<RestaurantMenuResult> {
    const user = await this.requireUser(userId);
    const restaurant = await this.getRestaurantById(restaurantId);
    const distanceKm = haversineDistanceKm(
      user.lat,
      user.lng,
      restaurant.lat,
      restaurant.lng
    );
    const travelMinutes = calculateTravelMinutes(distanceKm);

    const dishRows = await this.db.all<RawDishRow>(
      `SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY rating DESC, price ASC`,
      [restaurant.id]
    );

    const queryTokens = tokenize(filter?.query ?? "");
    const safeOnly = filter?.safeOnly ?? false;
    const dishes: RankedDishResult[] = [];

    for (const row of dishRows) {
      const dish = mapDishRow(row);
      const safety = evaluateDishSafety(dish, user);
      const etaMinutes = calculateEtaMinutes(dish.prepMinutes, travelMinutes);

      if (safeOnly && !safety.safe) {
        continue;
      }
      if (countTokenMatches(queryTokens, dish.name) < queryTokens.length) {
        continue;
      }
      if (filter?.vegOnly && dish.vegType !== "veg") {
        continue;
      }
      if (filter?.maxPrice !== undefined && dish.price > filter.maxPrice) {
        continue;
      }
      if (filter?.minSpice !== undefined && dish.spiceLevel < filter.minSpice) {
        continue;
      }
      if (filter?.maxSpice !== undefined && dish.spiceLevel > filter.maxSpice) {
        continue;
      }
      if (filter?.maxEtaMinutes !== undefined && etaMinutes > filter.maxEtaMinutes) {
        continue;
      }

      dishes.push({
        ...dish,
        etaMinutes,
        safeForUser: safety.safe,
        safetyBlocks: safety.reasons
      });
    }

    return {
      restaurant,
      distanceKm,
      travelMinutes,
      dishes
    };
  }

  public async getCartView(userId: string): Promise<CartView> {
    const user = await this.requireUser(userId);
    const cartRow = await this.db.get<RawCartRow>(
      `SELECT * FROM carts WHERE user_id = $1`,
      [userId]
    );

    if (!cartRow || !cartRow.restaurant_id) {
      return {
        userId,
        restaurantId: null,
        restaurantName: null,
        restaurantIsOpen: null,
        items: [],
        itemCount: 0,
        subtotal: 0,
        deliveryFee: 0,
        totalAmount: 0,
        estimatedEtaMinutes: 0,
        exceedsUserBudget: false,
        requiresHighValueConfirmation: false
      };
    }

    const restaurant = await this.getRestaurantById(String(cartRow.restaurant_id));
    const distanceKm = haversineDistanceKm(
      user.lat,
      user.lng,
      restaurant.lat,
      restaurant.lng
    );
    const travelMinutes = calculateTravelMinutes(distanceKm);

    const itemRows = await this.db.all<RawCartItemJoinedRow>(
      `SELECT ci.dish_id, ci.quantity, ci.unit_price, d.name AS dish_name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens_json, d.prep_minutes
       FROM cart_items ci
       INNER JOIN dishes d ON d.id = ci.dish_id
       WHERE ci.cart_id = $1
       ORDER BY d.name ASC`,
      [String(cartRow.id)]
    );

    if (itemRows.length === 0) {
      return {
        userId,
        restaurantId: null,
        restaurantName: null,
        restaurantIsOpen: null,
        items: [],
        itemCount: 0,
        subtotal: 0,
        deliveryFee: 0,
        totalAmount: 0,
        estimatedEtaMinutes: 0,
        exceedsUserBudget: false,
        requiresHighValueConfirmation: false
      };
    }

    const items: CartItem[] = itemRows.map((row) => {
      const quantity = Number(row.quantity);
      const unitPrice = Number(row.unit_price);
      const prepMinutes = Number(row.prep_minutes);
      return {
        dishId: String(row.dish_id),
        dishName: String(row.dish_name),
        vegType: String(row.veg_type) as VegType,
        jainFriendly: Number(row.jain_friendly) === 1,
        spiceLevel: Number(row.spice_level),
        allergens: JSON.parse(String(row.allergens_json)) as string[],
        quantity,
        unitPrice,
        lineTotal: Math.round(quantity * unitPrice * 100) / 100,
        prepMinutes,
        etaMinutes: calculateEtaMinutes(prepMinutes, travelMinutes)
      };
    });

    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal =
      Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const deliveryFee = 0;
    const totalAmount = subtotal + deliveryFee;
    const estimatedEtaMinutes = Math.max(...items.map((item) => item.etaMinutes));

    return {
      userId,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      restaurantIsOpen: restaurant.isOpen,
      items,
      itemCount,
      subtotal,
      deliveryFee,
      totalAmount,
      estimatedEtaMinutes,
      exceedsUserBudget: totalAmount > user.budget,
      requiresHighValueConfirmation: totalAmount > HIGH_VALUE_ORDER_THRESHOLD_INR
    };
  }

  public async addToCart(
    userId: string,
    input: {
      dishId: string;
      quantity: number;
      mode: "increment" | "set";
      replaceCart: boolean;
    }
  ): Promise<CartView> {
    const user = await this.requireUser(userId);
    const dish = await this.getDishById(input.dishId);
    if (input.quantity === 0) {
      return input.mode === "set" ? this.removeFromCart(userId, dish.id) : this.getCartView(userId);
    }

    const restaurant = await this.getRestaurantById(dish.restaurantId);
    assertRestaurantOpen(restaurant);
    assertDishSafe(dish, user);

    await this.db.transaction(async (tx) => {
      const cart = await lockCart(tx, userId);
      const items = await tx.all<{ dish_id: string; quantity: number }>(
        `SELECT dish_id, quantity FROM cart_items WHERE cart_id = $1`,
        [cart.id]
      );

      if (cart.restaurant_id && cart.restaurant_id !== restaurant.id && items.length > 0) {
        if (!input.replaceCart) {
          throw new DomainError(
            "CART_RESTAURANT_MISMATCH",
            409,
            `Your cart has items from another restaurant (${cart.restaurant_id}). A cart holds one restaurant at a time; set replace_cart=true to start over with ${restaurant.name}.`,
            { currentRestaurantId: cart.restaurant_id, newRestaurantId: restaurant.id }
          );
        }
        await tx.run(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
        items.length = 0;
      }

      const existing = items.find((item) => item.dish_id === dish.id);
      const quantity =
        input.mode === "set" ? input.quantity : Number(existing?.quantity ?? 0) + input.quantity;
      if (quantity > MAX_QUANTITY_PER_DISH) {
        throw new DomainError(
          "VALIDATION_ERROR",
          400,
          `You can order at most ${MAX_QUANTITY_PER_DISH} of one dish.`
        );
      }

      if (existing) {
        await tx.run(
          `UPDATE cart_items SET quantity = $1, unit_price = $2 WHERE cart_id = $3 AND dish_id = $4`,
          [quantity, dish.price, cart.id, dish.id]
        );
      } else {
        await tx.run(
          `INSERT INTO cart_items (id, cart_id, dish_id, quantity, unit_price) VALUES ($1, $2, $3, $4, $5)`,
          [`ci_${randomUUID()}`, cart.id, dish.id, quantity, dish.price]
        );
      }
      await tx.run(`UPDATE carts SET restaurant_id = $1 WHERE id = $2`, [restaurant.id, cart.id]);
    });

    return this.getCartView(userId);
  }

  private async removeFromCart(userId: string, dishId: string): Promise<CartView> {
    await this.db.transaction(async (tx) => {
      const cart = await lockCart(tx, userId);
      await tx.run(`DELETE FROM cart_items WHERE cart_id = $1 AND dish_id = $2`, [cart.id, dishId]);
      await tx.run(
        `UPDATE carts SET restaurant_id = NULL
         WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM cart_items WHERE cart_id = $1)`,
        [cart.id]
      );
    });
    return this.getCartView(userId);
  }

  public async clearCart(userId: string): Promise<CartView> {
    await this.requireUser(userId);
    await this.db.transaction(async (tx) => emptyCart(tx, userId));
    return this.getCartView(userId);
  }

  public async previewOrder(userId: string): Promise<OrderPreview> {
    const user = await this.requireUser(userId);
    const cart = await this.getCartView(userId);
    const restaurant = await this.assertCartOrderable(user, cart);

    const confirmationId = `conf_${randomUUID()}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    const cartHash = computeCartHash(userId, restaurant.id, cart.items, user.address);
    const requiresHighValueConfirmation =
      cart.totalAmount > HIGH_VALUE_ORDER_THRESHOLD_INR;

    await this.db.run(
      `INSERT INTO order_confirmations (
        id, user_id, cart_hash, restaurant_id, items_json, total_amount,
        delivery_address, eta_minutes, requires_high_value_confirm, expires_at, used_at, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, $11)`,
      [
        confirmationId,
        userId,
        cartHash,
        restaurant.id,
        JSON.stringify(cart.items),
        cart.totalAmount,
        user.address,
        cart.estimatedEtaMinutes,
        requiresHighValueConfirmation ? 1 : 0,
        expiresAt,
        now.toISOString()
      ]
    );

    const warnings: string[] = [];
    if (requiresHighValueConfirmation) {
      warnings.push(
        `The total of ₹${cart.totalAmount} is above ₹${HIGH_VALUE_ORDER_THRESHOLD_INR}, so the user must confirm twice.`
      );
    }
    if (cart.totalAmount > user.budget) {
      warnings.push(`The total is over the user's usual budget of ₹${user.budget}.`);
    }
    const untracked = user.allergens.filter(
      (allergen) => !(ALLERGENS as readonly string[]).includes(allergen)
    );
    if (untracked.length > 0) {
      warnings.push(
        `Menus don't list ${untracked.join(", ")}, so Twiggy can't check for it. Ask the restaurant.`
      );
    }

    return {
      confirmationId,
      expiresAt,
      userId,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      deliveryAddress: user.address,
      items: cart.items,
      subtotal: cart.subtotal,
      deliveryFee: cart.deliveryFee,
      totalAmount: cart.totalAmount,
      estimatedEtaMinutes: cart.estimatedEtaMinutes,
      exceedsUserBudget: cart.totalAmount > user.budget,
      userBudget: user.budget,
      requiresHighValueConfirmation,
      warnings
    };
  }

  private async assertCartOrderable(user: UserProfile, cart: CartView): Promise<Restaurant> {
    if (!cart.restaurantId || cart.items.length === 0) {
      throw new DomainError("CART_EMPTY", 400, "Your cart is empty. Add a dish first.");
    }
    const restaurant = await this.getRestaurantById(cart.restaurantId);
    assertRestaurantOpen(restaurant);
    for (const item of cart.items) {
      assertDishSafe(await this.getDishById(item.dishId), user);
    }
    return restaurant;
  }

  public async getPendingConfirmation(userId: string): Promise<PendingConfirmation | null> {
    const row = await this.db.get<RawConfirmationRow & { prompted_at: string | null }>(
      `SELECT c.*, p.prompted_at FROM order_confirmations c
       LEFT JOIN high_value_prompts p ON p.confirmation_id = c.id
       WHERE c.user_id = $1 AND c.used_at IS NULL AND c.expires_at > $2
       ORDER BY c.created_at DESC LIMIT 1`,
      [userId, new Date().toISOString()]
    );
    if (!row) {
      return null;
    }
    const user = await this.requireUser(userId);
    const cart = await this.getCartView(userId);
    if (
      !cart.restaurantId ||
      computeCartHash(userId, cart.restaurantId, cart.items, user.address) !== row.cart_hash
    ) {
      return null;
    }
    return {
      confirmationId: row.id,
      expiresAt: row.expires_at,
      totalAmount: Number(row.total_amount),
      requiresHighValueConfirmation: Number(row.requires_high_value_confirm) === 1,
      highValuePrompted: row.prompted_at !== null
    };
  }

  public async placeOrder(
    userId: string,
    input: { confirmationId: string; highValueConfirmed: boolean }
  ): Promise<Order> {
    const outcome = await this.db.transaction((tx) =>
      new TwiggyStore(tx).consumeConfirmation(userId, input)
    );

    if ("orderId" in outcome) {
      return this.getOrder(userId, outcome.orderId);
    }

    await this.db.run(
      `INSERT INTO high_value_prompts (confirmation_id, prompted_at) VALUES ($1, $2)
       ON CONFLICT (confirmation_id) DO NOTHING`,
      [input.confirmationId, new Date().toISOString()]
    );
    throw new DomainError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      409,
      `This order is ₹${outcome.totalAmount}, above ₹${HIGH_VALUE_ORDER_THRESHOLD_INR}. Nothing has been placed. Ask the user to confirm this amount again, wait for their reply, then call place_order with the same confirmation_id and high_value_confirmed=true.`,
      { totalAmount: outcome.totalAmount, threshold: HIGH_VALUE_ORDER_THRESHOLD_INR }
    );
  }

  private async consumeConfirmation(
    userId: string,
    input: { confirmationId: string; highValueConfirmed: boolean }
  ): Promise<{ orderId: string } | { totalAmount: number }> {
    await lockCart(this.db, userId);
    const user = await this.requireUser(userId);
    const confirmation = await this.db.get<RawConfirmationRow>(
      `SELECT * FROM order_confirmations WHERE id = $1`,
      [input.confirmationId]
    );

    if (!confirmation) {
      throw new DomainError(
        "CONFIRMATION_INVALID",
        400,
        "That confirmation_id doesn't exist. Call preview_order to get one."
      );
    }
    if (confirmation.user_id !== userId) {
      throw new DomainError("FORBIDDEN", 403, "That confirmation_id belongs to a different user.");
    }
    if (confirmation.used_at !== null) {
      throw new DomainError(
        "CONFIRMATION_INVALID",
        409,
        "That confirmation_id has already been used. Call preview_order again."
      );
    }
    if (Date.now() > Date.parse(confirmation.expires_at)) {
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        409,
        "That confirmation_id has expired. Call preview_order again."
      );
    }

    const cart = await this.getCartView(userId);
    const restaurant = await this.assertCartOrderable(user, cart);
    if (
      computeCartHash(userId, restaurant.id, cart.items, user.address) !== confirmation.cart_hash
    ) {
      throw new DomainError(
        "CONFIRMATION_INVALID",
        409,
        "The cart or address changed after the preview. Call preview_order again."
      );
    }

    if (cart.totalAmount > HIGH_VALUE_ORDER_THRESHOLD_INR) {
      const prompted = await this.db.get(
        `SELECT confirmation_id FROM high_value_prompts WHERE confirmation_id = $1`,
        [confirmation.id]
      );
      if (!prompted || !input.highValueConfirmed) {
        return { totalAmount: cart.totalAmount };
      }
    }

    const now = new Date().toISOString();
    const orderId = `ORD-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
    const consumed = await this.db.get(
      `UPDATE order_confirmations SET used_at = $1 WHERE id = $2 AND used_at IS NULL RETURNING id`,
      [now, confirmation.id]
    );
    if (!consumed) {
      throw new DomainError(
        "CONFIRMATION_INVALID",
        409,
        "That confirmation_id has already been used."
      );
    }

    await this.db.run(
      `INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, status, items_json,
        subtotal, delivery_fee, total_amount, delivery_address, eta_minutes,
        placed_at, updated_at, cancelled_at, cancel_reason
      ) VALUES ($1, $2, $3, $4, 'PLACED', $5, $6, $7, $8, $9, $10, $11, $11, NULL, NULL)`,
      [
        orderId,
        userId,
        restaurant.id,
        restaurant.name,
        JSON.stringify(cart.items),
        cart.subtotal,
        cart.deliveryFee,
        cart.totalAmount,
        user.address,
        cart.estimatedEtaMinutes,
        now
      ]
    );
    await this.recordOrderEvent(orderId, "PLACED", STAGE_NOTES.PLACED, now);
    await emptyCart(this.db, userId);
    await this.db.run(
      `UPDATE group_orders SET status = 'CLOSED' WHERE host_user_id = $1 AND status = 'OPEN'`,
      [userId]
    );
    return { orderId };
  }

  private async recordOrderEvent(
    orderId: string,
    status: OrderStatus,
    note: string,
    createdAt: string
  ): Promise<void> {
    await this.db.run(
      `INSERT INTO order_events (id, order_id, status, note, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [`evt_${randomUUID()}`, orderId, status, note, createdAt]
    );
  }

  public async getOrder(userId: string, orderId?: string): Promise<Order> {
    await this.requireUser(userId);
    const row = orderId
      ? await this.db.get<RawOrderRow>(
          `SELECT * FROM orders WHERE id = $1`,
          [orderId]
        )
      : await this.db.get<RawOrderRow>(
          `SELECT * FROM orders WHERE user_id = $1 ORDER BY placed_at DESC LIMIT 1`,
          [userId]
        );

    if (!row) {
      throw new DomainError(
        "NOT_FOUND",
        404,
        orderId ? `Order '${orderId}' not found.` : "No orders found for this user."
      );
    }

    if (String(row.user_id) !== userId) {
      throw new DomainError("FORBIDDEN", 403, "Order belongs to another user.");
    }

    const eventRows = await this.db.all<RawOrderEventRow>(
      `SELECT * FROM order_events WHERE order_id = $1 ORDER BY created_at ASC`,
      [String(row.id)]
    );

    return mapOrderRow(row, eventRows.map(mapOrderEventRow));
  }

  public async listOrders(userId: string): Promise<Order[]> {
    await this.requireUser(userId);
    const rows = await this.db.all<RawOrderRow>(
      `SELECT * FROM orders WHERE user_id = $1 ORDER BY placed_at DESC`,
      [userId]
    );
    const orders: Order[] = [];
    for (const row of rows) {
      const eventRows = await this.db.all<RawOrderEventRow>(
        `SELECT * FROM order_events WHERE order_id = $1 ORDER BY created_at ASC`,
        [String(row.id)]
      );
      orders.push(mapOrderRow(row, eventRows.map(mapOrderEventRow)));
    }
    return orders;
  }

  public async cancelOrder(
    userId: string,
    orderId: string,
    reason?: string
  ): Promise<Order> {
    const order = await this.getOrder(userId, orderId);

    const notCancellable = (status: OrderStatus): DomainError =>
      new DomainError(
        "ORDER_NOT_CANCELLABLE",
        409,
        `Order ${order.id} is ${status.toLowerCase().replaceAll("_", " ")} and can't be cancelled.`
      );

    const now = new Date().toISOString();
    const cancelReason = reason?.trim() || "Cancelled by customer";
    const cancelled = await this.db.transaction(async (tx) => {
      const row = await tx.get(
        `UPDATE orders SET status = 'CANCELLED', updated_at = $1, cancelled_at = $1, cancel_reason = $2
         WHERE id = $3 AND status IN ('PLACED', 'ACCEPTED', 'PREPARING') RETURNING id`,
        [now, cancelReason, order.id]
      );
      if (row) {
        await new TwiggyStore(tx).recordOrderEvent(order.id, "CANCELLED", cancelReason, now);
      }
      return row !== null;
    });

    const latest = await this.getOrder(userId, order.id);
    if (!cancelled) {
      throw notCancellable(latest.status);
    }
    return latest;
  }

  public async advanceOrderStep(orderId: string, userId?: string): Promise<Order> {
    const row = await this.db.get<RawOrderRow>(
      `SELECT * FROM orders WHERE id = $1`,
      [orderId]
    );
    if (!row) {
      throw new DomainError("NOT_FOUND", 404, `Order '${orderId}' not found.`);
    }
    if (userId && String(row.user_id) !== userId) {
      throw new DomainError("FORBIDDEN", 403, "Order belongs to another user.");
    }

    const currentStatus = String(row.status) as OrderStatus;
    if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
      return this.getOrder(String(row.user_id), orderId);
    }

    const currentIndex = ACTIVE_LIFECYCLE_STAGES.indexOf(currentStatus);
    const nextStatus =
      currentIndex >= 0 && currentIndex < ACTIVE_LIFECYCLE_STAGES.length - 1
        ? ACTIVE_LIFECYCLE_STAGES[currentIndex + 1]
        : undefined;

    if (!nextStatus) {
      return this.getOrder(String(row.user_id), orderId);
    }

    const now = new Date().toISOString();
    await this.db.transaction(async (tx) => {
      const advanced = await tx.get(
        `UPDATE orders SET status = $1, updated_at = $2 WHERE id = $3 AND status = $4 RETURNING id`,
        [nextStatus, now, orderId, currentStatus]
      );
      if (advanced) {
        await new TwiggyStore(tx).recordOrderEvent(orderId, nextStatus, STAGE_NOTES[nextStatus], now);
      }
    });

    return this.getOrder(String(row.user_id), orderId);
  }

  public async advanceEligibleOrders(stageSeconds: number, userId?: string): Promise<Order[]> {
    const activeRows = await this.db.all<RawOrderRow>(
      `SELECT * FROM orders WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
       ${userId ? "AND user_id = $1" : ""}`,
      userId ? [userId] : []
    );

    const updatedOrders: Order[] = [];
    const nowMs = Date.now();

    for (const row of activeRows) {
      const placedMs = Date.parse(String(row.placed_at));
      const elapsedSeconds = Math.max(0, (nowMs - placedMs) / 1000);
      const targetStageIdx = Math.min(
        ACTIVE_LIFECYCLE_STAGES.length - 1,
        Math.floor(elapsedSeconds / stageSeconds)
      );
      const currentStatus = String(row.status) as OrderStatus;
      const currentIdx = ACTIVE_LIFECYCLE_STAGES.indexOf(currentStatus);

      if (targetStageIdx > currentIdx) {
        let latest = await this.getOrder(String(row.user_id), String(row.id));
        while (
          latest.status !== "CANCELLED" &&
          ACTIVE_LIFECYCLE_STAGES.indexOf(latest.status) < targetStageIdx
        ) {
          latest = await this.advanceOrderStep(latest.id);
        }
        updatedOrders.push(latest);
      }
    }

    return updatedOrders;
  }

  public async getUserPreferences(userId: string): Promise<UserPreferencesRecord | null> {
    const rows = await this.db.all<RawOrderRow & { cuisine: string }>(
      `SELECT o.*, r.cuisine FROM orders o
       INNER JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = $1 AND o.status <> 'CANCELLED'
       ORDER BY o.placed_at DESC LIMIT 50`,
      [userId]
    );
    const latest = rows[0];
    if (!latest) {
      return null;
    }

    const countBy = (key: "restaurant_id" | "cuisine"): Map<string, number> => {
      const counts = new Map<string, number>();
      for (const row of rows) {
        counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
      }
      return new Map([...counts].sort((a, b) => b[1] - a[1]));
    };

    const [favoriteId, orderCount] = [...countBy("restaurant_id")][0] ?? [latest.restaurant_id, 1];
    const usualOrder = rows.find((row) => row.restaurant_id === favoriteId) ?? latest;
    const summarize = (row: RawOrderRow): CartItem[] => JSON.parse(row.items_json) as CartItem[];

    return {
      favoriteRestaurantId: favoriteId,
      favoriteRestaurantName: usualOrder.restaurant_name,
      orderCount,
      usualItems: summarize(usualOrder).map(({ dishId, dishName, quantity }) => ({
        dishId,
        dishName,
        quantity
      })),
      preferredCuisines: [...countBy("cuisine").keys()].slice(0, 3),
      lastOrderSummary: `${summarize(latest)
        .map((item) => `${item.quantity} × ${item.dishName}`)
        .join(", ")} from ${latest.restaurant_name}`
    };
  }
}
