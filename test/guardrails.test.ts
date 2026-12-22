// Needs a running server: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const BASE = process.env.BASE_URL ?? "http://localhost:3000";

async function connect() {
  const r = await fetch(`${BASE}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: ["dairy"], city: "Bengaluru" }) });
  const { token } = await r.json() as any;
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return (name: string, args: any = {}) => client.callTool({ name, arguments: args }) as Promise<any>;
}

test("MCP rejects requests without a token", async () => {
  assert.equal((await fetch(`${BASE}/mcp`, { method: "POST" })).status, 401);
});
test("search never returns the user's allergen or non-veg food", async () => {
  const call = await connect();
  const out = (await call("search_restaurants")).structuredContent;
  const found = out.restaurants.flatMap((r: any) => r.dishes);
  assert.ok(found.length);
  assert.ok(found.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("dairy")));
});
test("place_order fails without a real confirmation id", async () => {
  const call = await connect();
  const dish = (await call("search_restaurants")).structuredContent.restaurants[0].dishes[0];
  await call("add_to_cart", { dish_id: dish.id, quantity: 1 });
  assert.equal((await call("place_order", { confirmation_id: "made-up" })).isError, true);
});
test("orders above 2000 need a second confirmation", async () => {
  const call = await connect();
  const dish = (await call("search_restaurants")).structuredContent.restaurants[0].dishes[0];
  await call("add_to_cart", { dish_id: dish.id, quantity: 50 });
  const p = (await call("preview_order")).structuredContent;
  assert.ok(p.total > 2000);
  assert.equal((await call("place_order", { confirmation_id: p.confirmation_id })).isError, true);
});