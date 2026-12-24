import type {
  CartView,
  City,
  ContextualSuggestion,
  Diet,
  GroupOrder,
  Order,
  OrderPreview,
  Restaurant,
  UserProfile,
  VegType
} from "@twiggy/shared";

export interface PreferenceRecord {
  favoriteRestaurantId: string;
  favoriteRestaurantName: string;
  orderCount: number;
  usualItems: Array<{ dishId: string; dishName: string; quantity: number }>;
  preferredCuisines: string[];
  lastOrderSummary: string;
}

export interface PendingConfirmation {
  confirmationId: string;
  totalAmount: number;
  requiresHighValueConfirmation: boolean;
  highValuePrompted: boolean;
}

export interface ContextResponse {
  suggestion: ContextualSuggestion;
  preferences: PreferenceRecord | null;
  pendingConfirmation: PendingConfirmation | null;
  group: GroupOrder | null;
  llmConfigured: boolean;
}

export type PublicGroup = Omit<GroupOrder, "hostUserId">;

export interface SearchDishItem {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  etaMinutes: number;
  safeForUser: boolean;
  safetyBlocks: string[];
}

export interface SearchRestaurantHit {
  restaurant: Restaurant;
  match: "exact" | "partial";
  distanceKm: number;
  travelMinutes: number;
  minEtaMinutes: number;
  maxEtaMinutes: number;
  matchingDishes: SearchDishItem[];
}

export interface ToolTraceItem {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
  status: "running" | "done" | "error";
}

export type StreamedGenieChunk =
  | { type: "text-delta"; textDelta: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; args: Record<string, unknown> }
  | {
      type: "tool-result";
      trace: {
        toolCallId: string;
        toolName: string;
        args: Record<string, unknown>;
        result: unknown;
        isError: boolean;
        durationMs: number;
      };
    }
  | { type: "finish"; text: string }
  | { type: "error"; message: string };

const API_BASE = process.env.NEXT_PUBLIC_API_BASE?.trim() || "";

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;

  public constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    cache: "no-store"
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  } & T;

  if (!res.ok) {
    throw new ApiClientError(
      payload.error?.code ?? "REQUEST_FAILED",
      res.status,
      payload.error?.message ?? `Request failed (${res.status})`
    );
  }

  return payload;
}

export async function loginAccount(
  email: string,
  password: string
): Promise<{ token: string; user: UserProfile }> {
  return apiFetch("/api/auth/login", {
    method: "POST",
    body: { email, password }
  });
}

export async function signupAccount(input: {
  email: string;
  password: string;
  name: string;
  address: string;
  city: City;
  diet: Diet;
  allergens: string[];
  budget: number;
  lat?: number;
  lng?: number;
}): Promise<{ token: string; user: UserProfile }> {
  return apiFetch("/api/auth/signup", {
    method: "POST",
    body: input
  });
}

export async function fetchSession(
  token: string
): Promise<{ user: UserProfile; preferences: PreferenceRecord | null }> {
  return apiFetch("/api/profile", { token });
}

export async function updateUserProfileApi(
  token: string,
  patch: {
    name?: string;
    address?: string;
    city?: City;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
    lat?: number;
    lng?: number;
  }
): Promise<{ user: UserProfile }> {
  return apiFetch("/api/profile", {
    method: "PATCH",
    token,
    body: patch
  });
}

export async function fetchContextApi(token: string): Promise<ContextResponse> {
  return apiFetch("/api/context", { token });
}

export async function searchRestaurantsApi(
  token: string,
  params: {
    city?: string;
    query?: string;
    cuisine?: string;
    vegOnly?: boolean;
    maxPrice?: number;
    maxEtaMinutes?: number;
    minRating?: number;
    onlyOpen?: boolean;
    safeOnly?: boolean;
    limit?: number;
  }
): Promise<{ city: City; total: number; results: SearchRestaurantHit[] }> {
  const sp = new URLSearchParams();
  if (params.city) sp.set("city", params.city);
  if (params.query) sp.set("query", params.query);
  if (params.cuisine) sp.set("cuisine", params.cuisine);
  if (params.maxPrice !== undefined) sp.set("max_price", String(params.maxPrice));
  if (params.maxEtaMinutes !== undefined) {
    sp.set("max_eta_minutes", String(params.maxEtaMinutes));
  }
  if (params.vegOnly) sp.set("veg_only", "true");
  if (params.minRating !== undefined) sp.set("min_rating", String(params.minRating));
  if (params.onlyOpen !== undefined) sp.set("only_open", String(params.onlyOpen));
  if (params.safeOnly !== undefined) sp.set("safe_only", String(params.safeOnly));
  if (params.limit !== undefined) sp.set("limit", String(params.limit));
  return apiFetch(`/api/restaurants?${sp.toString()}`, { token });
}

