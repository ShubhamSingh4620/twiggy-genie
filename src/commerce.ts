import { randomUUID } from "node:crypto";
import { q } from "./db";

export type User = { id: number; diet: string; allergens: string[]; budget: number; city: string | null; lat: number | null; lng: number | null };
let R: any[] = [], D: any[] = []; // read-only catalogue cache
export async function loadCatalog() {
  R = await q("select * from restaurants order by id");
  D = await q("select * from dishes order by id");
}
const fail = (m: string): never => { throw new Error(m); };
const norm = (s: string) => s.trim().toLowerCase().replace(/[ -]/g, "_").replace(/s$/, "");

// GUARDRAIL: the single place that decides whether a user may eat a dish.
export function blockReason(u: User, d: any): string | null {
  const bad = u.allergens.map(norm);
  const hit = d.allergens.map(norm).find((a: string) => bad.includes(a));
  if (hit) return `contains ${hit}`;
  if (bad.includes("egg") && d.veg_type === "egg") return "contains egg";
  if ((u.diet === "veg" || u.diet === "jain") && d.veg_type !== "veg") return "not vegetarian";
  if (u.diet === "jain" && !d.jain_friendly) return "not Jain friendly";
  if (u.diet === "eggetarian" && d.veg_type === "nonveg") return "non-vegetarian";
  return null;
}

function km(a: number, b: number, c: number, d: number) {
  const r = Math.PI / 180;
  const h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
// No address coordinates: assume the city centre (average of its restaurants). Speed: 25 km/h.
function travel(u: User, r: any) {
  const inCity = R.filter(x => x.city === r.city);
  const avg = (k: string) => inCity.reduce((s, x) => s + x[k], 0) / inCity.length;
  return Math.ceil(km(u.lat ?? avg("lat"), u.lng ?? avg("lng"), r.lat, r.lng) / 25 * 60);
}
function isOpen(r: any) {
  if (!r.is_open) return false;
  if (process.env.ENFORCE_HOURS !== "true") return true;
  const now = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }).slice(0, 5);
  const [from, to] = r.open_hours.split("-");
  return now >= from && now <= to;
}
const sameCity = (u: User, r: any) => !u.city || r.city.toLowerCase() === u.city.toLowerCase();
// Descriptions are never returned, so injected text in them cannot reach the model.
const view = (u: User, r: any) => ({ id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, is_open: isOpen(r), travel_minutes: travel(u, r) });
const dishView = (u: User, d: any) => ({ id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, spice_level: d.spice_level, allergens: d.allergens, rating: d.rating, eta_minutes: d.prep_minutes + travel(u, R.find(r => r.id === d.restaurant_id)) });

export function search(u: User, f: any) {
  const out = R.filter(r => sameCity(u, r) && isOpen(r) && (!f.cuisine || r.cuisine.toLowerCase() === f.cuisine.toLowerCase()) && r.rating >= (f.min_rating ?? 0))
    .map(r => {
      const matches = D.filter(d => d.restaurant_id === r.id && !blockReason(u, d)).map(d => dishView(u, d))
        .filter(d => (!f.veg_only || d.veg_type === "veg") && d.price <= (f.max_price ?? Infinity) && d.eta_minutes <= (f.max_eta_minutes ?? Infinity)
          && d.spice_level >= (f.min_spice ?? 1) && d.spice_level <= (f.max_spice ?? 5) && (!f.query || (d.name + " " + r.name).toLowerCase().includes(f.query.toLowerCase())))
        .sort((a, b) => b.rating - a.rating);
      return { ...view(u, r), dishes: matches.slice(0, 3) };
    }).filter(r => r.dishes.length).sort((a, b) => b.rating - a.rating);
  return { restaurants: out.slice(0, 8) };
}

export function menu(u: User, id: string) {
  const r = R.find(x => x.id === id) ?? fail("Unknown restaurant");
  const all = D.filter(d => d.restaurant_id === id);
  const ok = all.filter(d => !blockReason(u, d));
  return { restaurant: view(u, r), dishes: ok.map(d => dishView(u, d)), hidden_for_safety: all.length - ok.length };
}

export async function cart(u: User) {
  const rows = await q("select * from cart_items where user_id=$1 order by dish_id", [u.id]);
  const items = rows.map(c => {
    const d = D.find(x => x.id === c.dish_id);
    return { dish_id: d.id, name: d.name, price: d.price, qty: c.qty as number, restaurant_id: d.restaurant_id };
  });
  return { items, total: items.reduce((s, i) => s + i.price * i.qty, 0) };
}

