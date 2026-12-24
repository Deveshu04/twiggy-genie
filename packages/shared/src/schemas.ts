import { z } from "zod";

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune"
] as const;

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut"
] as const;
export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED"
] as const;
export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food"
] as const;

export const CitySchema = z.enum(CITIES);
export const DietSchema = z.enum(DIETS);
export const VegTypeSchema = z.enum(VEG_TYPES);
export const OrderStatusSchema = z.enum(ORDER_STATUSES);

export type City = z.infer<typeof CitySchema>;
export type Diet = z.infer<typeof DietSchema>;
export type VegType = z.infer<typeof VegTypeSchema>;
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const RestaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: CitySchema,
  cuisine: z.string(),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  openHours: z.string(),
  isOpen: z.boolean(),
  priceBand: z.number().int()
});
export type Restaurant = z.infer<typeof RestaurantSchema>;

export const DishSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  vegType: VegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().positive(),
  prepMinutes: z.number().int().positive(),
  rating: z.number()
});
export type Dish = z.infer<typeof DishSchema>;

export const UserProfileSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  address: z.string(),
  city: CitySchema,
  lat: z.number(),
  lng: z.number(),
  diet: DietSchema,
  allergens: z.array(z.string()),
  budget: z.number().positive(),
  isEval: z.boolean(),
  createdAt: z.string()
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().positive().default(500),
  address: z.string().min(1).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  name: z.string().min(1).optional()
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const SignupRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(100),
  address: z.string().min(3).max(300),
  city: z.string().min(1),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().positive().default(500),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional()
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export const ProfileUpdateSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    address: z.string().min(3).max(300).optional(),
    city: z.string().min(1).optional(),
    lat: z.number().optional(),
    lng: z.number().optional(),
    diet: DietSchema.optional(),
    allergens: z.array(z.string()).optional(),
    budget: z.number().positive().optional()
  })
  .strict();

export const CartItemSchema = z.object({
  dishId: z.string(),
  dishName: z.string(),
  vegType: VegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number().int(),
  allergens: z.array(z.string()),
  quantity: z.number().int().positive(),
  unitPrice: z.number().positive(),
  lineTotal: z.number().positive(),
  prepMinutes: z.number().int().positive(),
  etaMinutes: z.number().int().positive()
});
export type CartItem = z.infer<typeof CartItemSchema>;

export const CartViewSchema = z.object({
  userId: z.string(),
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  restaurantIsOpen: z.boolean().nullable(),
  items: z.array(CartItemSchema),
  itemCount: z.number().int().nonnegative(),
  subtotal: z.number().nonnegative(),
  deliveryFee: z.number().nonnegative(),
  totalAmount: z.number().nonnegative(),
  estimatedEtaMinutes: z.number().int().nonnegative(),
  exceedsUserBudget: z.boolean(),
  requiresHighValueConfirmation: z.boolean()
});
export type CartView = z.infer<typeof CartViewSchema>;

export const OrderPreviewSchema = z.object({
  confirmationId: z.string(),
  expiresAt: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  deliveryAddress: z.string(),
  items: z.array(CartItemSchema),
  subtotal: z.number().nonnegative(),
  deliveryFee: z.number().nonnegative(),
  totalAmount: z.number().nonnegative(),
  estimatedEtaMinutes: z.number().int().positive(),
  exceedsUserBudget: z.boolean(),
  userBudget: z.number().positive(),
  requiresHighValueConfirmation: z.boolean(),
  warnings: z.array(z.string())
});
export type OrderPreview = z.infer<typeof OrderPreviewSchema>;

export const OrderEventSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  status: OrderStatusSchema,
  note: z.string(),
  createdAt: z.string()
});
export type OrderEvent = z.infer<typeof OrderEventSchema>;

export const OrderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  status: OrderStatusSchema,
  items: z.array(CartItemSchema),
  subtotal: z.number().nonnegative(),
  deliveryFee: z.number().nonnegative(),
  totalAmount: z.number().nonnegative(),
  deliveryAddress: z.string(),
  etaMinutes: z.number().int().positive(),
  placedAt: z.string(),
  updatedAt: z.string(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  events: z.array(OrderEventSchema)
});
export type Order = z.infer<typeof OrderSchema>;

export const SearchRestaurantsInputSchema = z
  .object({
    city: z.string().optional().describe("City name (defaults to user's profile city)"),
    query: z.string().optional().describe("Search query matching restaurant name, cuisine, or dish name"),
    cuisine: z.string().optional().describe("Filter by cuisine such as South Indian, North Indian, Chinese, Biryani, Desserts, Healthy, Seafood, Street Food"),
    veg_only: z.boolean().optional().describe("Only return vegetarian dishes"),
    max_price: z.number().positive().optional().describe("Maximum dish price in rupees"),
    min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating from 0 to 5"),
    max_eta_minutes: z.number().int().positive().optional().describe("Maximum delivery ETA in minutes (prep_minutes + distance travel)"),
    min_spice: z.number().int().min(0).max(5).optional().describe("Minimum dish spice level from 0 to 5"),
    max_spice: z.number().int().min(0).max(5).optional().describe("Maximum dish spice level from 0 to 5"),
    only_open: z.boolean().default(true).describe("Only include restaurants that are open now"),
    safe_only: z.boolean().default(true).describe("Hide dishes that break the user's diet or contain their allergens"),
    limit: z.number().int().min(1).max(30).default(10).describe("Maximum number of restaurants to return"),
    offset: z.number().int().min(0).default(0).describe("Pagination offset")
  });

