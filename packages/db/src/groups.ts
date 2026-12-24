import { randomBytes, randomUUID } from "node:crypto";
import type { CartView, GroupOrder } from "@twiggy/shared";
import type { DbExecutor } from "./client.js";
import { DomainError } from "./errors.js";
import type { RestaurantMenuResult, TwiggyStore } from "./store.js";

const GROUP_LIFETIME_MS = 2 * 60 * 60 * 1000;

interface GroupRow extends Record<string, unknown> {
  code: string;
  host_user_id: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  expires_at: string;
}

interface ContributionRow extends Record<string, unknown> {
  id: string;
  member_name: string;
  dish_id: string;
  dish_name: string;
  quantity: number;
  created_at: string;
}

export class GroupOrders {
  public constructor(
    private readonly db: DbExecutor,
    private readonly store: TwiggyStore
  ) {}

  public async open(hostUserId: string, restaurantId?: string): Promise<GroupOrder> {
    const cart = await this.store.getCartView(hostUserId);
    const targetId = restaurantId ?? cart.restaurantId;
    if (!targetId) {
      throw new DomainError("CART_EMPTY", 400, "Pick a restaurant before starting a group order.");
    }
    if (cart.restaurantId && cart.restaurantId !== targetId) {
      throw new DomainError(
        "CART_RESTAURANT_MISMATCH",
        409,
        "Your cart has items from another restaurant. Clear it first."
      );
    }
    const restaurant = await this.store.getRestaurantById(targetId);
    if (!restaurant.isOpen) {
      throw new DomainError("RESTAURANT_CLOSED", 409, `${restaurant.name} is closed right now.`);
    }

    const current = await this.findOpen(hostUserId);
    if (current?.restaurantId === targetId) {
      return current;
    }
    await this.close(hostUserId);

    const code = randomBytes(9).toString("base64url");
    const now = Date.now();
    await this.db.run(
      `INSERT INTO group_orders (code, host_user_id, restaurant_id, status, expires_at, created_at)
       VALUES ($1, $2, $3, 'OPEN', $4, $5)`,
      [
        code,
        hostUserId,
        targetId,
        new Date(now + GROUP_LIFETIME_MS).toISOString(),
        new Date(now).toISOString()
      ]
    );
    return this.get(code);
  }

  public async findOpen(hostUserId: string): Promise<GroupOrder | null> {
    const row = await this.db.get<{ code: string }>(
      `SELECT code FROM group_orders
       WHERE host_user_id = $1 AND status = 'OPEN' AND expires_at > $2
       ORDER BY created_at DESC LIMIT 1`,
      [hostUserId, new Date().toISOString()]
    );
    return row ? this.get(row.code) : null;
  }

  public async close(hostUserId: string): Promise<void> {
    await this.db.run(
      `UPDATE group_orders SET status = 'CLOSED' WHERE host_user_id = $1 AND status = 'OPEN'`,
      [hostUserId]
    );
  }

  public async get(code: string): Promise<GroupOrder> {
    const row = await this.db.get<GroupRow>(
      `SELECT g.*, u.name AS host_name, r.name AS restaurant_name
       FROM group_orders g
       INNER JOIN users u ON u.id = g.host_user_id
       INNER JOIN restaurants r ON r.id = g.restaurant_id
       WHERE g.code = $1`,
      [code]
    );
    if (!row) {
      throw new DomainError("NOT_FOUND", 404, "This group order link isn't valid.");
    }
    const contributions = await this.db.all<ContributionRow>(
      `SELECT c.*, d.name AS dish_name FROM group_contributions c
       INNER JOIN dishes d ON d.id = c.dish_id
       WHERE c.group_code = $1 ORDER BY c.created_at ASC`,
      [code]
    );
    const expired = Date.parse(row.expires_at) <= Date.now();
    return {
      code: row.code,
      hostUserId: row.host_user_id,
      hostName: row.host_name,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurant_name,
      status: row.status === "OPEN" && !expired ? "OPEN" : "CLOSED",
      expiresAt: row.expires_at,
      contributions: contributions.map((item) => ({
        id: item.id,
        memberName: item.member_name,
        dishId: item.dish_id,
        dishName: item.dish_name,
        quantity: Number(item.quantity),
        createdAt: item.created_at
      }))
    };
  }

  public async menu(code: string): Promise<RestaurantMenuResult> {
    const group = await this.get(code);
    return this.store.getRestaurantMenu(group.hostUserId, group.restaurantId, { safeOnly: true });
  }

  public async contribute(
    code: string,
    input: { memberName: string; dishId: string; quantity: number }
  ): Promise<{ group: GroupOrder; cart: CartView }> {
    const group = await this.get(code);
    if (group.status !== "OPEN") {
      throw new DomainError("CONFLICT", 409, "This group order has closed.");
    }
    const dish = await this.store.getDishById(input.dishId);
    if (dish.restaurantId !== group.restaurantId) {
      throw new DomainError(
        "VALIDATION_ERROR",
        400,
        `That dish isn't on the menu at ${group.restaurantName}.`
      );
    }

    const cart = await this.store
      .addToCart(group.hostUserId, {
        dishId: dish.id,
        quantity: input.quantity,
        mode: "increment",
        replaceCart: false
      })
      .catch((error: unknown) => {
        if (error instanceof DomainError) {
          throw new DomainError("CONFLICT", 409, "That dish can't be added to this group order.");
        }
        throw error;
      });
    await this.db.run(
      `INSERT INTO group_contributions (id, group_code, member_name, dish_id, quantity, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        `gc_${randomUUID()}`,
        code,
        input.memberName,
        dish.id,
        input.quantity,
        new Date().toISOString()
      ]
    );
    return { group: await this.get(code), cart };
  }
}
