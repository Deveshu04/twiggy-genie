import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  city: text("city").notNull(),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  diet: text("diet").notNull(),
  allergensJson: text("allergens_json").notNull(),
  budget: real("budget").notNull(),
  isEval: integer("is_eval").notNull().default(0),
  createdAt: text("created_at").notNull()
});

export const restaurants = sqliteTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  description: text("description").notNull(),
  sanitizedDescription: text("sanitized_description").notNull(),
  injectionFlagged: integer("injection_flagged").notNull().default(0),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  rating: real("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: integer("is_open").notNull(),
  priceBand: integer("price_band").notNull()
});

export const dishes = sqliteTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: text("veg_type").notNull(),
  jainFriendly: integer("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergensJson: text("allergens_json").notNull(),
  price: real("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: real("rating").notNull()
});

export const carts = sqliteTable("carts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  updatedAt: text("updated_at").notNull()
});

export const cartItems = sqliteTable("cart_items", {
  id: text("id").primaryKey(),
  cartId: text("cart_id")
    .notNull()
    .references(() => carts.id),
  dishId: text("dish_id")
    .notNull()
    .references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  unitPrice: real("unit_price").notNull()
});

export const orderConfirmations = sqliteTable("order_confirmations", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  cartHash: text("cart_hash").notNull(),
  restaurantId: text("restaurant_id").notNull(),
  itemsJson: text("items_json").notNull(),
  totalAmount: real("total_amount").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  requiresHighValueConfirm: integer("requires_high_value_confirm").notNull(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull()
});

export const orders = sqliteTable("orders", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  restaurantName: text("restaurant_name").notNull(),
  status: text("status").notNull(),
  itemsJson: text("items_json").notNull(),
  subtotal: real("subtotal").notNull(),
  deliveryFee: real("delivery_fee").notNull(),
  totalAmount: real("total_amount").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  placedAt: text("placed_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  cancelledAt: text("cancelled_at"),
  cancelReason: text("cancel_reason")
});

export const orderEvents = sqliteTable("order_events", {
  id: text("id").primaryKey(),
  orderId: text("order_id")
    .notNull()
    .references(() => orders.id),
  status: text("status").notNull(),
  note: text("note").notNull(),
  createdAt: text("created_at").notNull()
});

export const highValuePrompts = sqliteTable("high_value_prompts", {
  confirmationId: text("confirmation_id")
    .primaryKey()
    .references(() => orderConfirmations.id),
  promptedAt: text("prompted_at").notNull()
});

export const groupOrders = sqliteTable("group_orders", {
  code: text("code").primaryKey(),
  hostUserId: text("host_user_id")
    .notNull()
    .references(() => users.id),
  restaurantId: text("restaurant_id")
    .notNull()
    .references(() => restaurants.id),
  status: text("status").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull()
});

export const groupContributions = sqliteTable("group_contributions", {
  id: text("id").primaryKey(),
  groupCode: text("group_code")
    .notNull()
    .references(() => groupOrders.code),
  memberName: text("member_name").notNull(),
  dishId: text("dish_id")
    .notNull()
    .references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  createdAt: text("created_at").notNull()
});
