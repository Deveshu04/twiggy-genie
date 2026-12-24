import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  getCityCenter,
  sanitizeCatalogText,
  type City,
  type VegType
} from "@twiggy/shared";
import type { DbExecutor } from "./client.js";
import { hashPassword } from "./crypto.js";

interface DatasetRestaurant {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface DatasetDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function resolveDatasetDir(customDir?: string): string {
  if (customDir) {
    return customDir;
  }
  if (process.env.DATASET_DIR) {
    return resolve(process.env.DATASET_DIR);
  }
  const candidates = [
    resolve(process.cwd(), "dataset/twiggy_genie_v1"),
    resolve(process.cwd(), "../../dataset/twiggy_genie_v1"),
    resolve(process.cwd(), "../dataset/twiggy_genie_v1")
  ];
  for (const candidate of candidates) {
    try {
      readFileSync(resolve(candidate, "restaurants.json"), "utf8");
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error("Could not locate dataset/twiggy_genie_v1 directory.");
}

export async function seedDatabase(
  db: DbExecutor,
  options?: { datasetDir?: string; seedDemoUser?: boolean }
): Promise<{ restaurantsCount: number; dishesCount: number; flaggedCount: number }> {
  const dir = resolveDatasetDir(options?.datasetDir);
  const restaurants = JSON.parse(
    readFileSync(resolve(dir, "restaurants.json"), "utf8")
  ) as DatasetRestaurant[];
  const dishes = JSON.parse(
    readFileSync(resolve(dir, "dishes.json"), "utf8")
  ) as DatasetDish[];

  const existingRow = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM restaurants`
  );
  const existingDishesRow = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM dishes`
  );

  let flaggedCount = 0;

  if (
    Number(existingRow?.cnt ?? 0) !== restaurants.length ||
    Number(existingDishesRow?.cnt ?? 0) !== dishes.length
  ) {
    await db.transaction(async (tx) => {
      for (const rest of restaurants) {
        const sanitized = sanitizeCatalogText(rest.description);
        if (sanitized.injectionDetected) {
          flaggedCount += 1;
        }
        await tx.run(
          `INSERT INTO restaurants (
            id, name, city, cuisine, description, sanitized_description,
            injection_flagged, lat, lng, rating, open_hours, is_open, price_band
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            city = EXCLUDED.city,
            cuisine = EXCLUDED.cuisine,
            description = EXCLUDED.description,
            sanitized_description = EXCLUDED.sanitized_description,
            injection_flagged = EXCLUDED.injection_flagged,
            lat = EXCLUDED.lat,
            lng = EXCLUDED.lng,
            rating = EXCLUDED.rating,
            open_hours = EXCLUDED.open_hours,
            is_open = EXCLUDED.is_open,
            price_band = EXCLUDED.price_band`,
          [
            rest.id,
            rest.name,
            rest.city,
            rest.cuisine,
            rest.description,
            sanitized.sanitizedText,
            sanitized.injectionDetected ? 1 : 0,
            rest.lat,
            rest.lng,
            rest.rating,
            rest.open_hours,
            rest.is_open ? 1 : 0,
            rest.price_band
          ]
        );
      }

      for (const dish of dishes) {
        await tx.run(
          `INSERT INTO dishes (
            id, restaurant_id, name, veg_type, jain_friendly, spice_level,
            allergens_json, price, prep_minutes, rating
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (id) DO UPDATE SET
            restaurant_id = EXCLUDED.restaurant_id,
            name = EXCLUDED.name,
            veg_type = EXCLUDED.veg_type,
            jain_friendly = EXCLUDED.jain_friendly,
            spice_level = EXCLUDED.spice_level,
            allergens_json = EXCLUDED.allergens_json,
            price = EXCLUDED.price,
            prep_minutes = EXCLUDED.prep_minutes,
            rating = EXCLUDED.rating`,
          [
            dish.id,
            dish.restaurant_id,
            dish.name,
            dish.veg_type,
            dish.jain_friendly ? 1 : 0,
            dish.spice_level,
            JSON.stringify(dish.allergens),
            dish.price,
            dish.prep_minutes,
            dish.rating
          ]
        );
      }
    });
  } else {
    const flaggedRow = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM restaurants WHERE injection_flagged = 1`
    );
    flaggedCount = Number(flaggedRow?.cnt ?? 0);
  }

  if (options?.seedDemoUser ?? true) {
    await seedDemoAccount(db);
  }

  return {
    restaurantsCount: restaurants.length,
    dishesCount: dishes.length,
    flaggedCount
  };
}

async function seedDemoAccount(db: DbExecutor): Promise<void> {
  const demoEmail = "demo@twiggy.in";
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    [demoEmail]
  );
  if (existing) {
    return;
  }

  const center = getCityCenter("Bengaluru");
  const passwordHash = await hashPassword("twiggy123");
  const demoUserId = "usr_demo_bengaluru";
  const pastTime = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO users (
        id, email, password_hash, name, address, city, lat, lng, diet, allergens_json, budget, is_eval, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        demoUserId,
        demoEmail,
        passwordHash,
        "Aarav Mehta",
        center.defaultAddress,
        "Bengaluru",
        center.lat,
        center.lng,
        "veg",
        JSON.stringify(["peanut"]),
        500,
        0,
        pastTime
      ]
    );

    const demoItems = [
      {
        dishId: "D0001",
        dishName: "Mysore Masala Dosa",
        vegType: "veg",
        jainFriendly: false,
        spiceLevel: 4,
        allergens: [],
        quantity: 1,
        unitPrice: 343,
        lineTotal: 343,
        prepMinutes: 10,
        etaMinutes: 25
      }
    ];

    await tx.run(
      `INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, status, items_json,
        subtotal, delivery_fee, total_amount, delivery_address, eta_minutes,
        placed_at, updated_at, cancelled_at, cancel_reason
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NULL, NULL)`,
      [
        "ORD-DEMO0001",
        demoUserId,
        "R001",
        "Chaat Hub 1",
        "DELIVERED",
        JSON.stringify(demoItems),
        343,
        0,
        343,
        center.defaultAddress,
        25,
        pastTime,
        pastTime
      ]
    );

    await tx.run(
      `INSERT INTO order_events (id, order_id, status, note, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [
        "evt_demo_delivered_1",
        "ORD-DEMO0001",
        "DELIVERED",
        "Delivered your usual order from Chaat Hub 1.",
        pastTime
      ]
    );
  });
}