export const RestaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: CitySchema,
  cuisine: z.string(),
  note: z.string(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int(),
  distance_km: z.number(),
  travel_minutes: z.number().int(),
  min_eta_minutes: z.number().int(),
  max_eta_minutes: z.number().int(),
  match: z.enum(["exact", "partial"]).describe("partial means no dish or restaurant matched the whole query"),
  matching_dishes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      veg_type: VegTypeSchema,
      jain_friendly: z.boolean(),
      spice_level: z.number().int(),
      allergens: z.array(z.string()),
      price: z.number(),
      prep_minutes: z.number().int(),
      eta_minutes: z.number().int(),
      rating: z.number(),
      safe_for_user: z.boolean(),
      safety_blocks: z.array(z.string())
    })
  )
});

export const SearchRestaurantsOutputSchema = z.object({
  city: CitySchema,
  total: z.number().int(),
  count: z.number().int(),
  restaurants: z.array(RestaurantSummarySchema)
});

export const GetMenuInputSchema = z
  .object({
    restaurant_id: z.string().min(1).describe("Restaurant ID such as R001"),
    query: z.string().optional().describe("Filter dishes by name"),
    veg_only: z.boolean().optional().describe("Only return vegetarian dishes"),
    max_price: z.number().positive().optional().describe("Maximum dish price in rupees"),
    min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level 0-5"),
    max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level 0-5"),
    max_eta_minutes: z.number().int().positive().optional().describe("Maximum ETA in minutes"),
    safe_only: z.boolean().default(false).describe("When true, return only dishes matching user's diet and free of allergens")
  });

export const MenuDishOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number().int(),
  eta_minutes: z.number().int(),
  rating: z.number(),
  safe_for_user: z.boolean(),
  safety_blocks: z.array(z.string())
});

export const GetMenuOutputSchema = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: CitySchema,
    cuisine: z.string(),
    note: z.string(),
    rating: z.number(),
    open_hours: z.string(),
    is_open: z.boolean(),
    distance_km: z.number(),
    travel_minutes: z.number().int()
  }),
  dishes: z.array(MenuDishOutputSchema)
});

export const AddToCartInputSchema = z
  .object({
    dish_id: z.string().min(1).describe("Dish ID such as D0001"),
    quantity: z.number().int().min(0).max(50).default(1).describe("Quantity to set or add; use 0 to remove when mode is set"),
    mode: z.enum(["increment", "set"]).default("increment").describe("Whether to increment existing quantity or set exact quantity"),
    replace_cart: z.boolean().default(false).describe("When true, replaces an existing cart from another restaurant")
  });

export const CartToolOutputSchema = z.object({
  restaurant_id: z.string().nullable(),
  restaurant_name: z.string().nullable(),
  restaurant_is_open: z.boolean().nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      dish_name: z.string(),
      veg_type: VegTypeSchema,
      jain_friendly: z.boolean(),
      spice_level: z.number().int(),
      allergens: z.array(z.string()),
      quantity: z.number().int(),
      unit_price: z.number(),
      line_total: z.number(),
      eta_minutes: z.number().int()
    })
  ),
  item_count: z.number().int(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  total_amount: z.number(),
  estimated_eta_minutes: z.number().int(),
  exceeds_user_budget: z.boolean(),
  requires_high_value_confirmation: z.boolean()
});

export const ViewCartInputSchema = z.object({});

export const PreviewOrderInputSchema = z.object({});

export const PreviewOrderOutputSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  delivery_address: z.string(),
  items: CartToolOutputSchema.shape.items,
  subtotal: z.number(),
  delivery_fee: z.number(),
  total_amount: z.number(),
  estimated_eta_minutes: z.number().int(),
  exceeds_user_budget: z.boolean(),
  user_budget: z.number(),
  requires_high_value_confirmation: z.boolean(),
  warnings: z.array(z.string())
});

export const PlaceOrderInputSchema = z
  .object({
    confirmation_id: z.string().min(1).describe("Unexpired confirmation_id returned by preview_order"),
    high_value_confirmed: z.boolean().default(false).describe("For totals above 2000: the first place_order call is always refused so you can ask the user again. Set true only on the call made after that second yes.")
  });

export const OrderToolOutputSchema = z.object({
  order_id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: OrderStatusSchema,
  delivery_address: z.string(),
  items: CartToolOutputSchema.shape.items,
  subtotal: z.number(),
  delivery_fee: z.number(),
  total_amount: z.number(),
  eta_minutes: z.number().int(),
  placed_at: z.string(),
  updated_at: z.string(),
  cancelled_at: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  events: z.array(
    z.object({
      status: OrderStatusSchema,
      note: z.string(),
      created_at: z.string()
    })
  )
});

export const TrackOrderInputSchema = z
  .object({
    order_id: z.string().optional().describe("Order ID to track; omit to inspect the latest order")
  });

export const CancelOrderInputSchema = z
  .object({
    order_id: z.string().min(1).describe("Order ID to cancel"),
    reason: z.string().max(200).optional().describe("Optional cancellation reason")
  });

export interface GroupContribution {
  id: string;
  memberName: string;
  dishId: string;
  dishName: string;
  quantity: number;
  createdAt: string;
}

export interface GroupOrder {
  code: string;
  hostUserId: string;
  hostName: string;
  restaurantId: string;
  restaurantName: string;
  status: "OPEN" | "CLOSED";
  expiresAt: string;
  contributions: GroupContribution[];
}
