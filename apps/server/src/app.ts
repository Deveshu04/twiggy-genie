import { resolveConfiguredProvider, runGenieTurn, type GenieStreamEvent } from "@twiggy/agent";
import {
  DomainError,
  GroupOrders,
  TwiggyStore,
  type DbExecutor,
  type SearchRestaurantsFilter
} from "@twiggy/db";
import { createMcpRouter } from "@twiggy/mcp";
import {
  EvalTokenRequestSchema,
  getContextualSuggestion,
  LoginRequestSchema,
  ProfileUpdateSchema,
  SignupRequestSchema,
  type ContextualSuggestion,
  type GroupOrder,
  type Order,
  type UserProfile
} from "@twiggy/shared";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { z, ZodError } from "zod";
import { signUserToken, verifyUserToken } from "./auth.js";
import { UserEventBus } from "./events.js";
import { RateLimiter } from "./rate-limit.js";
import { getCityWeather } from "./weather.js";

const AddCartBodySchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["increment", "set"]).default("increment"),
  replace_cart: z.boolean().default(false)
});

const PatchCartItemBodySchema = z.object({ quantity: z.number().int().min(0).max(50) });

const PlaceOrderBodySchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().default(false)
});

const CancelOrderBodySchema = z.object({ reason: z.string().max(200).optional() });

const AgentChatBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(8000)
      })
    )
    .min(1)
    .max(200)
    .refine((messages) => messages.at(-1)?.role === "user", "The last message must be from the user")
});

const queryNumber = z.coerce.number().finite();
const queryBoolean = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const MenuQuerySchema = z.object({
  query: z.string().max(200).optional(),
  veg_only: queryBoolean.optional(),
  max_price: queryNumber.positive().optional(),
  min_spice: queryNumber.min(0).max(5).optional(),
  max_spice: queryNumber.min(0).max(5).optional(),
  max_eta_minutes: queryNumber.positive().optional(),
  safe_only: queryBoolean.optional()
});

const SearchQuerySchema = MenuQuerySchema.extend({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  min_rating: queryNumber.min(0).max(5).optional(),
  only_open: queryBoolean.optional(),
  limit: queryNumber.int().min(1).max(50).optional(),
  offset: queryNumber.int().min(0).optional()
});

const OpenGroupBodySchema = z.object({ restaurant_id: z.string().min(1).optional() });

const GroupItemBodySchema = z.object({
  name: z.string().trim().min(1).max(40),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(10).default(1)
});

function toFilter(query: z.infer<typeof SearchQuerySchema>): SearchRestaurantsFilter {
  const entries = Object.entries({
    city: query.city,
    query: query.query,
    cuisine: query.cuisine,
    vegOnly: query.veg_only,
    maxPrice: query.max_price,
    minRating: query.min_rating,
    maxEtaMinutes: query.max_eta_minutes,
    minSpice: query.min_spice,
    maxSpice: query.max_spice,
    onlyOpen: query.only_open,
    safeOnly: query.safe_only,
    limit: query.limit,
    offset: query.offset
  }).filter(([, value]) => value !== undefined && value !== "");
  return Object.fromEntries(entries) as SearchRestaurantsFilter;
}

function toPublicGroup(group: GroupOrder) {
  const { code, hostName, restaurantId, restaurantName, status, expiresAt, contributions } = group;
  return {
    code,
    hostName: hostName.split(" ")[0] ?? "Your friend",
    restaurantId,
    restaurantName,
    status,
    expiresAt,
    contributions
  };
}

function extractBearer(req: Request): string | null {
  return /^Bearer\s+(.+)$/i.exec(req.headers.authorization?.trim() ?? "")?.[1]?.trim() ?? null;
}