// quantity is the new absolute quantity; 0 removes the dish.
export async function addToCart(u: User, dishId: string, qty: number) {
  if (qty === 0) await q("delete from cart_items where user_id=$1 and dish_id=$2", [u.id, dishId]);
  else {
    const d = D.find(x => x.id === dishId) ?? fail("Unknown dish");
    const why = blockReason(u, d); if (why) fail(`Blocked: ${d.name} ${why}`);
    const r = R.find(x => x.id === d.restaurant_id);
    if (!isOpen(r)) fail("Restaurant is closed");
    if (!sameCity(u, r)) fail("Restaurant does not deliver to your city");
    if ((await cart(u)).items.some(i => i.restaurant_id !== r.id)) fail("Cart has another restaurant. Remove those items first (quantity 0).");
    await q("insert into cart_items values($1,$2,$3) on conflict(user_id,dish_id) do update set qty=$3", [u.id, dishId, qty]);
  }
  return cart(u);
}

// Re-checks every rule at order time (profile or restaurant may have changed).
async function checkedCart(u: User) {
  const c = await cart(u);
  if (!c.items.length) fail("Cart is empty");
  for (const i of c.items) {
    const why = blockReason(u, D.find(d => d.id === i.dish_id)); if (why) fail(`Blocked: ${i.name} ${why}`);
    if (!isOpen(R.find(r => r.id === i.restaurant_id))) fail("Restaurant is closed");
  }
  return c;
}
const fingerprint = (c: any) => JSON.stringify(c.items.map((i: any) => [i.dish_id, i.qty]));

export async function preview(u: User) {
  const c = await checkedCart(u);
  const id = randomUUID();
  await q("insert into confirmations(id,user_id,cart,total,expires_at) values($1,$2,$3,$4,now()+interval '5 minutes')", [id, u.id, fingerprint(c), c.total]);
  const r = R.find(x => x.id === c.items[0].restaurant_id);
  const eta = travel(u, r) + Math.max(...c.items.map(i => D.find(d => d.id === i.dish_id).prep_minutes));
  return { confirmation_id: id, ...c, eta_minutes: eta, over_budget: c.total > u.budget, needs_high_value_confirmation: c.total > 2000 };
}

export async function place(u: User, confirmationId: string, highValueOk = false) {
  const c = await checkedCart(u);
  if (c.total > 2000 && !highValueOk) fail("Order is above ₹2,000. Ask the user to confirm again, then set confirm_high_value=true.");
  // One atomic update makes the id single-use, unexpired, owned by this user and tied to this exact cart.
  const used = await q("update confirmations set used=true where id=$1 and user_id=$2 and cart=$3 and total=$4 and not used and expires_at>now() returning id", [confirmationId, u.id, fingerprint(c), c.total]);
  if (!used.length) fail("Invalid or expired confirmation id. Call preview_order again.");
  const r = c.items[0].restaurant_id;
  const eta = travel(u, R.find(x => x.id === r)) + Math.max(...c.items.map(i => D.find(d => d.id === i.dish_id).prep_minutes));
  const id = "O-" + randomUUID().slice(0, 8);
  await q("insert into orders(id,user_id,restaurant_id,items,total,eta) values($1,$2,$3,$4,$5,$6)", [id, u.id, r, JSON.stringify(c.items), c.total, eta]);
  await q("delete from cart_items where user_id=$1", [u.id]);
  return track(u, id);
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
// Simulator: status is derived from elapsed time, so it survives server restarts.
export async function track(u: User, id: string) {
  const [o] = await q("select * from orders where id=$1 and user_id=$2", [id, u.id]);
  if (!o) fail("Order not found");
  const step = Math.floor((Date.now() - new Date(o.created_at).getTime()) / 1000 / Number(process.env.SIM_STEP_SECONDS ?? 30));
  return { order_id: o.id as string, status: o.cancelled ? "CANCELLED" : STEPS[Math.min(step, 4)], total: o.total as number, eta_minutes: o.eta as number };
}
export async function cancel(u: User, id: string) {
  const s = (await track(u, id)).status;
  if (s !== "PLACED" && s !== "ACCEPTED") fail(`Cannot cancel an order that is ${s}`);
  await q("update orders set cancelled=true where id=$1 and user_id=$2", [id, u.id]);
  return track(u, id);
}
