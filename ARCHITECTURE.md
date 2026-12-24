# Architecture

```mermaid
flowchart LR
  Browser --> Web["apps/web (Next.js)"]
  Client["Claude, Cursor, Inspector"] --> Web
  Web -- "/api/*, /mcp" --> Server["apps/server (Express)"]
  Server --> Agent["packages/agent (Genie)"]
  Agent -- "HTTP with the user's token" --> MCP["packages/mcp (/mcp)"]
  Agent --> LLM["Language model"]
  Server --> MCP
  MCP --> Store["packages/db (TwiggyStore)"]
  Server --> Store
  Store --> DB[("SQLite or Postgres")]
```

| Package | Responsibility |
| --- | --- |
| `packages/shared` | Schemas, diet and allergen rules, ETA maths, text sanitising, Hinglish and consent parsing |
| `packages/db` | Tables, seeding, `TwiggyStore` (all commerce rules) and `GroupOrders` |
| `packages/mcp` | The eight MCP tools; a thin typed layer over `TwiggyStore` |
| `packages/agent` | Model providers, prompt, tool loop and the consent check |
| `apps/server` | HTTP API, tokens, live events, order simulator, rate limits, weather |
| `apps/web` | Interface, and a proxy so one public address serves the app, API and MCP |
| `evals` | Runs dataset intents end to end and grades them |

Genie has no private path to the database. It calls `/mcp` over HTTP with the user's token, exactly like an outside client, so every rule applies to both.

## One order, start to finish

1. The user sends a message to `/api/agent/chat`. The server adds their profile, cart, usual order, weather and any pending bill to the prompt.
2. Genie calls `search_restaurants`, `add_to_cart` and `preview_order`. Text and tool steps stream to the browser as newline-delimited JSON.
3. `preview_order` saves a confirmation tied to a hash of the cart and address, and Genie stops to ask.
4. The user says yes. In the next turn `place_order` is allowed, and the order is written in one transaction.
5. The simulator moves the order from `PLACED` to `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY` and `DELIVERED`. Each change is pushed over server-sent events, and the order card in the chat updates.

## Guardrails

These are enforced in code. The prompt also mentions them, so Genie explains itself well, but nothing depends on it.

| Rule | Where |
| --- | --- |
| Diet and allergens | `TwiggyStore` checks every dish on add, preview and place, so a profile change after adding is caught too |
| Closed restaurants | Refused on add, preview and place |
| No order without a preview | `place_order` needs an unused confirmation under 10 minutes old, for the same user, cart and address |
| No order without a yes | The agent refuses `place_order` unless the latest user message is a clear yes and the bill came from an earlier turn. "Yes but make it two" is not a yes |
| Ask again above ₹2,000 | The first `place_order` is always refused and recorded in the database, even if the caller sets `high_value_confirmed` |
| Injected descriptions | Seeding drops everything from the first instruction-like sentence onward, so tools never return it. Tools take no address, so injected text can't redirect an order |
| Other people's data | Every query is scoped to the token's user |

An outside client must obtain the user's yes itself, since the server can't see that conversation. The preview, single-use confirmation and ₹2,000 rule still apply to it.

## Other choices

- **Delivery time** is the dish's `prep_minutes` plus travel: `max(4, round(km × 2.2))` minutes over straight-line distance. A profile without a shared location uses the city centre.
- **Preferences** are computed from past orders when needed, so they can't go stale.
- **Group orders** give out a link that lasts two hours. Guests need no account, can only add dishes from that restaurant that suit the host, and never see the host's address or place the order.
- **Weather** comes from Open-Meteo using city-centre coordinates only. If it fails, suggestions use the time of day.
- **Voice** uses the browser's Web Speech API, so support depends on the browser. The microphone button is hidden where it is missing.

## Limits

- With Docker, live updates, rate limits and the simulator are held in one process, so run one instance.
- On Vercel, any number of copies can run: state is in Postgres, orders advance when read, and the browser polls. Rate limits there apply per copy.
- SQLite operations are queued. Use Postgres for real traffic.
- There is no payment step.
- Tokens last 7 days and can't be revoked one by one. Changing `AUTH_SECRET` signs everyone out.
