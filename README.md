# Twiggy Genie

Order food by asking for it. Twiggy is a food delivery app for six Indian cities, and Genie is the assistant inside it. The same ordering tools are open to Claude, Cursor or any other MCP client.

**[Try the live demo](https://twiggy-genie-seven-tau.vercel.app)** and choose **Try the demo account**.

![Genie finds a spicy dish under ₹300, asks first, places the order and tracks it to delivery](./docs/demo.gif)

Recorded on the live site. Only the waits for replies and delivery are sped up. [Watch it as a video](./docs/demo.mp4).

![Browsing restaurants in Bengaluru](./docs/restaurants.jpg)

- **Commerce API**: accounts, profiles, search, cart, orders and a live order simulator
- **MCP server** at `/mcp`: eight typed tools with per-user bearer tokens
- **Genie**: a streaming chat agent that uses only those MCP tools
- **Web app**: chat, restaurant browsing, cart, live tracking, group orders and voice

[ARCHITECTURE.md](./ARCHITECTURE.md) explains how the parts fit and where each guardrail is enforced.

## Run it

You need [Node](https://nodejs.org) 22 or newer, and pnpm 10 (`npm install -g pnpm@10`).

1. **Get the code**

   ```bash
   git clone https://github.com/Deveshu04/twiggy-genie.git
   cd twiggy-genie
   ```

2. **Install**

   ```bash
   pnpm install
   ```

3. **Create your settings file** (in Windows PowerShell, `cp` works too)

   ```bash
   cp .env.example .env
   ```

   Open `.env` and add a key for one model provider, for example `GEMINI_API_KEY`. You can skip this to try everything except chat.

4. **Build and start**

   ```bash
   pnpm build
   pnpm start
   ```

5. **Open http://localhost:3000** and choose **Try the demo account**. It signs in as `demo@twiggy.in` / `twiggy123`, a vegetarian in Bengaluru with a peanut allergy and one past order.

The database is created and filled on first start, in `data/twiggy.db`. To start fresh, stop the app and delete that file. If port 3000 or 3001 is taken, change `PORT` or `API_PORT` in `.env`.

### Things to try

- "Something spicy under ₹300, within 40 minutes"
- "Order my usual", then "make it two"
- "Kuch meetha chahiye, 200 ke andar"
- **Restaurants**: add a dish, then **Share this cart** and open the link in a private window

### Choosing a model

Set `LLM_PROVIDER` and its key in `.env`, then restart.

| `LLM_PROVIDER` | Key | Default model |
| --- | --- | --- |
| `gemini` | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` |
| `groq` | `GROQ_API_KEY` | `openai/gpt-oss-120b` |
| `openrouter` | `OPENROUTER_API_KEY` | `google/gemini-3.5-flash-lite` |
| `openai` | `OPENAI_API_KEY` | `gpt-4o-mini` |
| `custom` | `LLM_BASE_URL`, `LLM_MODEL`, optional `LLM_API_KEY` | any OpenAI-compatible server |

For development with reload, run `pnpm dev` (API on 3001) and `pnpm dev:web` (web on 3000) in two terminals after one `pnpm build`.

## Get a test token

`POST /api/eval/token` creates a fresh, isolated user and returns a token for both the API and `/mcp`.

```bash
curl -s -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
```

```json
{ "token": "<bearer token>", "user_id": "eval_...", "profile": { "diet": "veg" } }
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `city` is Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune.

## Connect an MCP client

The server speaks Streamable HTTP at `http://localhost:3000/mcp`. In the web app, the plug icon copies ready-made settings with your own token.

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

**Cursor** (`~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

**Claude Desktop** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
      "env": { "TWIGGY_AUTH": "Bearer <token>" }
    }
  }
}
```

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Find open restaurants and dishes that are safe for the user |
| `get_menu` | Read one restaurant's menu |
| `add_to_cart` | Add a dish or set its quantity |
| `view_cart` | Read the cart |
| `preview_order` | Show the bill and return a `confirmation_id` |
| `place_order` | Place the previewed order; needs that `confirmation_id` |
| `track_order` | Read an order's status |
| `cancel_order` | Cancel before it goes out for delivery |

## Test it

```bash
pnpm typecheck
pnpm lint
pnpm test
```

The tests run the real server, a real MCP client and an in-memory database. They cover allergen, diet, budget and closed-restaurant traps, injected restaurant descriptions, confirmation reuse and expiry, the second confirmation above ₹2,000, order stages, group orders and the agent loop. Agent tests use a scripted model, so they check the code around the model and not the model's judgement.

To run the store tests against Postgres, use an empty database:

```bash
TEST_DATABASE_URL=postgres://... pnpm vitest run tests/lifecycle.test.ts tests/guardrails.test.ts --no-file-parallelism
```

## Evals

```bash
pnpm eval --write-readme
```

This sends all 40 dataset intents through `/api/agent/chat` with the model in `.env`, each as a new user, and says "yes" when a bill is shown. An intent passes only if the billed dish matches the request, the expected behaviour happened and no constraint was broken. Model errors count as failures. If the catalog has no dish that fits an intent, the correct answer is to say so. Dataset intent 5 is one of these: no open restaurant in Pune sells paneer biryani. So an extra Mumbai case checks the ₹2,000 rule, and it is reported separately.

Options: `--limit 25`, `--concurrency 1` for tight rate limits. Full transcripts go to `evals/latest-report.json`.

<!-- eval-results:start -->
| Measure | Result |
| --- | --- |
| Model | gemini/gemini-3.5-flash-lite |
| Run on | 2026-12-24 |
| Task success | 36 of 40 (90%) |
| Constraint violations | 0 |
| Average tool calls per intent | 3.35 |
| Average latency per turn | 11.0 s |
| Total tokens | 8,65,158 |
| Total cost | unknown price |
| Extra case: asks again above ₹2,000 | failed |

What failed in this run:

- 1, 27 and 37: Gemini was overloaded partway through the conversation.
- 38: Genie correctly said no soy-free Chinese food was available, but the grader didn't recognise the wording.
- Extra case: Genie found biryani at ₹184, so ten came to ₹1,840 and the ₹2,000 check was never reached. The automated tests cover that check.

Fixed since this run: the evals retry when the model is overloaded, the grader recognises that wording, and the extra case orders 12. If the model fails right after an order goes through, the app now says the order is placed. The score above is from before these fixes.
<!-- eval-results:end -->

## Deploy

### Vercel

On Vercel the API runs inside the web app's function, so there is one project and no second server.

1. Import the repo and set **Root Directory** to `apps/web`. [vercel.json](./apps/web/vercel.json) sets the build command.
2. Connect a Postgres database, such as Neon from the Vercel Marketplace, so `DATABASE_URL` is set. The build creates the tables and loads the menu. Under **Settings > Functions**, set the function region to the database's region. If they differ, every query crosses the world and chat takes over 20 seconds.
3. Set `AUTH_SECRET`, `LLM_PROVIDER` and the provider's key, then deploy.

Orders move forward when someone looks at them, and the app checks for changes every 4 seconds instead of holding a stream open. Rate limits are counted in the database, so they hold across every running copy. Still set a spending limit with your model provider.

### Docker or Render

The app is one container with two processes: the web app on `PORT` and the API on `API_PORT`, which stays internal. It needs a host that keeps running, because the order simulator and live updates live in memory. Run a single instance.

```bash
docker build -t twiggy-genie .
docker run -p 3000:3000 --env-file .env -e DATABASE_URL=file:/app/data/twiggy.db twiggy-genie
```

[render.yaml](./render.yaml) sets this up on Render. Set these on any host:

- `AUTH_SECRET`: at least 32 random characters; the server won't start in production without it
- `LLM_PROVIDER` and its key
- `DATABASE_URL`: a Postgres URL, or leave it out for SQLite. SQLite data is lost on redeploy unless `/app/data` is a persistent disk.

`POST /api/eval/token` is open to everyone, as the brief requires. It only creates empty test users, but each one can chat, so `CHAT_LIMIT_PER_MINUTE` (120 by default) caps chat for all test users together, and separately for all real accounts together. Set a spending limit with your model provider too. The demo account is shared and its password is public, so anyone can change its profile.

## Photos

Food photos are openly licensed and matched to dishes by name. The app lists every author and licence at `/credits`, and the same list is in [photo-credits.json](./apps/web/src/lib/photo-credits.json).