function clientAddress(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"]?.toString().split(",").at(-1)?.trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

const FINISHED_ACTIONS: Record<string, string> = {
  place_order: "Your order is placed. Genie couldn't finish the reply, but you can track the order here.",
  cancel_order: "Your order is cancelled. Genie couldn't finish the reply."
};

function describeAgentError(error: unknown, finishedAction: string | null): string {
  if (finishedAction) {
    return finishedAction;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("LLM_NOT_CONFIGURED")) {
    return message.replace("LLM_NOT_CONFIGURED: ", "");
  }
  if (/\b429\b|rate.?limit|quota|resource.?exhausted/i.test(message)) {
    return "The language model is rate-limited right now. Wait a minute and try again.";
  }
  if (/\b503\b|high demand|overloaded|unavailable/i.test(message)) {
    return "The language model is busy right now. Wait a minute and try again.";
  }
  return "Genie couldn't finish that. Your cart is saved, so try again.";
}

export interface CreateTwiggyAppOptions {
  db: DbExecutor;
  stageSeconds?: number;
  simulatorTickMs?: number;
  chatLimitPerMinute?: number;
  sharedRateLimits?: boolean;
}

export interface TwiggyAppInstance {
  app: express.Express;
  store: TwiggyStore;
  eventBus: UserEventBus;
  setPort: (port: number) => void;
  startSimulator: () => void;
  stopSimulator: () => void;
}

export function createTwiggyApp(options: CreateTwiggyAppOptions): TwiggyAppInstance {
  const store = new TwiggyStore(options.db);
  const groups = new GroupOrders(options.db, store);
  const eventBus = new UserEventBus();
  const limitsDb = options.sharedRateLimits ? options.db : undefined;
  const loginLimiter = new RateLimiter("login", 10, 15 * 60 * 1000, limitsDb);
  const accountLimiter = new RateLimiter("account", 100, 15 * 60 * 1000, limitsDb);
  const signupLimiter = new RateLimiter("signup", 300, 60 * 1000, limitsDb);
  const testUserLimiter = new RateLimiter("test-user", 300, 60 * 1000, limitsDb);
  const allChatLimiter = new RateLimiter(
    "all-chat",
    options.chatLimitPerMinute ?? Number(process.env.CHAT_LIMIT_PER_MINUTE || "120"),
    60 * 1000,
    limitsDb
  );
  const chatLimiter = new RateLimiter("chat", 30, 60 * 1000, limitsDb);
  const groupLimiter = new RateLimiter("group", 60, 60 * 1000, limitsDb);
  const stageSeconds = options.stageSeconds ?? Number(process.env.SIMULATOR_STAGE_SECONDS || "10");
  const simulatorTickMs = options.simulatorTickMs ?? Number(process.env.SIMULATOR_TICK_MS || "4000");

  let boundPort = Number(process.env.API_PORT || "3001");
  let simulatorTimer: ReturnType<typeof setInterval> | null = null;

  const publishCart = async (userId: string): Promise<void> => {
    eventBus.publish(userId, "cart_updated", { cart: await store.getCartView(userId) });
  };
  const publishOrder = (order: Order): void => {
    eventBus.publish(order.userId, "order_updated", { order });
  };
  const advanceOrders = async (userId?: string): Promise<void> => {
    (await store.advanceEligibleOrders(stageSeconds, userId)).forEach(publishOrder);
  };
  const suggestFor = async (user: UserProfile): Promise<ContextualSuggestion> =>
    getContextualSuggestion(user.city, new Date(), await getCityWeather(user.city));

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ exposedHeaders: ["Mcp-Session-Id"] }));
  app.use(express.json({ limit: "1mb" }));

  const open =
    (handler: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction): void => {
      handler(req, res).catch(next);
    };

  const authed = (handler: (req: Request, res: Response, userId: string) => Promise<void>) =>
    open(async (req, res) => {
      const token = extractBearer(req);
      const userId = token ? await verifyUserToken(token) : null;
      if (!userId) {
        throw new DomainError("UNAUTHORIZED", 401, "Sign in to continue.");
      }
      await store.requireUser(userId);
      await handler(req, res, userId);
    });

  app.get(
    "/health",
    open(async (_req, res) => {
      const row = await options.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM restaurants`);
      res.json({
        ok: true,
        restaurants: Number(row?.cnt ?? 0),
        llmConfigured: resolveConfiguredProvider() !== null
      });
    })
  );

  app.post(
    "/api/eval/token",
    open(async (req, res) => {
      const { address, lat, lng, name, ...profile } = EvalTokenRequestSchema.parse(req.body);
      await testUserLimiter.check("all");
      const user = await store.createEvalUser({
        ...profile,
        ...(address !== undefined ? { address } : {}),
        ...(lat !== undefined ? { lat } : {}),
        ...(lng !== undefined ? { lng } : {}),
        ...(name !== undefined ? { name } : {})
      });
      res.json({ token: await signUserToken(user.id), user_id: user.id, profile: user });
    })
  );

  app.post(
    "/api/auth/signup",
    open(async (req, res) => {
      const input = SignupRequestSchema.parse(req.body);
      await signupLimiter.check("all");
      const user = await store.createUser(input);
      res.status(201).json({ token: await signUserToken(user.id), user });
    })
  );

  app.post(
    "/api/auth/login",
    open(async (req, res) => {
      const { email, password } = LoginRequestSchema.parse(req.body);
      const account = email.trim().toLowerCase();
      const key = `${clientAddress(req)} ${account}`;
      await loginLimiter.check(key);
      await accountLimiter.check(account);
      const user = await store.authenticateUser(email, password);
      await loginLimiter.clear(key);
      res.json({ token: await signUserToken(user.id), user });
    })
  );

  app.get(
    "/api/profile",
    authed(async (_req, res, userId) => {
      res.json({
        user: await store.requireUser(userId),
        preferences: await store.getUserPreferences(userId)
      });
    })
  );

  app.patch(
    "/api/profile",
    authed(async (req, res, userId) => {
      const body = ProfileUpdateSchema.parse(req.body);
      const patch = Object.fromEntries(
        Object.entries(body).filter(([, value]) => value !== undefined)
      ) as Parameters<TwiggyStore["updateUserProfile"]>[1];
      res.json({ user: await store.updateUserProfile(userId, patch) });
    })
  );

  app.get(
    "/api/context",
    authed(async (_req, res, userId) => {
      const user = await store.requireUser(userId);
      res.json({
        suggestion: await suggestFor(user),
        preferences: await store.getUserPreferences(userId),
        pendingConfirmation: await store.getPendingConfirmation(userId),
        group: await groups.findOpen(userId),
        llmConfigured: resolveConfiguredProvider() !== null
      });
    })
  );

  app.get(
    "/api/restaurants",
    authed(async (req, res, userId) => {
      res.json(await store.searchRestaurants(userId, toFilter(SearchQuerySchema.parse(req.query))));
    })
  );

  app.get(
    "/api/restaurants/:id/menu",
    authed(async (req, res, userId) => {
      const filter = toFilter(MenuQuerySchema.parse(req.query));
      res.json(await store.getRestaurantMenu(userId, String(req.params.id), filter));
    })
  );

  app.get(
    "/api/cart",
    authed(async (_req, res, userId) => {
      res.json({ cart: await store.getCartView(userId) });
    })
  );

  const changeCart = async (
    res: Response,
    userId: string,
    input: Parameters<TwiggyStore["addToCart"]>[1]
  ): Promise<void> => {
    const cart = await store.addToCart(userId, input);
    eventBus.publish(userId, "cart_updated", { cart });
    res.json({ cart });
  };

  app.post(
    "/api/cart/items",
    authed(async (req, res, userId) => {
      const body = AddCartBodySchema.parse(req.body);
      await changeCart(res, userId, {
        dishId: body.dish_id,
        quantity: body.quantity,
        mode: body.mode,
        replaceCart: body.replace_cart
      });
    })
  );

  app.patch(
    "/api/cart/items/:dishId",
    authed(async (req, res, userId) => {
      const { quantity } = PatchCartItemBodySchema.parse(req.body);
      const dishId = String(req.params.dishId);
      await changeCart(res, userId, { dishId, quantity, mode: "set", replaceCart: false });
    })
  );

  app.delete(
    "/api/cart/items/:dishId",
    authed(async (req, res, userId) => {
      const dishId = String(req.params.dishId);
      await changeCart(res, userId, { dishId, quantity: 0, mode: "set", replaceCart: false });
    })
  );

  app.delete(
    "/api/cart",
    authed(async (_req, res, userId) => {
      const cart = await store.clearCart(userId);
      eventBus.publish(userId, "cart_updated", { cart });
      res.json({ cart });
    })
  );

  app.post(
    "/api/orders/preview",
    authed(async (_req, res, userId) => {
      res.json({ preview: await store.previewOrder(userId) });
    })
  );

  app.post(
    "/api/orders",
    authed(async (req, res, userId) => {
      const body = PlaceOrderBodySchema.parse(req.body);
      const order = await store.placeOrder(userId, {
        confirmationId: body.confirmation_id,
        highValueConfirmed: body.high_value_confirmed
      });
      eventBus.publish(userId, "order_created", { order });
      await publishCart(userId);
      res.status(201).json({ order });
    })
  );

  app.get(
    "/api/orders",
    authed(async (_req, res, userId) => {
      await advanceOrders(userId);
      res.json({ orders: await store.listOrders(userId) });
    })
  );

  app.get(
    "/api/orders/:id",
    authed(async (req, res, userId) => {
      await advanceOrders(userId);
      res.json({ order: await store.getOrder(userId, String(req.params.id)) });
    })
  );

  app.post(
    "/api/orders/:id/cancel",
    authed(async (req, res, userId) => {
      const { reason } = CancelOrderBodySchema.parse(req.body ?? {});
      const order = await store.cancelOrder(userId, String(req.params.id), reason);
      publishOrder(order);
      res.json({ order });
    })
  );

  app.post(
    "/api/orders/:id/advance",
    authed(async (req, res, userId) => {
      const order = await store.advanceOrderStep(String(req.params.id), userId);
      publishOrder(order);
      res.json({ order });
    })
  );

  app.post(
    "/api/groups",
    authed(async (req, res, userId) => {
      const { restaurant_id } = OpenGroupBodySchema.parse(req.body ?? {});
      res.status(201).json({ group: await groups.open(userId, restaurant_id) });
    })
  );

  app.delete(
    "/api/groups",
    authed(async (_req, res, userId) => {
      await groups.close(userId);
      eventBus.publish(userId, "group_updated", { group: null });
      res.json({ ok: true });
    })
  );

  app.get(
    "/api/groups/:code",
    open(async (req, res) => {
      const code = String(req.params.code);
      const group = await groups.get(code);
      const { dishes } = await groups.menu(code);
      res.json({ group: toPublicGroup(group), dishes: group.status === "OPEN" ? dishes : [] });
    })
  );

  app.post(
    "/api/groups/:code/items",
    open(async (req, res) => {
      const code = String(req.params.code);
      await groupLimiter.check(code);
      const body = GroupItemBodySchema.parse(req.body);
      const { group, cart } = await groups.contribute(code, {
        memberName: body.name,
        dishId: body.dish_id,
        quantity: body.quantity
      });
      eventBus.publish(group.hostUserId, "cart_updated", { cart });
      eventBus.publish(group.hostUserId, "group_updated", { group });
      res.status(201).json({ group: toPublicGroup(group) });
    })
  );

  app.get(
    "/api/events",
    authed(async (req, res, userId) => {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();
      req.on("close", eventBus.subscribe(userId, res));
    })
  );

  app.post(
    "/api/agent/chat",
    authed(async (req, res, userId) => {
      const { messages } = AgentChatBodySchema.parse(req.body);
      await chatLimiter.check(userId);
      await allChatLimiter.check(userId.startsWith("eval_") ? "test users" : "accounts");
      const profile = await store.requireUser(userId);
      const [cart, preferences, pendingConfirmation, suggestion] = await Promise.all([
        store.getCartView(userId),
        store.getUserPreferences(userId),
        store.getPendingConfirmation(userId),
        suggestFor(profile)
      ]);

      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      let finishedAction: string | null = null;
      const write = (event: GenieStreamEvent): void => {
        if (event.type === "tool-result" && !event.trace.isError) {
          finishedAction = FINISHED_ACTIONS[event.trace.toolName] ?? finishedAction;
        }
        if (!res.writableEnded) {
          res.write(`${JSON.stringify(event)}\n`);
        }
      };
      const disconnected = new AbortController();
      res.on("close", () => disconnected.abort());

      try {
        await runGenieTurn({
          mcpUrl: `http://127.0.0.1:${boundPort}/mcp`,
          bearerToken: extractBearer(req) ?? "",
          profile,
          cart,
          preferences,
          suggestion,
          pendingConfirmation,
          messages,
          abortSignal: disconnected.signal,
          onEvent: write
        });
      } catch (error) {
        if (!disconnected.signal.aborted) {
          console.error(
            "[twiggy-server] Genie turn failed:",
            error instanceof Error ? error.message : error
          );
          write({ type: "error", message: describeAgentError(error, finishedAction) });
        }
      }
      res.end();
    })
  );

  app.use(
    "/mcp",
    createMcpRouter({
      store,
      verifyBearerToken: verifyUserToken,
      hooks: {
        stageSeconds,
        onCartUpdated: (userId) => void publishCart(userId),
        onOrderCreated: (order) => eventBus.publish(order.userId, "order_created", { order }),
        onOrderUpdated: publishOrder
      }
    })
  );

  app.use((_req: Request, _res: Response, next: NextFunction) => {
    next(new DomainError("NOT_FOUND", 404, "That endpoint doesn't exist."));
  });

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof DomainError) {
      res.status(error.httpStatus).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {})
        }
      });
      return;
    }
    if (error instanceof ZodError) {
      const message = error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
      return;
    }
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({
        error: { code: "BAD_REQUEST", message: "The request body couldn't be read." }
      });
      return;
    }
    console.error("[twiggy-server] Unhandled error:", error);
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong on our side. Try again." }
    });
  });

  return {
    app,
    store,
    eventBus,
    setPort: (port) => {
      boundPort = port;
    },
    startSimulator: () => {
      simulatorTimer ??= setInterval(() => {
        advanceOrders().catch((error: unknown) => {
          console.error("[twiggy-server] Simulator tick failed:", error);
        });
      }, simulatorTickMs);
    },
    stopSimulator: () => {
      if (simulatorTimer) {
        clearInterval(simulatorTimer);
        simulatorTimer = null;
      }
    }
  };
}
