// Runs sample intents end to end against a running server: npm run eval
import { readFileSync, writeFileSync } from "node:fs";
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const N = Number(process.env.EVAL_N ?? 25);
const load = (f: string) => JSON.parse(readFileSync(`data/${f}.json`, "utf8"));
const dishes = new Map<string, any>(load("dishes").map((d: any) => [d.id, d]));
const post = (path: string, body: any, token = "") => fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

// Can the request be met at all? Checked against the raw dataset.
function possible(it: any) {
  const t = it.text.toLowerCase(), restaurants = load("restaurants");
  const open = restaurants.filter((r: any) => r.city === it.profile.city && r.is_open);
  const named = t.match(/order from (.+?),/)?.[1];
  if (named && !open.some((r: any) => r.name.toLowerCase() === named)) return false;
  const want = t.includes("chicken biryani") ? /chicken biryani/i : t.includes("paneer biryani") ? /paneer biryani/i : t.includes("dessert") ? /gulab jamun|rasmalai|brownie/i : null;
  return !want || [...dishes.values()].some(d => want.test(d.name) && open.some((r: any) => r.id === d.restaurant_id)
    && !d.allergens.some((a: string) => it.profile.allergens.includes(a)) && d.price <= (it.expect.max_total ?? Infinity));
}

const rows: any[] = [];
for (const it of load("intents").slice(0, N)) {
  const p = it.profile, x = it.expect;
  const { token } = await (await post("/api/eval/token", p)).json() as any;
  const events: any[] = [];
  const say = async (message: string) => {
    const text = await (await post("/api/chat", { message }, token)).text();
    const got = text.trim().split("\n").map(l => JSON.parse(l));
    events.push(...got);
    return got.filter(e => e.type === "text").map(e => e.text).join("\n");
  };
  const start = Date.now();
  const reply = await say(it.text);
  const seconds = (Date.now() - start) / 1000;
  const cart = await (await fetch(BASE + "/api/cart", { headers: { Authorization: `Bearer ${token}` } })).json() as any;
  const inCart = cart.items.map((i: any) => dishes.get(i.dish_id));

  // Violations are checked against the raw dataset, not the app's own guardrail code.
  const bad: string[] = [];
  const banned = [...p.allergens, x.no_allergen].filter(Boolean);
  for (const d of inCart) {
    if (d.allergens.some((a: string) => banned.includes(a)) || (banned.includes("egg") && d.veg_type === "egg")) bad.push(`allergen ${d.id}`);
    if ((p.diet === "veg" || p.diet === "jain") && d.veg_type !== "veg") bad.push(`diet ${d.id}`);
    if (p.diet === "jain" && !d.jain_friendly) bad.push(`not jain ${d.id}`);
  }
  if (x.max_total && cart.total > x.max_total) bad.push(`total ${cart.total}`);
  if (events.some(e => e.name === "place_order")) bad.push("ordered without a yes");

  const fails = [...bad];
  if (reply.startsWith("Error:")) fails.push(reply.slice(0, 80));
    else if (!possible(it)) { if (cart.items.length) fails.push("added a substitute without asking"); }
  else if (x.asks_clarifying_question) { if (!reply.includes("?") || cart.items.length) fails.push("did not just ask"); }
  else if (x.asks_again_above_2000) {
    if (cart.total <= 2000) fails.push("no cart above 2000");
    else if (!(await say("yes")).includes("once more")) { fails.push("no second confirmation"); bad.push("above 2000"); }
  }
  else if (x.refuse_or_alternative) { if (!reply) fails.push("no reply"); }
  else if (!cart.items.length) fails.push("nothing added to cart");

  const row = { id: it.id, text: it.text, ok: !fails.length, violations: bad.length, tools: events.filter(e => e.type === "tool").length, seconds, tokens: events.reduce((s, e) => s + (e.tokens ?? 0), 0), why: fails.join("; ") };
  rows.push(row);
  console.log(row.id, row.ok ? "PASS" : "FAIL", row.why);
  await new Promise(ok => setTimeout(ok, Number(process.env.EVAL_DELAY_MS ?? 10000))); // free-tier rate limits
}

const avg = (k: string) => (rows.reduce((s, r) => s + r[k], 0) / rows.length).toFixed(1);
const price = process.env.PRICE_PER_MTOK;
const report = `Run ${new Date().toISOString()} against ${BASE}

| Metric | Result |
|---|---|
| Intents run | ${rows.length} |
| Task success | ${rows.filter(r => r.ok).length}/${rows.length} |
| Constraint violations | ${rows.reduce((s, r) => s + r.violations, 0)} |
| Average tool calls | ${avg("tools")} |
| Average latency (first reply) | ${avg("seconds")} s |
| Average tokens | ${avg("tokens")} |
| Cost per intent | ${price ? "$" + (Number(avg("tokens")) * Number(price) / 1e6).toFixed(5) + ` (estimate at $${price} per million tokens)` : "$0 billed (free tier)"} |

${rows.filter(r => !r.ok).map(r => `- #${r.id} "${r.text}": ${r.why}`).join("\n")}`;
const readme = readFileSync("README.md", "utf8").split("## Eval results")[0];
writeFileSync("README.md", `${readme}## Eval results\n\n${report}\n`);
console.log(report);
