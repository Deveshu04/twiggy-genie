"use client";

import type { CartView, GroupOrder, Order, UserProfile } from "@twiggy/shared";
import { LogOut, MessageCircle, Plug, ShoppingBag, Store, UserRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  ApiClientError,
  fetchCartApi,
  fetchContextApi,
  fetchSession,
  listOrdersApi,
  streamGenieChat,
  subscribeToEvents,
  type ContextResponse,
  type StreamedGenieChunk
} from "@/lib/api";
import { AuthGate } from "./AuthGate";
import { CatalogExplorer } from "./CatalogExplorer";
import { ChatView, type ChatEntry } from "./ChatView";
import { ConnectDialog } from "./ConnectDialog";
import { OrderDocketRail } from "./OrderDocketRail";
import { allergenLabel, dietLabel } from "./ProfileFields";
import { ProfileModal } from "./ProfileModal";
import { Logo, Notice } from "./ui";

type Tab = "chat" | "restaurants" | "cart";

const TOKEN_KEY = "twiggy_genie_token";
const chatKey = (userId: string): string => `twiggy_chat_${userId}`;

const EMPTY_CART: CartView = {
  userId: "",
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

function applyChunk(entry: ChatEntry, chunk: StreamedGenieChunk): ChatEntry {
  if (entry.kind !== "genie") {
    return entry;
  }
  switch (chunk.type) {
    case "text-delta":
      return { ...entry, content: entry.content + chunk.textDelta };
    case "tool-call": {
      const { toolCallId, toolName, args } = chunk;
      return { ...entry, traces: [...entry.traces, { toolCallId, toolName, args, status: "running" }] };
    }
    case "tool-result":
      return {
        ...entry,
        traces: entry.traces.map((trace) =>
          trace.toolCallId === chunk.trace.toolCallId
            ? { ...chunk.trace, status: chunk.trace.isError ? "error" : "done" }
            : trace
        )
      };
    case "finish":
      return chunk.text ? { ...entry, content: chunk.text } : entry;
    case "error":
      return { ...entry, error: chunk.message };
  }
}

function loadChat(userId: string): ChatEntry[] {
  try {
    return JSON.parse(sessionStorage.getItem(chatKey(userId)) ?? "[]") as ChatEntry[];
  } catch {
    return [];
  }
}

export function TwiggyWorkbench() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState(false);
  const [context, setContext] = useState<ContextResponse | null>(null);
  const [cart, setCart] = useState(EMPTY_CART);
  const [orders, setOrders] = useState<Order[]>([]);
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [live, setLive] = useState(true);
  const [tab, setTab] = useState<Tab>("chat");
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [streaming, setStreaming] = useState(false);

  const refreshContext = useCallback(async (authToken: string): Promise<void> => {
    const next = await fetchContextApi(authToken);
    setContext(next);
    setGroup(next.group);
  }, []);

  const openWorkspace = useCallback(
    async (authToken: string): Promise<void> => {
      const [session, cartRes, ordersRes] = await Promise.all([
        fetchSession(authToken),
        fetchCartApi(authToken),
        listOrdersApi(authToken)
      ]);
      setUser(session.user);
      setCart(cartRes.cart);
      setOrders(ordersRes.orders);
      setEntries(loadChat(session.user.id));
      setToken(authToken);
      void refreshContext(authToken).catch(() => undefined);
    },
    [refreshContext]
  );

  const signOut = useCallback((): void => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setContext(null);
    setCart(EMPTY_CART);
    setOrders([]);
    setGroup(null);
    setEntries([]);
    setTab("chat");
  }, []);

  const boot = useCallback(async (): Promise<void> => {
    const saved = localStorage.getItem(TOKEN_KEY);
    setBootError(false);
    if (saved) {
      try {
        await openWorkspace(saved);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
        } else {
          setBootError(true);
        }
      }
    }
    setBooting(false);
  }, [openWorkspace]);

  useEffect(() => void boot(), [boot]);

  const upsertOrder = useCallback((order: Order): void => {
    setOrders((prev) =>
      prev.some((item) => item.id === order.id)
        ? prev.map((item) => (item.id === order.id ? order : item))
        : [order, ...prev]
    );
  }, []);

  const showOrderInChat = useCallback((order: Order): void => {
    setEntries((prev) =>
      prev.some((entry) => entry.kind === "order" && entry.orderId === order.id)
        ? prev
        : [...prev, { kind: "order", id: `order_${order.id}`, orderId: order.id }]
    );
  }, []);

  useEffect(() => {
    if (!token) {
      return;
    }
    return subscribeToEvents(
      token,
      (event) => {
        switch (event.name) {
          case "cart_updated":
            setCart(event.data.cart);
            void refreshContext(token).catch(() => undefined);
            break;
          case "order_created":
            upsertOrder(event.data.order);
            showOrderInChat(event.data.order);
            break;
          case "order_updated":
            upsertOrder(event.data.order);
            break;
          case "group_updated":
            setGroup(event.data.group);
            break;
        }
      },
      setLive
    );
  }, [token, refreshContext, upsertOrder, showOrderInChat]);

  const userId = user?.id;
  useEffect(() => {
    if (userId && !streaming) {
      sessionStorage.setItem(chatKey(userId), JSON.stringify(entries.slice(-40)));
    }
  }, [entries, streaming, userId]);

  const sendMessage = async (text: string): Promise<string | null> => {
    if (!token) {
      return null;
    }
    const genieId = crypto.randomUUID();
    const userEntry: ChatEntry = { kind: "user", id: crypto.randomUUID(), content: text };
    const history = [...entries, userEntry].flatMap((entry) =>
      entry.kind !== "order" && entry.content
        ? [{ role: entry.kind === "user" ? ("user" as const) : ("assistant" as const), content: entry.content }]
        : []
    );
    setEntries((prev) => [...prev, userEntry, { kind: "genie", id: genieId, content: "", traces: [] }]);
    setStreaming(true);

    let reply = "";
    const update = (chunk: StreamedGenieChunk): void => {
      if (chunk.type === "finish") {
        reply = chunk.text;
      }
      setEntries((prev) => prev.map((entry) => (entry.id === genieId ? applyChunk(entry, chunk) : entry)));
    };
    try {
      await streamGenieChat(token, history.slice(-60), update);
      const [cartRes, ordersRes] = await Promise.all([fetchCartApi(token), listOrdersApi(token)]);
      setCart(cartRes.cart);
      setOrders(ordersRes.orders);
      await refreshContext(token);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        signOut();
      } else {
        update({ type: "error", message: error instanceof Error ? error.message : "Try again." });
      }
    } finally {
      setStreaming(false);
    }
    return reply || null;
  };

  if (booting) {
    return <div className="grid min-h-dvh place-items-center text-muted">Opening Twiggy…</div>;
  }

  if (bootError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div className="max-w-sm space-y-4">
          <Logo />
          <p>Twiggy&apos;s server isn&apos;t responding. You&apos;re still signed in.</p>
          <button type="button" onClick={() => void boot()} className="btn btn-primary">Try again</button>
        </div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <AuthGate
        onAuthenticated={(newToken) => {
          localStorage.setItem(TOKEN_KEY, newToken);
          void openWorkspace(newToken).catch(() => setBootError(true));
        }}
      />
    );
  }

  const tabs = [
    { id: "chat", label: "Genie", icon: MessageCircle },
    { id: "restaurants", label: "Restaurants", icon: Store },
    { id: "cart", label: cart.itemCount > 0 ? `Cart (${cart.itemCount})` : "Cart", icon: ShoppingBag }
  ] as const;
  const avoids = user.allergens.map((item) => allergenLabel(item).toLowerCase()).join(", ");

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-2 sm:px-5">
        <Logo compact />
        <nav aria-label="Main" className="ml-6 hidden gap-1 lg:flex">
          {tabs.slice(0, 2).map(({ id, label }) => {
            const current = id === tab || (id === "chat" && tab === "cart");
            return (
              <button key={id} type="button" aria-current={current ? "page" : undefined} onClick={() => setTab(id)} className={`min-h-10 rounded-lg px-4 font-semibold ${current ? "bg-brinjal-soft text-brinjal" : "text-muted hover:text-ink"}`}>
                {label}
              </button>
            );
          })}
        </nav>
        <button type="button" onClick={() => setDialog("profile")} className="ml-auto flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2 text-left hover:bg-brinjal-soft">
          <UserRound className="size-5 shrink-0" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold">{user.name}</span>
            <span className="block truncate text-sm text-muted">
              {dietLabel(user.diet)}{avoids && `, no ${avoids}`}
            </span>
          </span>
        </button>
        <button type="button" onClick={() => setDialog("connect")} aria-label="Use Twiggy in another assistant" title="Use Twiggy in another assistant" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-brinjal-soft">
          <Plug className="size-5" />
        </button>
        <button type="button" onClick={signOut} aria-label="Log out" title="Log out" className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-brinjal-soft">
          <LogOut className="size-5" />
        </button>
      </header>

      {!live && <Notice tone="warning">Live updates are paused. Reconnecting…</Notice>}

      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_24rem]">
        <main className={`min-h-0 ${tab === "cart" ? "hidden lg:block" : ""}`}>
          <div className={tab === "restaurants" ? "hidden" : "h-full"}>
            <ChatView
              token={token}
              user={user}
              entries={entries}
              orders={orders}
              context={context}
              pending={context?.pendingConfirmation ?? null}
              streaming={streaming}
              active={tab === "chat"}
              onSend={sendMessage}
              onOrderChanged={upsertOrder}
            />
          </div>
          {tab === "restaurants" && (
            <div className="h-full overflow-y-auto">
              <CatalogExplorer token={token} user={user} onCartChanged={setCart} />
            </div>
          )}
        </main>
        <aside aria-label="Cart and orders" className={`min-h-0 overflow-y-auto border-line bg-surface lg:block lg:border-l ${tab === "cart" ? "" : "hidden"}`}>
          <OrderDocketRail
            token={token}
            user={user}
            cart={cart}
            orders={orders}
            group={group}
            onCartChanged={setCart}
            onOrderChanged={(order) => {
              upsertOrder(order);
              void fetchCartApi(token).then((res) => setCart(res.cart));
              void refreshContext(token);
            }}
            onGroupChanged={setGroup}
          />
        </aside>
      </div>

      <nav aria-label="Main" className="grid grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)} className={`flex min-h-14 flex-col items-center justify-center text-sm font-semibold ${tab === id ? "text-brinjal" : "text-muted"}`}>
            <Icon className="size-5" />
            {label}
          </button>
        ))}
      </nav>

      {dialog === "profile" && (
        <ProfileModal
          token={token}
          user={user}
          onClose={() => setDialog(null)}
          onUpdated={(updated) => {
            setUser(updated);
            void fetchCartApi(token).then((res) => setCart(res.cart));
            void refreshContext(token);
          }}
        />
      )}
      {dialog === "connect" && <ConnectDialog token={token} onClose={() => setDialog(null)} />}
    </div>
  );
}
