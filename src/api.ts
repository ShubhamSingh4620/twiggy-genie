import { Router } from "express";
import { createHash } from "node:crypto";
import { q } from "./db";
import * as c from "./commerce";
import { chat } from "./agent";

export const api = Router();
api.use(async (req: any, res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer /i, "") ?? "";
  const [u] = await q("select u.* from users u join tokens t on t.user_id=u.id where t.hash=$1", [createHash("sha256").update(token).digest("hex")]);
  if (!u) return void res.status(401).json({ error: "Please log in" });
  req.user = u;
  next();
});
const num = (v: any) => v === undefined ? undefined : Number(v);
api.get("/search", (req: any, res) => {
  const f = req.query;
  res.json(c.search(req.user, { ...f, veg_only: f.veg_only === "true", max_price: num(f.max_price), min_rating: num(f.min_rating), max_eta_minutes: num(f.max_eta_minutes) }));
});
api.get("/restaurants/:id/menu", (req: any, res) => void res.json(c.menu(req.user, req.params.id)));
api.get("/cart", async (req: any, res) => void res.json(await c.cart(req.user)));
api.post("/cart", async (req: any, res) => {
  const qty = Number(req.body.quantity);
  if (!Number.isInteger(qty) || qty < 0 || qty > 50) throw new Error("quantity must be 0 to 50");
  res.json(await c.addToCart(req.user, String(req.body.dish_id), qty));
});
api.post("/orders/preview", async (req: any, res) => void res.json(await c.preview(req.user)));
api.post("/orders", async (req: any, res) => void res.json(await c.place(req.user, String(req.body.confirmation_id), req.body.confirm_high_value === true)));
api.get("/orders/:id", async (req: any, res) => void res.json(await c.track(req.user, req.params.id)));
api.post("/orders/:id/cancel", async (req: any, res) => void res.json(await c.cancel(req.user, req.params.id)));
// Streams one JSON event per line.
api.post("/chat", async (req: any, res) => {
  res.setHeader("Content-Type", "application/x-ndjson");
  const emit = (e: any) => void res.write(JSON.stringify(e) + "\n");
  try { await chat(req.user, String(req.body.message ?? "").slice(0, 1000), emit); }
  catch (e: any) { emit({ type: "text", text: "Error: " + e.message }); }
  res.end();
});

// Live tracking: push each status change to the chat (server-sent events).
api.get("/orders/:id/stream", async (req: any, res) => {
  await c.track(req.user, req.params.id); // fails early for unknown orders
  res.setHeader("Content-Type", "text/event-stream");
  let last = "", timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    try {
      const o = await c.track(req.user, req.params.id);
      if (o.status !== last) { last = o.status; res.write(`data: ${JSON.stringify(o)}\n\n`); }
      if (last !== "DELIVERED" && last !== "CANCELLED") { timer = setTimeout(tick, 3000); return; }
    } catch (e) { console.error(e); }
    res.end();
  };
  res.on("close", () => clearTimeout(timer));
  await tick();
});
