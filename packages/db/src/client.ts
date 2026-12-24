import { createClient, type Client, type InValue } from "@libsql/client";
import { drizzle as drizzleLibsql } from "drizzle-orm/libsql";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import postgres, { type Sql } from "postgres";
import * as pgSchema from "./schema.pg.js";
import * as sqliteSchema from "./schema.sqlite.js";

export type DbDialect = "sqlite" | "postgres";

export interface DbExecutor {
  dialect: DbDialect;
  all<T extends Record<string, unknown>>(sqlQuery: string, params?: unknown[]): Promise<T[]>;
  get<T extends Record<string, unknown>>(sqlQuery: string, params?: unknown[]): Promise<T | null>;
  run(sqlQuery: string, params?: unknown[]): Promise<void>;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function toLibsqlArgs(params: unknown[]): InValue[] {
  return params.map((value) => {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    if (typeof value === "number" || typeof value === "string") {
      return value;
    }
    return JSON.stringify(value);
  });
}

function convertPlaceholdersToSqlite(
  sqlQuery: string,
  params: unknown[]
): { sql: string; args: InValue[] } {
  const orderedArgs: InValue[] = [];
  const normalizedParams = toLibsqlArgs(params);
  const convertedSql = sqlQuery.replace(/\$(\d+)/g, (_match, rawIndex: string) => {
    const idx = Number.parseInt(rawIndex, 10) - 1;
    orderedArgs.push(normalizedParams[idx] ?? null);
    return "?";
  });
  return { sql: convertedSql, args: orderedArgs };
}

function toPgParams(params: unknown[]): (string | number | boolean | null)[] {
  return params.map((value) => {
    if (value === undefined || value === null) {
      return null;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return value;
    }
    return JSON.stringify(value);
  });
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    diet TEXT NOT NULL,
    allergens_json TEXT NOT NULL,
    budget DOUBLE PRECISION NOT NULL,
    is_eval INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description TEXT NOT NULL,
    sanitized_description TEXT NOT NULL,
    injection_flagged INTEGER NOT NULL DEFAULT 0,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    rating DOUBLE PRECISION NOT NULL,
    open_hours TEXT NOT NULL,
    is_open INTEGER NOT NULL,
    price_band INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    jain_friendly INTEGER NOT NULL,
    spice_level INTEGER NOT NULL,
    allergens_json TEXT NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    prep_minutes INTEGER NOT NULL,
    rating DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS carts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
    restaurant_id TEXT REFERENCES restaurants(id),
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    id TEXT PRIMARY KEY,
    cart_id TEXT NOT NULL REFERENCES carts(id),
    dish_id TEXT NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL,
    unit_price DOUBLE PRECISION NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS order_confirmations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    cart_hash TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    items_json TEXT NOT NULL,
    total_amount DOUBLE PRECISION NOT NULL,
    delivery_address TEXT NOT NULL,
    eta_minutes INTEGER NOT NULL,
    requires_high_value_confirm INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    restaurant_name TEXT NOT NULL,
    status TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal DOUBLE PRECISION NOT NULL,
    delivery_fee DOUBLE PRECISION NOT NULL,
    total_amount DOUBLE PRECISION NOT NULL,
    delivery_address TEXT NOT NULL,
    eta_minutes INTEGER NOT NULL,
    placed_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    cancelled_at TEXT,
    cancel_reason TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS order_events (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id),
    status TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS high_value_prompts (
    confirmation_id TEXT PRIMARY KEY REFERENCES order_confirmations(id),
    prompted_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS group_orders (
    code TEXT PRIMARY KEY,
    host_user_id TEXT NOT NULL REFERENCES users(id),
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    status TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS group_contributions (
    id TEXT PRIMARY KEY,
    group_code TEXT NOT NULL REFERENCES group_orders(code),
    member_name TEXT NOT NULL,
    dish_id TEXT NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    id TEXT PRIMARY KEY,
    hits INTEGER NOT NULL,
    resets_at DOUBLE PRECISION NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city)`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_cart_items_cart ON cart_items(cart_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id)`,
  `CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_group_orders_host ON group_orders(host_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_group_contributions_code ON group_contributions(group_code)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_cart_items_unique ON cart_items(cart_id, dish_id)`
];

function createLibsqlRunner(client: Client): Omit<DbExecutor, "transaction" | "close"> {
  return {
    dialect: "sqlite",
    async all<T extends Record<string, unknown>>(sqlQuery: string, params: unknown[] = []): Promise<T[]> {
      const converted = convertPlaceholdersToSqlite(sqlQuery, params);
      const res = await client.execute({ sql: converted.sql, args: converted.args });
      return res.rows.map((row) => ({ ...row }) as unknown as T);
    },
    async get<T extends Record<string, unknown>>(sqlQuery: string, params: unknown[] = []): Promise<T | null> {
      const rows = await this.all<T>(sqlQuery, params);
      return rows[0] ?? null;
    },
    async run(sqlQuery: string, params: unknown[] = []): Promise<void> {
      const converted = convertPlaceholdersToSqlite(sqlQuery, params);
      await client.execute({ sql: converted.sql, args: converted.args });
    }
  };
}

function createPgRunner(sqlClient: Sql): Omit<DbExecutor, "transaction" | "close"> {
  return {
    dialect: "postgres",
    async all<T extends Record<string, unknown>>(sqlQuery: string, params: unknown[] = []): Promise<T[]> {
      const rows = await sqlClient.unsafe(sqlQuery, toPgParams(params));
      return Array.from(rows) as unknown as T[];
    },
    async get<T extends Record<string, unknown>>(sqlQuery: string, params: unknown[] = []): Promise<T | null> {
      const rows = await this.all<T>(sqlQuery, params);
      return rows[0] ?? null;
    },
    async run(sqlQuery: string, params: unknown[] = []): Promise<void> {
      await sqlClient.unsafe(sqlQuery, toPgParams(params));
    }
  };
}

function findWorkspaceRoot(): string {
  let dir = process.cwd();
  while (!existsSync(resolve(dir, "pnpm-workspace.yaml"))) {
    const parent = dirname(dir);
    if (parent === dir) {
      return process.cwd();
    }
    dir = parent;
  }
  return dir;
}

function createMutex(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = tail.then(task);
    tail = result.catch(() => undefined);
    return result;
  };
}

const CHANNEL_BINDING = /([?&])channel_binding=([^&]*)&?/;

function pgConnection(url: string): { url: string; ssl?: "verify-full" } {
  const required = CHANNEL_BINDING.exec(url)?.[2] === "require";
  return {
    url: url.replace(CHANNEL_BINDING, "$1").replace(/[?&]$/, ""),
    ...(required ? { ssl: "verify-full" as const } : {})
  };
}

export async function createDbExecutor(
  databaseUrl?: string,
  options: { createSchema?: boolean } = {}
): Promise<DbExecutor> {
  const url = databaseUrl || process.env.DATABASE_URL || "file:./data/twiggy.db";
  const isPostgres = url.startsWith("postgres://") || url.startsWith("postgresql://");

  if (isPostgres) {
    const { url: pgUrl, ...tls } = pgConnection(url);
    const pgSql = postgres(pgUrl, { ...tls, prepare: false, idle_timeout: 20, onnotice: () => {} });
    drizzlePg(pgSql, { schema: pgSchema });
    const base = createPgRunner(pgSql);
    const executor: DbExecutor = {
      ...base,
      async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
        return pgSql.begin(async (txSql) => {
          const txBase = createPgRunner(txSql as unknown as Sql);
          const txExec: DbExecutor = {
            ...txBase,
            transaction: async <R>(nested: (inner: DbExecutor) => Promise<R>): Promise<R> =>
              nested(txExec),
            close: async (): Promise<void> => {}
          };
          return fn(txExec);
        }) as Promise<T>;
      },
      async close(): Promise<void> {
        await pgSql.end();
      }
    };
    if (options.createSchema ?? true) {
      await ensureSchema(executor);
    }
    return executor;
  }

  let libsqlUrl = url;
  if (url.startsWith("file:")) {
    const filePath = url.slice("file:".length);
    if (filePath !== ":memory:") {
      const absPath = resolve(findWorkspaceRoot(), filePath);
      mkdirSync(dirname(absPath), { recursive: true });
      libsqlUrl = `file:${absPath}`;
    }
  }

  const client = createClient({ url: libsqlUrl });
  drizzleLibsql(client, { schema: sqliteSchema });
  const base = createLibsqlRunner(client);

  if (libsqlUrl !== ":memory:" && libsqlUrl !== "file::memory:") {
    await base.run("PRAGMA journal_mode = WAL");
  }
  await base.run("PRAGMA foreign_keys = ON");

  const exclusive = createMutex();
  const executor: DbExecutor = {
    dialect: "sqlite",
    all: <T extends Record<string, unknown>>(query: string, params?: unknown[]) =>
      exclusive(() => base.all<T>(query, params)),
    get: <T extends Record<string, unknown>>(query: string, params?: unknown[]) =>
      exclusive(() => base.get<T>(query, params)),
    run: (query, params) => exclusive(() => base.run(query, params)),
    transaction: <T>(fn: (tx: DbExecutor) => Promise<T>) =>
      exclusive(async () => {
        const txExec: DbExecutor = {
          ...base,
          transaction: (nested) => nested(txExec),
          close: async () => {}
        };
        await base.run("BEGIN IMMEDIATE");
        try {
          const result = await fn(txExec);
          await base.run("COMMIT");
          return result;
        } catch (error) {
          await base.run("ROLLBACK").catch(() => undefined);
          throw error;
        }
      }),
    async close(): Promise<void> {
      client.close();
    }
  };

  await ensureSchema(executor);
  return executor;
}

export async function ensureSchema(db: DbExecutor): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.run(stmt);
  }
}