export async function fetchMenuApi(
  token: string,
  restaurantId: string
): Promise<{
  restaurant: Restaurant;
  distanceKm: number;
  travelMinutes: number;
  dishes: SearchDishItem[];
}> {
  return apiFetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`, {
    token
  });
}

export async function fetchCartApi(token: string): Promise<{ cart: CartView }> {
  return apiFetch("/api/cart", { token });
}

export async function addToCartApi(
  token: string,
  input: {
    dishId: string;
    quantity?: number;
    mode?: "increment" | "set";
    replaceCart?: boolean;
  }
): Promise<{ cart: CartView }> {
  return apiFetch("/api/cart/items", {
    method: "POST",
    token,
    body: {
      dish_id: input.dishId,
      quantity: input.quantity ?? 1,
      mode: input.mode ?? "increment",
      replace_cart: input.replaceCart ?? false
    }
  });
}

export async function patchCartItemApi(
  token: string,
  dishId: string,
  quantity: number
): Promise<{ cart: CartView }> {
  return apiFetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
    method: "PATCH",
    token,
    body: { quantity }
  });
}

export async function clearCartApi(token: string): Promise<{ cart: CartView }> {
  return apiFetch("/api/cart", {
    method: "DELETE",
    token
  });
}

export async function previewOrderApi(
  token: string
): Promise<{ preview: OrderPreview }> {
  return apiFetch("/api/orders/preview", {
    method: "POST",
    token
  });
}

export async function placeOrderApi(
  token: string,
  confirmationId: string,
  highValueConfirmed: boolean
): Promise<{ order: Order }> {
  return apiFetch("/api/orders", {
    method: "POST",
    token,
    body: {
      confirmation_id: confirmationId,
      high_value_confirmed: highValueConfirmed
    }
  });
}

export async function listOrdersApi(
  token: string
): Promise<{ orders: Order[] }> {
  return apiFetch("/api/orders", { token });
}

export async function cancelOrderApi(
  token: string,
  orderId: string,
  reason?: string
): Promise<{ order: Order }> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: "POST",
    token,
    body: { reason }
  });
}

export async function advanceOrderApi(
  token: string,
  orderId: string
): Promise<{ order: Order }> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/advance`, {
    method: "POST",
    token
  });
}

export async function openGroupApi(
  token: string,
  restaurantId?: string
): Promise<{ group: GroupOrder }> {
  return apiFetch("/api/groups", {
    method: "POST",
    token,
    body: restaurantId ? { restaurant_id: restaurantId } : {}
  });
}

export async function closeGroupApi(token: string): Promise<void> {
  await apiFetch("/api/groups", { method: "DELETE", token });
}

export async function fetchGroupApi(
  code: string
): Promise<{ group: PublicGroup; dishes: SearchDishItem[] }> {
  return apiFetch(`/api/groups/${encodeURIComponent(code)}`);
}

export async function addGroupItemApi(
  code: string,
  input: { name: string; dishId: string }
): Promise<{ group: PublicGroup }> {
  return apiFetch(`/api/groups/${encodeURIComponent(code)}/items`, {
    method: "POST",
    body: { name: input.name, dish_id: input.dishId }
  });
}

async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const lines = (buffer + decoder.decode(value, { stream: true })).split("\n");
    buffer = lines.pop() ?? "";
    yield* lines;
  }
  if (buffer) {
    yield buffer;
  }
}

export async function streamGenieChat(
  token: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  onChunk: (chunk: StreamedGenieChunk) => void
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/agent/chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messages })
  });
  if (!res.ok || !res.body) {
    const payload = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(payload.error?.message ?? "Genie isn't reachable. Check your connection.");
  }
  for await (const line of readLines(res.body)) {
    if (line.trim()) {
      onChunk(JSON.parse(line) as StreamedGenieChunk);
    }
  }
}

export interface LiveEvents {
  connected: unknown;
  cart_updated: { cart: CartView };
  order_created: { order: Order };
  order_updated: { order: Order };
  group_updated: { group: GroupOrder | null };
}

export type LiveEvent = {
  [Name in keyof LiveEvents]: { name: Name; data: LiveEvents[Name] };
}[keyof LiveEvents];

const POLL_MS = 4000;

async function pollForEvents(
  token: string,
  signal: AbortSignal,
  onEvent: (event: LiveEvent) => void,
  onStatus: (connected: boolean) => void
): Promise<void> {
  let lastCart = "";
  let lastOrders: Map<string, string> | null = null;
  while (!signal.aborted) {
    if (!document.hidden) {
      try {
        const [{ cart }, { orders }] = await Promise.all([fetchCartApi(token), listOrdersApi(token)]);
        if (signal.aborted) {
          return;
        }
        onStatus(true);
        const cartState = JSON.stringify(cart);
        if (lastCart && cartState !== lastCart) {
          onEvent({ name: "cart_updated", data: { cart } });
        }
        lastCart = cartState;
        const states = new Map(orders.map((order) => [order.id, JSON.stringify(order)]));
        if (lastOrders) {
          for (const order of orders) {
            const before = lastOrders.get(order.id);
            if (before === undefined) {
              onEvent({ name: "order_created", data: { order } });
            } else if (before !== states.get(order.id)) {
              onEvent({ name: "order_updated", data: { order } });
            }
          }
        }
        lastOrders = states;
      } catch {
        onStatus(false);
      }
    }
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
}

export function subscribeToEvents(
  token: string,
  onEvent: (event: LiveEvent) => void,
  onStatus: (connected: boolean) => void
): () => void {
  const controller = new AbortController();
  if (process.env.NEXT_PUBLIC_LIVE_UPDATES === "poll") {
    void pollForEvents(token, controller.signal, onEvent, onStatus);
    return () => controller.abort();
  }
  const run = async (): Promise<void> => {
    while (!controller.signal.aborted) {
      try {
        const res = await fetch(`${API_BASE}/api/events`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal
        });
        if (res.ok && res.body) {
          let name = "";
          for await (const line of readLines(res.body)) {
            if (line.startsWith("event: ")) {
              name = line.slice(7);
            } else if (line.startsWith("data: ")) {
              if (name === "connected") {
                onStatus(true);
              }
              onEvent({ name, data: JSON.parse(line.slice(6)) } as LiveEvent);
            }
          }
        }
      } catch {
        if (controller.signal.aborted) {
          return;
        }
      }
      onStatus(false);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  };
  void run();
  return () => controller.abort();
}
