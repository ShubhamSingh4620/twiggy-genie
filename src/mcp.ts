import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as c from "./commerce";

const int = z.number().int();
const item = z.object({ dish_id: z.string(), name: z.string(), price: int, qty: int, restaurant_id: z.string() });
const dish = z.object({ id: z.string(), name: z.string(), price: int, veg_type: z.string(), spice_level: int, allergens: z.array(z.string()), rating: z.number(), eta_minutes: int });
const rest = z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(), is_open: z.boolean(), travel_minutes: int });
const cartOut = { items: z.array(item), total: int };
const orderOut = { order_id: z.string(), status: z.string(), total: int, eta_minutes: int };
const opt = z.number().optional();

// One server per request, bound to one user: tools cannot act for anyone else.
export function buildMcp(u: c.User) {
  const s = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = (name: string, description: string, inputSchema: any, outputSchema: any, run: (a: any) => any) =>
    s.registerTool(name, { description, inputSchema, outputSchema }, async (a: any) => {
      try {
        const out = await run(a);
        return { content: [{ type: "text" as const, text: JSON.stringify(out) }], structuredContent: out };
      } catch (e: any) {
        return { content: [{ type: "text" as const, text: e.message }], isError: true };
      }
    });
  tool("search_restaurants", "Search open restaurants and dishes that are safe for this user. max_price is per dish.",
    { query: z.string().optional(), cuisine: z.string().optional(), veg_only: z.boolean().optional(), max_price: opt, min_rating: opt, max_eta_minutes: opt, min_spice: opt, max_spice: opt },
    { restaurants: z.array(rest.extend({ dishes: z.array(dish) })) }, a => c.search(u, a));
  tool("get_menu", "Menu of one restaurant, without dishes unsafe for this user.", { restaurant_id: z.string() },
    { restaurant: rest, dishes: z.array(dish), hidden_for_safety: int }, a => c.menu(u, a.restaurant_id));
  tool("add_to_cart", "Set the quantity of a dish in the cart. 0 removes it.", { dish_id: z.string(), quantity: int.min(0).max(50).default(1) },
    cartOut, a => c.addToCart(u, a.dish_id, a.quantity));
  tool("view_cart", "Show the cart.", {}, cartOut, () => c.cart(u));
  tool("preview_order", "Preview the order. Show it to the user and wait for a yes before place_order.", {},
    { ...cartOut, confirmation_id: z.string(), eta_minutes: int, over_budget: z.boolean(), needs_high_value_confirmation: z.boolean() }, () => c.preview(u));
  tool("place_order", "Place the order, only after the user said yes to the preview.", { confirmation_id: z.string(), confirm_high_value: z.boolean().optional() },
    orderOut, a => c.place(u, a.confirmation_id, a.confirm_high_value));
  tool("track_order", "Order status.", { order_id: z.string() }, orderOut, a => c.track(u, a.order_id));
  tool("cancel_order", "Cancel an order before preparation.", { order_id: z.string() }, orderOut, a => c.cancel(u, a.order_id));
  return s;
}
